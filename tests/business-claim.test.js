// Restaurant claims (ftb-v235): a business claims its spot from the
// app's place page or from a cave card, the lead lands in
// businessClaims, and the owner reads them in owner.html.
// - The endpoint validates hard: no email, no attestation, no claim.
// - Cave cards carry the place and the cave handle into claim.html.
// - The form posts the entry point's place, locked, and confirms warm.
const path = require('path');
const Module = require('module');
const { BASE, SHOTS, check, launch, newPage, closeAllDialogs, finish } = require('./lib');

// ── One fake Firebase for both API modules ──
const leads = [];
const docs = {
  'handles/claim_cave': { public: true, uid: 'claimUid12345', id: 'claimshare001' },
  'profiles/claimshare001': { uid: 'claimUid12345', u: 'Clara', profile: {
    picks: [
      { n: 'Tacos Chiwas', c: 'Mexican', a: 'Phoenix', r: 5, g: ['Birria quesatacos'], s: [] },
      { n: '<script>x</script>', c: 'Pizza', a: 'A&B Road', r: 4, g: [], s: [] },
    ],
    wants: [{ n: 'Chula Seafood', c: 'Seafood', a: 'Scottsdale' }],
  } },
  'users/claimUid12345/meta/profile': { makes: [{ name: 'Sunday Ramen', again: true }] },
};
const collections = {
  'users/claimUid12345/restaurants': [],
  // The owner's lead list reads these back (doc-shaped entries).
  businessClaims: [
    { id: 'claimDoc1', data: { placeName: 'Tacos Chiwas', placeId: 'ChIJabc123_-', address: 'Phoenix, AZ', source: 'cave', caveHandle: 'claim_cave', claimantName: 'Maria Lopez', role: 'owner', email: 'maria@example.com', phone: '555-0100', attestation: true, at: '2026-12-08T10:00:00.000Z' } },
    { id: 'claimDoc2', data: { placeName: 'Claim Me Tacos', placeId: '', address: '1 Main St, Phoenix', source: 'app', caveHandle: '', claimantName: 'Sam Reyes', role: 'manager', email: 'sam@example.com', phone: '', attestation: true, at: '2026-12-08T09:00:00.000Z' } },
  ],
};
const ref = p => ({
  p,
  get: async () => ({ exists: !!docs[p], data: () => docs[p] }),
  set: async (d, o) => { docs[p] = o?.merge ? { ...(docs[p] || {}), ...d } : d; },
  delete: async () => { delete docs[p]; },
});
const fake = {
  apps: [1],
  auth: () => ({
    verifyIdToken: async () => ({ email: 'cmc@conniemichelleconsulting.com', email_verified: true }),
    listUsers: async () => ({ users: [], pageToken: undefined }),
    getUser: async () => ({ email: 'someone@example.com' }),
    getUserByEmail: async () => ({ uid: 'ownerUid12345' }),
  }),
  firestore: () => ({
    doc: ref,
    collection: name => {
      const c = {
        add: async d => { if (name === 'businessClaims') leads.push(d); return { id: `lead${leads.length}` }; },
        orderBy: () => c, limit: () => c, where: () => c,
        get: async () => ({ docs: (collections[name] || []).map(d => ({ id: d?.id || '', data: () => (d && typeof d === 'object' && 'data' in d ? d.data : d) })) }),
      };
      return c;
    },
    runTransaction: async fn => fn({ get: r => r.get(), set: (r, d, o) => { docs[r.p] = o?.merge ? { ...(docs[r.p] || {}), ...d } : d; }, delete: r => { delete docs[r.p]; } }),
  }),
};
const orig = Module._load;
Module._load = function (req, ...rest) {
  if (req === 'firebase-admin') return fake;
  if (req === 'stripe') return function StripeStub () {};
  return orig.call(this, req, ...rest);
};
const claimApi = require(path.join(__dirname, '..', 'api', 'business-claim.js'));
const creatorApi = require(path.join(__dirname, '..', 'api', 'creator.js'));
const ownerApi = require(path.join(__dirname, '..', 'api', 'owner.js'));
Module._load = orig;

let ipN = 0;
const post = body => new Promise(resolve => {
  let status = 200;
  const res = { setHeader () {}, status (c) { status = c; return this; }, json (d) { resolve({ status, ...d }); return this; } };
  claimApi({ method: 'POST', body, headers: { 'x-forwarded-for': `10.1.0.${++ipN}` } }, res);
});
const view = h => new Promise(resolve => {
  const res = { h: {}, setHeader (k, v) { this.h[k] = v; }, status (c) { this.c = c; return this; }, send (d) { resolve({ status: this.c, html: String(d) }); return this; } };
  creatorApi({ method: 'GET', query: { h }, headers: { 'x-forwarded-for': '10.2.0.1' } }, res);
});

const good = { placeName: 'Tacos Chiwas', placeId: 'ChIJabc123_-', address: 'Phoenix, AZ', source: 'app', caveHandle: '',
  claimantName: 'Maria Lopez', role: 'owner', email: 'MARIA@Example.com', phone: '555-0100', attestation: true };

(async () => {
  // ── Endpoint: the happy path, from the app ──
  let r = await post(good);
  check(r.status === 200 && r.ok === true, `a full claim from the app is accepted (${JSON.stringify(r)})`);
  check(leads.length === 1, 'the lead is stored');
  const lead = leads[0] || {};
  check(lead.placeName === 'Tacos Chiwas' && lead.placeId === 'ChIJabc123_-' && lead.address === 'Phoenix, AZ', 'the place and its Google id ride along');
  check(lead.claimantName === 'Maria Lopez' && lead.role === 'owner' && lead.phone === '555-0100', 'the claimant rides along');
  check(lead.email === 'maria@example.com', 'the email is stored lowercased');
  check(lead.source === 'app' && lead.caveHandle === '' && lead.attestation === true && typeof lead.at === 'string', 'source, attestation and timestamp are stored');

  // ── Endpoint: from a cave card, the handle is kept ──
  r = await post({ ...good, source: 'cave', caveHandle: '@Claim_Cave', placeId: '' });
  check(r.status === 200 && leads.length === 2 && leads[1].source === 'cave' && leads[1].caveHandle === 'claim_cave', 'a cave claim keeps the cave handle, tidied');

  // ── Endpoint: validation ──
  const before = leads.length;
  r = await post({ ...good, email: '' });
  check(r.status === 400 && leads.length === before, 'no email, no claim');
  r = await post({ ...good, email: 'not-an-email' });
  check(r.status === 400 && leads.length === before, 'a malformed email is rejected');
  r = await post({ ...good, attestation: false });
  check(r.status === 400 && leads.length === before, 'no attestation, no claim');
  r = await post({ ...good, attestation: 'yes' });
  check(r.status === 400 && leads.length === before, 'the attestation must be a real yes');
  r = await post({ ...good, role: 'chef' });
  check(r.status === 400 && leads.length === before, 'an unknown role is rejected');
  r = await post({ ...good, placeName: '' });
  check(r.status === 400 && leads.length === before, 'no place, no claim');
  r = await post({ ...good, claimantName: '  ' });
  check(r.status === 400 && leads.length === before, 'no claimant name, no claim');

  // ── Endpoint: caps and cleaning ──
  r = await post({ ...good, placeName: 'x'.repeat(300), claimantName: 'y'.repeat(200), address: 'z'.repeat(300) });
  const capped = leads[leads.length - 1] || {};
  check(r.status === 200 && capped.placeName.length === 80 && capped.claimantName.length === 60 && capped.address.length === 120, 'oversized fields are capped, not stored whole');
  r = await post({ ...good, placeId: 'bad id!<script>' });
  check(r.status === 200 && leads[leads.length - 1].placeId === '', 'a junk place id is dropped, the claim still lands');
  r = await post({ ...good, placeName: '<b>Tacos</b>' });
  check(r.status === 200 && !/[<>]/.test(leads[leads.length - 1].placeName), 'angle brackets never reach the lead list');

  // ── Endpoint: wrong method ──
  r = await new Promise(resolve => {
    let status = 200;
    const res = { setHeader () {}, status (c) { status = c; return this; }, json (d) { resolve({ status, ...d }); return this; } };
    claimApi({ method: 'GET', headers: {} }, res);
  });
  check(r.status === 405, 'a GET is refused');

  // ── Cave page: the claim door on every place card ──
  const pg = await view('claim_cave');
  check(pg.status === 200, 'the cave page renders');
  check((pg.html.match(/class="spot-claim"/g) || []).length === 3, 'one claim link per place card (2 been, 1 want), none anywhere else');
  check(pg.html.includes('href="/claim.html?from=cave&amp;cave=claim_cave&amp;place=Tacos%20Chiwas&amp;addr=Phoenix"'), 'the been-there card carries its place and the cave handle');
  check(pg.html.includes('place=Chula%20Seafood&amp;addr=Scottsdale'), 'the want card carries its place too, still a want');
  check(pg.html.includes('place=%3Cscript%3Ex%3C%2Fscript%3E') && !pg.html.includes('<script>x</script>'), 'a hostile place name is encoded in the link and escaped on the page');
  const makesAt = pg.html.indexOf('id="what-i-cooked"');
  check(makesAt > -1 && !pg.html.slice(makesAt).includes('spot-claim'), 'home cooking carries no claim link - a make is not a restaurant');

  // ── Owner portal: the leads are readable, newest served first ──
  const portal = await new Promise(resolve => {
    let status = 200;
    const res = { setHeader () {}, status (c) { status = c; return this; }, json (d) { resolve({ status, ...d }); return this; } };
    ownerApi({ method: 'GET', query: {}, headers: { authorization: 'Bearer ownertoken' } }, res);
  });
  check(portal.status === 200 && Array.isArray(portal.claims) && portal.claims.length === 2, `the owner portal serves the lead list (${portal.status})`);
  const maria = (portal.claims || []).find(c => c.email === 'maria@example.com') || {};
  check(maria.placeName === 'Tacos Chiwas' && maria.claimantName === 'Maria Lopez' && maria.role === 'owner' && maria.phone === '555-0100', 'a lead carries the place and the claimant');
  check(maria.source === 'cave' && maria.caveHandle === 'claim_cave' && maria.at === '2026-12-08T10:00:00.000Z', 'and where it came from, and when');

  // ── Browser: the form, arrived from a cave card ──
  const browser = await launch();
  try {
    const p = await newPage(browser, { viewport: { width: 412, height: 915 } });
    let sent = null;
    await p.route('**/api/business-claim', route => {
      sent = JSON.parse(route.request().postData() || '{}');
      route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ok: true }) });
    });
    await p.goto(`${BASE}/claim.html?from=cave&cave=claim_cave&place=Tacos%20Chiwas&addr=1420%20W%20Main%20St`);
    check(await p.locator('#place-locked').isVisible(), 'the cave claim opens with the place locked in');
    check((await p.locator('#place-name').innerText()) === 'Tacos Chiwas' && (await p.locator('#place-addr').innerText()) === '1420 W Main St', 'and it is the card\'s place, name and address');
    check(await p.locator('#place-edit').isHidden(), 'the locked place is not editable');
    await p.screenshot({ path: require('path').join(SHOTS, 'claim-cave.png'), fullPage: true });
    await p.fill('#f-name', 'Maria Lopez');
    await p.selectOption('#f-role', 'owner');
    await p.fill('#f-email', 'maria@example.com');
    await p.check('#f-attest');
    await p.click('#go');
    await p.waitForSelector('#done:not([hidden])');
    check(/Thanks - we will be in touch/.test(await p.locator('#done h1').innerText()), 'a sent claim confirms warm');
    check(sent && sent.placeName === 'Tacos Chiwas' && sent.address === '1420 W Main St' && sent.source === 'cave' && sent.caveHandle === 'claim_cave' && sent.placeId === '', 'the cave claim posts the locked place and the cave');
    check(sent && sent.claimantName === 'Maria Lopez' && sent.role === 'owner' && sent.email === 'maria@example.com' && sent.attestation === true, 'and the claimant, attested');
    check(!p.errors.length, `no form errors from the cave path (${p.errors.join(' | ')})`);
    await p.context().close();

    // ── Browser: a server no shows on the form, nothing confirms ──
    const q = await newPage(browser, { viewport: { width: 412, height: 915 } });
    await q.route('**/api/business-claim', route => route.fulfill({ status: 400, contentType: 'application/json', body: JSON.stringify({ error: 'Add an email we can reach you at.' }) }));
    await q.goto(`${BASE}/claim.html?from=app&place=Claim%20Me%20Tacos&addr=1%20Main%20St&pid=ChIJtest123abc`);
    await q.fill('#f-name', 'Sam Reyes');
    await q.selectOption('#f-role', 'manager');
    await q.fill('#f-email', 'sam@example.com');
    await q.check('#f-attest');
    await q.click('#go');
    await q.waitForFunction(() => document.getElementById('err').textContent.includes('reach you'));
    check(await q.locator('#done').isHidden(), 'a rejected claim shows no confirmation');
    check(await q.locator('#go').isEnabled(), 'and the form can be tried again');

    // ── Browser: the app place page carries the door ──
    const a = await newPage(browser, { viewport: { width: 412, height: 915 }, seed: [
      { id: 'claimspot', name: 'Claim Me Tacos', status: 'visited', address: '1 Main St, Phoenix', placeId: 'ChIJtest123abc', tags: [], visits: [], dishes: [] },
    ] });
    await a.route(/overpass|nominatim|open-meteo|place-info|wikimedia/, r => r.abort());
    await a.route('**/api/food-events**', r => r.fulfill({ json: { events: [], at: Date.now() } }));
    await a.goto(`${BASE}/app.html`);
    await a.waitForTimeout(1200);
    await closeAllDialogs(a);
    await a.evaluate(() => openDetailModal('claimspot'));
    await a.waitForSelector('#detail-overlay:not(.hidden)');
    const href = await a.locator('#detail-claim-link').getAttribute('href');
    check(!!href && href.startsWith('/claim.html?') && href.includes('from=app') && href.includes('place=Claim+Me+Tacos') && href.includes('pid=ChIJtest123abc'), `the place page claim link carries this spot (${href})`);
    check(await a.locator('#detail-claim-link').isVisible(), 'and the claim line is there to tap');
    await a.locator('#detail-claim-link').click();
    await a.waitForSelector('#place-name');
    check((await a.locator('#place-name').innerText()) === 'Claim Me Tacos' && (await a.locator('#place-addr').innerText()) === '1 Main St, Phoenix', 'tapping it opens the form locked to the place page\'s spot');
    await a.screenshot({ path: require('path').join(SHOTS, 'claim-app.png'), fullPage: true });
    await a.context().close();
  } finally {
    await browser.close();
  }

  finish('business-claim');
})().catch(err => { console.error(err); process.exitCode = 1; finish('business-claim'); });
