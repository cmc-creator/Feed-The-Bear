// Security, reliability, and build hardening checks:
// - Firestore rules & firebase.js strip all server-owned VIP/trial billing keys
// - .vercelignore excludes sibling iOS packs and internal files
// - api/_referral.js never downgrades an active owner VIP
// - api/_net.js blocks private IPs & DNS-rebinding targets
// - api/save-spots.js uses transactions for free-cap enforcement & rate limits
// - api/ai-gemini.js enforces server guardrail & image-only inline media
// - api/owner.js caches signupList and refreshes on ?refresh=1
// - build/minify.js covers all app scripts and preserves CSS descendant selectors
// - trust-layer.js fallback images exist on disk and domain checks avoid false positives
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const dns = require('dns');
const Module = require('module');
const { ROOT, check, finish } = require('./lib');

(async () => {
  // 1. Firestore rules & firebase.js server-owned billing keys
  const rules = fs.readFileSync(path.join(ROOT, 'firestore.rules'), 'utf8');
  const fbSrc = fs.readFileSync(path.join(ROOT, 'firebase.js'), 'utf8');
  for (const key of ['plan', 'stripeCustomerId', 'stripeSessionId', 'upgradedAt', 'compedBy', 'vipUntil', 'trialEndsAt', 'cancelAtPeriodEnd']) {
    check(rules.includes(`'${key}'`), `firestore.rules protects server-owned field '${key}'`);
    const stripBlock = fbSrc.slice(fbSrc.indexOf('async function fbSaveProfileCloud'), fbSrc.indexOf('async function fbSaveProfileCloud') + 900);
    check(stripBlock.includes(key), `fbSaveProfileCloud strips '${key}' before writing`);
  }

  // 2. .vercelignore excludes non-site artifacts
  const vignore = fs.readFileSync(path.join(ROOT, '.vercelignore'), 'utf8');
  for (const entry of ['munchling-ios/', 'nyx*-ios/', 'build/', 'firestore.rules', 'camera-test.html']) {
    check(vignore.includes(entry), `.vercelignore excludes ${entry}`);
  }

  // 3. expireReward never downgrades an active owner VIP
  const { expireReward } = require(path.join(ROOT, 'api', '_referral.js'));
  const refDocs = {
    'rewards/vip1': { grizzlyUntil: new Date(Date.now() - 1000).toISOString(), invites: 1 },
    'users/vip1/meta/profile': { plan: 'grizzly', compedBy: 'owner', vipUntil: new Date(Date.now() + 86400000).toISOString() },
  };
  const refDb = {
    doc: p => ({
      get: async () => ({ exists: !!refDocs[p], data: () => refDocs[p] }),
      set: async (d, o) => { refDocs[p] = o?.merge ? { ...(refDocs[p] || {}), ...d } : d; },
    }),
  };
  await expireReward({ db: refDb, stripe: null, uid: 'vip1' });
  check(refDocs['users/vip1/meta/profile'].plan === 'grizzly', 'expireReward keeps Grizzly for an active owner VIP');

  // 4. api/_net.js blocks private ranges and DNS-rebinding to private IPs
  const net = require(path.join(ROOT, 'api', '_net.js'));
  for (const bad of ['localhost', 'foo.local', 'meta.internal', '127.0.0.1', '10.0.0.1', '169.254.169.254', '172.16.0.1', '192.168.1.5', '100.64.0.1', '[::1]']) {
    check(!net.isPublicHost(bad), `_net.isPublicHost rejects ${bad}`);
  }
  check(net.isPublicHost('www.feed-the-bear.com'), '_net.isPublicHost allows public hostnames');
  const origLookup = dns.promises.lookup;
  dns.promises.lookup = async h => h === 'rebind.example' ? [{ address: '169.254.169.254', family: 4 }] : [{ address: '93.184.216.34', family: 4 }];
  check(!(await net.resolvesPublic('rebind.example')), '_net.resolvesPublic rejects DNS resolving to link-local metadata IP');
  check(await net.resolvesPublic('good.example'), '_net.resolvesPublic allows DNS resolving to public IP');
  dns.promises.lookup = origLookup;

  // 5. api/save-spots.js enforces cap in transaction when supported
  let txUsed = false;
  const spotDocs = {};
  for (let i = 0; i < 24; i++) spotDocs['s' + i] = { id: 's' + i };
  const fakeAdmin = {
    apps: [1],
    auth: () => ({ verifyIdToken: async () => ({ uid: 'u1', email_verified: true }) }),
    firestore: () => ({
      doc: p => ({ p, get: async () => ({ exists: false, data: () => ({}) }), set: async () => {} }),
      collection: () => ({
        select: () => ({ get: async () => ({ docs: Object.keys(spotDocs).map(id => ({ id })) }) }),
        doc: id => ({ id }),
      }),
      runTransaction: async fn => {
        txUsed = true;
        return fn({
          get: async q => typeof q.get === 'function' ? q.get() : ({ exists: false, data: () => ({}) }),
          set: (ref, d) => { if (ref.id) spotDocs[ref.id] = d; },
          delete: ref => { if (ref.id) delete spotDocs[ref.id]; },
        });
      },
    }),
  };
  Object.keys(require.cache).filter(k => k.includes(`${path.sep}api${path.sep}`)).forEach(k => delete require.cache[k]);
  const origLoad = Module._load;
  Module._load = function (req, ...rest) { return req === 'firebase-admin' ? fakeAdmin : origLoad.call(this, req, ...rest); };
  const saveSpots = require(path.join(ROOT, 'api', 'save-spots.js'));
  Module._load = origLoad;
  const saveRes = await new Promise(resolve => {
    const r = { setHeader () {}, status (c) { this.c = c; return this; }, json (d) { resolve({ c: this.c, d }); return this; } };
    saveSpots({ method: 'POST', headers: { authorization: 'Bearer tok' }, body: { spots: [{ id: 'new1', name: 'A' }, { id: 'new2', name: 'B' }] } }, r);
  });
  check(txUsed && saveRes.c === 200 && saveRes.d.saved === 1 && saveRes.d.skipped === 1, 'save-spots enforces 25-spot cap transactionally (1 saved, 1 skipped)');

  // 6. api/ai-gemini.js enforces server guardrail and rejects non-image inline data
  Object.keys(require.cache).filter(k => k.includes(`${path.sep}api${path.sep}`)).forEach(k => delete require.cache[k]);
  const aiDocs = { 'users/g1/meta/profile': { plan: 'grizzly' } };
  const aiAdmin = {
    apps: [1],
    auth: () => ({ verifyIdToken: async () => ({ uid: 'g1' }) }),
    firestore: () => ({
      doc: p => ({ get: async () => ({ exists: !!aiDocs[p], data: () => aiDocs[p] }), set: async d => { aiDocs[p] = d; } }),
      runTransaction: async fn => fn({ get: r => r.get(), set: (r, d) => r.set(d) }),
    }),
  };
  Module._load = function (req, ...rest) { return req === 'firebase-admin' ? aiAdmin : origLoad.call(this, req, ...rest); };
  const aiHandler = require(path.join(ROOT, 'api', 'ai-gemini.js'));
  Module._load = origLoad;
  process.env.GEMINI_API_KEY = 'test-key';
  let sentBody = null;
  const realFetch = global.fetch;
  global.fetch = async (u, o) => { sentBody = JSON.parse(o.body); return { ok: true, json: async () => ({ candidates: [{ content: { parts: [{ text: 'ok' }] } }] }) }; };
  const callAi = body => new Promise(resolve => {
    const r = { setHeader () {}, status (c) { this.c = c; return this; }, json (d) { resolve({ c: this.c, d }); return this; } };
    aiHandler({ method: 'POST', headers: { authorization: 'Bearer t' }, body: { body } }, r);
  });
  const badMime = await callAi({ contents: [{ role: 'user', parts: [{ inline_data: { mime_type: 'application/pdf', data: 'AAAA' } }] }] });
  check(badMime.c === 400, 'ai-gemini rejects non-image inline MIME types');
  const okAi = await callAi({
    contents: [{ role: 'user', parts: [{ text: 'tacos?' }] }],
    systemInstruction: { parts: [{ text: 'Custom context' }] },
    tools: [{ googleSearch: {} }], // should be stripped
  });
  check(okAi.c === 200 && !sentBody.tools && /Feed The Bear/.test(sentBody.systemInstruction.parts[0].text), 'ai-gemini prepends server guardrail and strips unapproved keys');
  global.fetch = realFetch;

  // 7. sw.js reminder hygiene
  const swSrc = fs.readFileSync(path.join(ROOT, 'sw.js'), 'utf8');
  check(!swSrc.includes('ðŸ'), 'sw.js has no mojibake emoji');
  check(swSrc.includes('MAX_SW_TIMER_MS') && swSrc.includes("icon: './icon-192.png'"), 'sw.js clamps reminder delay and uses real icon');

  // 8. build/minify.js covers all first-party scripts and preserves CSS descendant pseudo-classes
  const minSrc = fs.readFileSync(path.join(ROOT, 'build', 'minify.js'), 'utf8');
  for (const s of ['makes.js', 'games.js', 'imports2.js', 'year.js', 'style.css']) {
    check(minSrc.includes(`'${s}'`), `build/minify.js includes ${s}`);
  }
  const minCssFn = eval('(' + minSrc.match(/function minifyCss[\s\S]*?\n\}/)[0] + ')');
  const minOut = minCssFn('.parent :focus-visible { color: red; /* c */ }');
  check(minOut === '.parent :focus-visible{color:red}', `minifyCss preserves descendant pseudo-class space (${minOut})`);

  // 9. trust-layer.js fallbacks exist on disk & domain check has no substring false positives
  const tlSandbox = { window: {}, console: { log () {}, warn () {} }, URL };
  vm.runInNewContext(fs.readFileSync(path.join(ROOT, 'trust-layer.js'), 'utf8'), tlSandbox);
  const TL = tlSandbox.window.TrustLayer;
  check(TL.isParkedDomain('https://dan.com/buy') && TL.isParkedDomain('https://sub.dan.com/'), 'TrustLayer flags exact and subdomain parked hosts');
  check(!TL.isParkedDomain('https://jordan.com/menu') && !TL.isParkedDomain('https://sheridan.com/'), 'TrustLayer does not falsely flag jordan.com or sheridan.com as parked');
  for (const c of ['mexican', 'italian', 'japanese', 'chinese', 'indian', 'thai', 'american', 'pizza', 'sushi', 'unknown']) {
    const rel = TL.getFallbackPhotoForCuisine(c).replace(/^\.\//, '');
    check(fs.existsSync(path.join(ROOT, rel)), `TrustLayer fallback for ${c} exists on disk (${rel})`);
  }

  // 10. Extracted modules (map, stats, chat-cub, features) & lazy Leaflet loading
  const appHtml = fs.readFileSync(path.join(ROOT, 'app.html'), 'utf8');
  check(!appHtml.includes('unpkg.com/leaflet'), 'app.html no longer eagerly loads Leaflet on cold boot');
  for (const mod of ['map.js', 'stats.js', 'chat-cub.js', 'features.js']) {
    check(fs.existsSync(path.join(ROOT, mod)), `extracted module ${mod} exists`);
    check(appHtml.includes(`src="${mod}"`), `app.html loads ${mod}`);
    check(swSrc.includes(`./${mod}`), `sw.js precaches ${mod}`);
    check(minSrc.includes(`'${mod}'`), `build/minify.js minifies ${mod}`);
  }
  const mapSrc = fs.readFileSync(path.join(ROOT, 'map.js'), 'utf8');
  check(mapSrc.includes('function ensureLeaflet') && mapSrc.includes('unpkg.com/leaflet@1.9.4'), 'map.js lazy-loads Leaflet on demand');

  // 11. Share-recipient viral CTAs (invite.html top picks preview & vote.js Save-to-my-Bear)
  const inviteHtml = fs.readFileSync(path.join(ROOT, 'invite.html'), 'utf8');
  check(inviteHtml.includes('id="picks-preview"') && inviteHtml.includes('data.picks'), 'invite.html previews inviter top picks safely');
  const voteJs = fs.readFileSync(path.join(ROOT, 'vote.js'), 'utf8');
  check(voteJs.includes('share-target') && voteJs.includes('Save to my Bear'), 'vote.js adds 1-tap Save to my Bear CTA on winner card');

  // 12. Ops workflows: firestore-rules auto-deploy & Node 24 actions
  const rulesWf = fs.readFileSync(path.join(ROOT, '.github', 'workflows', 'firestore-rules.yml'), 'utf8');
  check(rulesWf.includes('scripts/deploy-firestore-rules.js') && rulesWf.includes('actions/checkout@v6'), 'firestore-rules.yml deploys rules with Node 24 actions');
  const testWf = fs.readFileSync(path.join(ROOT, '.github', 'workflows', 'test.yml'), 'utf8');
  check(!testWf.includes('actions/checkout@v4') && !testWf.includes('actions/setup-node@v4'), 'test.yml uses Node 24 actions without deprecation warnings');

  finish('hardening');
})();
