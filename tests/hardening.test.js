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

  // firebase-admin 14 has no admin.firestore(): API files go through api/_admin.js.
  const direct = fs.readdirSync(path.join(ROOT, 'api')).filter(f => f !== '_admin.js' && /require\('firebase-admin/.test(fs.readFileSync(path.join(ROOT, 'api', f), 'utf8')));
  check(direct.length === 0, `API files load Firebase through api/_admin.js (direct: ${direct.join(', ') || 'none'})`);

  // jose 6 is ES-module only, and Vercel's function loader can't require() that:
  // every API route crashed on the preview until it was held at 5.
  const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
  check(/^\^5\./.test(pkg.overrides?.['jwks-rsa']?.jose || ''), 'jose stays on version 5, which Vercel can load');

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

  // 13. Swipe Together live match mode (api/vote.js + vote.html + vote.js)
  const voteDocs = { 'users/hostG/meta/profile': { plan: 'grizzly' } };
  const voteAdmin = {
    apps: [1],
    auth: () => ({ verifyIdToken: async t => ({ uid: t.replace('tok-', '') }) }),
    firestore: () => ({
      doc: p => ({
        set: async (d, o) => { voteDocs[p] = o?.merge ? { ...(voteDocs[p] || {}), ...d } : d; },
        get: async () => ({ exists: !!voteDocs[p], data: () => JSON.parse(JSON.stringify(voteDocs[p])) }),
      }),
    }),
  };
  const votePath = path.join(ROOT, 'api', 'vote.js');
  delete require.cache[votePath];
  delete require.cache[path.join(ROOT, 'api', '_admin.js')];
  const origVoteLoad = Module._load;
  Module._load = function (req, ...rest) { return req === 'firebase-admin' ? voteAdmin : origVoteLoad.call(this, req, ...rest); };
  const voteApi = require(votePath);
  Module._load = origVoteLoad;
  const hitVote = (method, { query = {}, body = {}, as = '' } = {}) => new Promise(resolve => {
    let status = 200;
    voteApi(
      { method, query, body, headers: { 'x-forwarded-for': '203.0.113.77', ...(as ? { 'x-ftb-token': `tok-${as}` } : {}) } },
      { status (s) { status = s; return this; }, setHeader () {}, json (d) { resolve({ status, ...d }); return this; } }
    );
  });
  const eightSpots = Array.from({ length: 8 }, (_, i) => ({ name: `Spot ${i + 1}`, cuisine: 'Tacos', rating: i === 2 ? 5 : 4 }));
  const swCreated = await hitVote('POST', { body: { action: 'create', mode: 'swipe', host: 'Connie', options: eightSpots }, as: 'hostG' });
  check(swCreated.status === 200 && swCreated.mode === 'swipe' && /^[A-Z0-9]{6}$/.test(swCreated.code), 'Swipe Together creates a swipe-mode room with up to 10 options');
  await hitVote('POST', { body: { action: 'vote', code: swCreated.code, voter: { id: 'swipevoter1111', name: 'Connie' }, yes: [0, 2] } });
  const swMatch = await hitVote('POST', { body: { action: 'vote', code: swCreated.code, voter: { id: 'swipevoter2222', name: 'Sam' }, yes: [2, 5] } });
  check(swMatch.mode === 'swipe' && Array.isArray(swMatch.matches) && swMatch.matches.join() === '2', 'Swipe Together computes mutual matches when 2+ phones swipe Yum');
  const voteHtml = fs.readFileSync(path.join(ROOT, 'vote.html'), 'utf8');
  check(voteHtml.includes('id="vote-swipe"') && voteHtml.includes('href="app.html"'), 'vote.html includes Swipe Together deck while preserving app.html promo link');

  // 14. Receipt & Screenshot Vision scanner (ai.js + Just Ate + Quick Add)
  const aiSandbox = { window: {}, localStorage: { getItem: () => '', setItem () {}, removeItem () {} }, console: { log () {}, warn () {} } };
  vm.runInNewContext(fs.readFileSync(path.join(ROOT, 'ai.js'), 'utf8'), aiSandbox);
  const AIMod = aiSandbox.window.AI;
  check(typeof AIMod.scanReceiptOrScreenshot === 'function', 'AI.scanReceiptOrScreenshot is defined');
  AIMod.callVision = async () => '```json\n{"kind":"receipt","name":"Sakura Ramen","address":"123 Main St","cuisine":"Ramen","totalSpend":48.75,"dishes":[{"name":"Spicy Miso Ramen","price":18},{"name":"Gyoza","price":9.5}],"date":"2026-12-12","note":"Extra chili oil"}\n```';
  const scanned = await AIMod.scanReceiptOrScreenshot('ZmFrZQ==', 'image/jpeg');
  check(scanned.kind === 'receipt' && scanned.name === 'Sakura Ramen' && scanned.totalSpend === 48.75 && scanned.dishes.length === 2 && scanned.date === '2026-12-12', 'AI.scanReceiptOrScreenshot parses fenced JSON receipt output cleanly');
  check(appHtml.includes('id="just-ate-scan-btn"') && appHtml.includes('id="just-ate-spend"'), 'Just Ate modal includes receipt scan button and spend field');
  const cubJs = fs.readFileSync(path.join(ROOT, 'cub.js'), 'utf8');
  check(cubJs.includes('qa-scan-btn') && cubJs.includes('scanReceiptOrScreenshot'), 'Quick Add supports scanning receipts and food screenshots');

  // 15. 15-Second Interactive Craving Picker on index.html
  const indexHtml = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  check(indexHtml.includes('id="craving-demo"') && indexHtml.includes('id="craving-matchup"') && indexHtml.includes('app.html?craving='), 'index.html includes the 15-second interactive craving demo linking to app.html?craving=');
  for (const img of ['tacos.jpg', 'sushi.jpg', 'ramen.jpg', 'pizza.jpg', 'burger.jpg', 'pad_thai.jpg']) {
    check(fs.existsSync(path.join(ROOT, 'assets', 'food', img)), `craving demo photo assets/food/${img} exists on disk`);
  }

  // 16. Friend Taste Match % & Both Want to Try (friends.js)
  const friendsSrc = fs.readFileSync(path.join(ROOT, 'friends.js'), 'utf8');
  const niceMatch = friendsSrc.match(/function niceCuisine[\s\S]*?\n\}/);
  const tmMatch = friendsSrc.match(/const fxCuisine[\s\S]*?window\.computeTasteMatch = computeTasteMatch;/);
  check(!!niceMatch && !!tmMatch, 'friends.js defines pure computeTasteMatch helper');
  const tmSandbox = { window: {} };
  vm.runInNewContext(`${niceMatch[0]}\n${tmMatch[0]}`, tmSandbox);
  const mySpots = [
    { name: 'Sakura Ramen', cuisine: 'Japanese', status: 'visited', myRating: 5 },
    { name: 'El Compadre', cuisine: 'Mexican', status: 'visited', myRating: 5 },
    { name: 'Pizzeria Bianco', cuisine: 'Pizza', status: 'want-to-try', myRating: 0 },
  ];
  const friendData = {
    picks: [
      { n: 'Sakura Ramen', c: 'Japanese', r: 5 },
      { n: 'Tacos Chiwas', c: 'Mexican', r: 4 },
    ],
    w: [{ d: 'Margherita', at: 'Pizzeria Bianco' }],
  };
  const tmRes = tmSandbox.window.computeTasteMatch(mySpots, friendData, []);
  check(tmRes.pct >= 80 && tmRes.pct <= 99, `computeTasteMatch scores high overlap accurately (${tmRes.pct}%)`);
  check(tmRes.sharedLoved.includes('Sakura Ramen'), 'computeTasteMatch detects shared loved spots');
  check(tmRes.bothWant.length === 1 && tmRes.bothWant[0].name === 'Pizzeria Bianco', 'computeTasteMatch detects mutual Want to Try spots');
  check(tmRes.sharedCuisines.includes('Japanese') && tmRes.sharedCuisines.includes('Mexican'), 'computeTasteMatch lists shared cuisines');
  const tmSparse = tmSandbox.window.computeTasteMatch([{ name: 'Only One', cuisine: 'Thai', status: 'visited', myRating: 5 }], friendData, []);
  check(tmSparse.pct === null, 'computeTasteMatch returns null when fewer than 2 spots exist to compare');

  // 17. Lazy-loaded QRCode & decision.js module extraction
  check(!appHtml.includes('qrcodejs@1.0.0/qrcode.min.js'), 'app.html no longer eagerly loads external qrcode.min.js');
  check(friendsSrc.includes('async function ensureQrCode') && friendsSrc.includes('window.ftbLoadScript'), 'friends.js lazy-loads qrcode.min.js via ensureQrCode()');
  check(fs.existsSync(path.join(ROOT, 'decision.js')) && appHtml.includes('src="decision.js"') && swSrc.includes('./decision.js') && minSrc.includes("'decision.js'"), 'decision.js is extracted and registered across app.html, sw.js, and build/minify.js');

  // 18. 1-Tap Swipe Together from friend profiles & cards
  const decSrc = fs.readFileSync(path.join(ROOT, 'decision.js'), 'utf8');
  check(decSrc.includes('async function startSwipeWithFriend') && decSrc.includes('window.startSwipeWithFriend = startSwipeWithFriend'), 'decision.js exports startSwipeWithFriend()');
  check(friendsSrc.includes('id="guest-swipe-together"') && friendsSrc.includes('fx-swipe-together'), 'friends.js wires 1-tap Swipe Together on friend profiles and cards');

  // 19. Creator Bear Cave SEO JSON-LD & per-spot 1-tap Save links
  const creatorSrc = fs.readFileSync(path.join(ROOT, 'api', 'creator.js'), 'utf8');
  check(creatorSrc.includes('application/ld+json') && creatorSrc.includes("'@type': 'ProfilePage'") && creatorSrc.includes('rel="canonical"'), 'api/creator.js emits Schema.org ProfilePage JSON-LD and canonical tag');
  check(creatorSrc.includes('class="pick-save"') && creatorSrc.includes('share-target=1') && creatorSrc.includes("'.want-add, .pick-save'"), 'api/creator.js renders 1-tap Save links on picks and hides them for cave owner');

  // 20. Upgraded aiPhotoFill + Offline auto-reconnect flush
  const appSrc = fs.readFileSync(path.join(ROOT, 'app.js'), 'utf8');
  const photoFillFn = appSrc.slice(appSrc.indexOf('async function aiPhotoFill'), appSrc.indexOf('async function aiPhotoFill') + 1600);
  check(photoFillFn.includes('shrinkImageToJpeg') && photoFillFn.includes('AI.scanReceiptOrScreenshot') && !photoFillFn.includes('new FileReader'), 'aiPhotoFill compresses images and uses AI.scanReceiptOrScreenshot');
  check(appSrc.includes('async function flushOfflineQueue') && appSrc.includes('window.flushOfflineQueue = flushOfflineQueue'), 'app.js exposes flushOfflineQueue() for automatic offline sync & geocode backfill');

  // 21. discovery.js extraction & registration
  check(fs.existsSync(path.join(ROOT, 'discovery.js')) && appHtml.includes('src="discovery.js"') && swSrc.includes('./discovery.js') && minSrc.includes("'discovery.js'"), 'discovery.js is extracted and registered across app.html, sw.js, and build/minify.js');

  // 22. Bulletproof sw.js install & slow-network ignoreSearch fallback
  check(!swSrc.includes('unpkg.com/leaflet'), 'sw.js no longer eagerly precaches third-party Leaflet on install');
  check(swSrc.includes('OPTIONAL_ASSETS') && swSrc.includes('Promise.allSettled'), 'sw.js installs optional external fonts with Promise.allSettled');
  check(swSrc.includes('c.match(e.request, matchOpts)'), 'sw.js slow-network fallback respects ignoreSearch for share/craving navigation links');

  // 23. index.html SoftwareApplication JSON-LD & manifest.json PWA shortcuts
  check(indexHtml.includes('application/ld+json') && indexHtml.includes('"SoftwareApplication"') && indexHtml.includes('"Organization"'), 'index.html includes SoftwareApplication and Organization JSON-LD');
  const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, 'manifest.json'), 'utf8'));
  const scUrls = (manifest.shortcuts || []).map(s => s.url);
  check(scUrls.includes('./app.html?action=justate') && scUrls.includes('./app.html?action=swipe'), 'manifest.json includes Just Ate and Swipe Together PWA shortcuts');

  // 24. Swipe Together Share Match & Spin Tie-Breaker
  check(voteJs.includes('id="vote-share-match"') && voteJs.includes('id="vote-spin-match"') && voteJs.includes('shareMatchResult'), 'vote.js renders Share match and Spin tie-breaker actions on Swipe Together matches');

  // 25. Deep dish & visit-note search + Matched dish pill
  const searchFns = appSrc.match(/function _normSearch[\s\S]*?function getFiltered/);
  check(!!searchFns, 'app.js defines _normSearch, matchesRestaurantSearch, and matchedDishForSearch');
  const searchSandbox = { dishesOf: r => r.dishes || [] };
  vm.runInNewContext(searchFns[0].replace(/function getFiltered$/, ''), searchSandbox);
  const sampleSpot = {
    name: 'Sakura House', cuisine: 'Japanese', notes: '', address: '123 Main', tags: [],
    dishes: [{ name: 'Spicy Miso Ramen', note: 'extra garlic chili oil' }],
    visits: [{ dish: 'Crispy Gyoza', note: 'best patio table' }],
  };
  check(searchSandbox.matchesRestaurantSearch(sampleSpot, 'garlic chili'), 'matchesRestaurantSearch matches dish notes');
  check(searchSandbox.matchesRestaurantSearch(sampleSpot, 'patio table'), 'matchesRestaurantSearch matches visit notes');
  check(searchSandbox.matchesRestaurantSearch(sampleSpot, 'crispy gyoza'), 'matchesRestaurantSearch matches visit dishes');
  check(searchSandbox.matchedDishForSearch(sampleSpot, 'miso') === 'Spicy Miso Ramen', 'matchedDishForSearch highlights matching dish name');
  check(searchSandbox.matchedDishForSearch(sampleSpot, 'sakura') === '', 'matchedDishForSearch stays quiet when restaurant name itself matches');
  check(appSrc.includes('card-dish-match'), 'restaurant cards render Matched dish highlight pill');

  // 26. tonight.js & just-ate.js extraction & registration
  for (const mod of ['tonight.js', 'just-ate.js']) {
    check(fs.existsSync(path.join(ROOT, mod)) && appHtml.includes(`src="${mod}"`) && swSrc.includes(`./${mod}`) && minSrc.includes(`'${mod}'`), `${mod} is extracted and registered across app.html, sw.js, and build/minify.js`);
  }

  // 27. .card-dish-match styling in style.css (dark & light mode)
  const styleCss = fs.readFileSync(path.join(ROOT, 'style.css'), 'utf8');
  check(styleCss.includes('.card-highlight.card-dish-match') && styleCss.includes('body.light-mode .card-highlight.card-dish-match'), 'style.css styles .card-highlight.card-dish-match in both dark and light modes');

  // 28. Host Swipe Together CTA in decision.js
  check(decSrc.includes('Open &amp; swipe ›') && decSrc.includes("label: 'Swipe now'"), 'decision.js labels swipe rooms and offers Swipe now toast action');

  // 29. Filtered list Pick one randomizer
  check(appHtml.includes('id="list-pick-one"') && appSrc.includes("getElementById('list-pick-one')"), 'app.html and app.js wire #list-pick-one randomizer');

  // 30. Copy Top 5 Recommendation List (friends.js + app.html)
  check(appHtml.includes('id="profile-top5-btn"') && friendsSrc.includes('window.buildTop5Text = buildTop5Text'), 'app.html and friends.js provide 1-tap Copy Top 5 List');
  const top5Match = friendsSrc.match(/function buildTop5Text[\s\S]*?window\.buildTop5Text = buildTop5Text;/);
  const top5Sandbox = { window: {}, state: { restaurants: [] }, dishesOf: r => r.dishes || [] };
  vm.runInNewContext(top5Match[0], top5Sandbox);
  const top5Txt = top5Sandbox.window.buildTop5Text([
    { name: 'Sakura Ramen', cuisine: 'Japanese', status: 'visited', myRating: 5, isFavorite: true, dishes: [{ name: 'Spicy Miso', verdict: 'again' }] },
    { name: 'Want Spot', cuisine: 'Thai', status: 'want-to-try', myRating: 5, dishes: [] },
    { name: 'Closed Spot', cuisine: 'Pizza', status: 'visited', myRating: 5, permanentlyClosed: true, dishes: [] },
  ], 'connie');
  check(top5Txt.includes('1. Sakura Ramen (Japanese · ★★★★★ · get Spicy Miso)') && !top5Txt.includes('Want Spot') && !top5Txt.includes('Closed Spot') && top5Txt.includes('https://www.feed-the-bear.com/@connie'), 'buildTop5Text formats top visited rated spots with go-to dish and Bear Cave link');

  // 31. media-drop.js extraction & registration
  check(fs.existsSync(path.join(ROOT, 'media-drop.js')) && appHtml.includes('src="media-drop.js"') && swSrc.includes('./media-drop.js') && minSrc.includes("'media-drop.js'"), 'media-drop.js is extracted and registered across app.html, sw.js, and build/minify.js');

  // 32. Swipe Together Play Again / Pick different spots link
  check(voteHtml.includes('id="vote-new-round"') && voteHtml.includes('href="app.html?action=swipe"') && voteJs.includes("vote-new-round"), 'vote.html and vote.js provide a Pick different spots in Bear link for Swipe Together rooms');

  // 33. Cave Shop & Printful Merch Store entry points
  check(appHtml.includes('id="cave-shop-merch-card"') && appHtml.includes('https://feedthebear.printful.me/') && appHtml.includes('id="account-cave-shop-row"') && appHtml.includes('id="my-cave-shop-btn"') && appHtml.includes('data-more="cave-shop"'), 'app.html surfaces Cave Shop and Printful Merch Store across Home, Account, Game Den, Cave Shop, and Footer');
  check(appSrc.includes("'cave-shop'") && appSrc.includes("getElementById('account-cave-shop-row')"), 'app.js wires Cave Shop in TOOL_ACTIONS and Account portal');

  // 34. Daily Challenge modal uses clean SVGs with no emojis
  const dcBlock = appHtml.slice(appHtml.indexOf('id="dailychallenge-overlay"'), appHtml.indexOf('id="dish-board-overlay"'));
  check(dcBlock.includes('dc-challenge-eyebrow') && !dcBlock.includes('🔥') && !dcBlock.includes('✅'), 'Daily Challenge modal uses clean SVGs without emojis');

  // 35. Cave Shop live preview stage, in-scene decor overlay, and Printful merch products
  check(appHtml.includes('id="cave-shop-preview-stage"') && appHtml.includes('id="cave-shop-tabs"') && appHtml.includes('id="my-cave-home-decor"') && appHtml.includes('id="cave-shop-merch"') && appHtml.includes('id="my-cave-merch-strip"'), 'app.html includes Cave Shop live preview stage, tabs, in-scene decor overlay, and Printful merch showcase');
  check(friendsSrc.includes('function renderCaveShopPreview') && friendsSrc.includes('function _caveDecorOverlayHtml') && friendsSrc.includes('const PRINTFUL_MERCH') && friendsSrc.includes('cave-shop-progress-bar'), 'friends.js renders Cave Shop live preview, in-scene decor overlay, Printful merch, and progress bars');
  for (const m of ['champion-hoodie.jpg', 'zip-hoodie.jpg', 'oversized-tee.jpg', 'womens-vneck.jpg', 'bucket-hat.jpg', 'dad-hat.jpg', 'kindle-case.jpg', 'stickers.jpg']) {
    check(fs.existsSync(path.join(ROOT, 'assets', 'merch', m)), `Printful merch photo assets/merch/${m} exists on disk`);
  }

  // 36. Public Cave Page (api/creator.js) HD wood, food photo fallbacks, cuisine filters, and Swipe Together CTA
  check(creatorSrc.includes('foodPhotoFor') && creatorSrc.includes('cave-picks-filters') && creatorSrc.includes("assets/textures/wood.jpg") && creatorSrc.includes('action=swipe'), 'api/creator.js uses HD wood texture, food photo fallbacks, cuisine filters, and Swipe Together CTA');

  // 37. Three.js 3D Cave Engine (cave3d.js) registered and wired
  check(fs.existsSync(path.join(ROOT, 'cave3d.js')) && appHtml.includes('src="cave3d.js"') && swSrc.includes('./cave3d.js') && minSrc.includes("'cave3d.js'") && appHtml.includes('id="cave-shop-preview-3d"'), 'cave3d.js is registered across app.html, sw.js, and build/minify.js with View 3D toggle');

  finish('hardening');
})();
