// Public creator pages (feed-the-bear.com/@handle): opt-in, show top spots
// and what to order, and one button that joins, follows and saves them.
// Creators see visits and joins. The page escapes everything it shows.
const path = require('path');
const Module = require('module');
const { BASE, ROOT, check, launch, newPage, finish } = require('./lib');

(async () => {
  // ── Server, with a fake Firebase ──
  const docs = {
    'profiles/connieshare01': { uid: 'connieUid12345', u: 'Connie <b>', profile: { picks: [
      { n: 'Tacos Chiwas', c: 'Mexican', a: 'Phoenix', r: 5, g: ['Birria quesatacos'], s: ['Horchata'], p: 'javascript:alert(1)' },
      { n: '<script>x</script>', c: 'Pizza', r: 4 },
    ] } },
    'profiles/samshare0001': { uid: 'samUid1234567', u: 'Sam' },
  };
  const ref = p => ({ p, get: async () => ({ data: () => docs[p] }), set: async d => { docs[p] = d; }, delete: async () => { delete docs[p]; } });
  const fake = {
    apps: [1],
    auth: () => ({ verifyIdToken: async t => { if (!t.startsWith('token-')) throw new Error('bad'); return { uid: t.slice(6) }; } }),
    firestore: () => ({
      doc: ref,
      runTransaction: async fn => fn({ get: r => r.get(), set: (r, d) => { docs[r.p] = d; }, delete: r => { delete docs[r.p]; } }),
    }),
  };
  const orig = Module._load;
  Module._load = function (req, ...rest) { return req === 'firebase-admin' ? fake : orig.call(this, req, ...rest); };
  const handleApi = require(path.join(ROOT, 'api', 'handle.js'));
  const creatorApi = require(path.join(ROOT, 'api', 'creator.js'));
  Module._load = orig;
  const call = (uid, { method = 'GET', query = {}, body } = {}) => new Promise(resolve => {
    const res = { setHeader () {}, status (c) { this.c = c; return this; }, json (d) { resolve({ status: this.c, data: d }); return this; } };
    handleApi({ method, query, body, headers: uid ? { 'x-ftb-token': `token-${uid}` } : {} }, res);
  });
  const view = h => new Promise(resolve => {
    const res = { h: {}, setHeader (k, v) { this.h[k] = v; }, status (c) { this.c = c; return this; }, send (d) { resolve({ status: this.c, html: String(d) }); return this; } };
    creatorApi({ method: 'GET', query: { h }, headers: { 'x-forwarded-for': '1.2.3.4' } }, res);
  });

  await call('connieUid12345', { method: 'POST', body: { action: 'claim', handle: 'connie_eats', id: 'connieshare01', name: 'Connie' } });
  check((await view('connie_eats')).status === 404, 'a username is not a public page until they turn it on');
  check((await call('samUid1234567', { method: 'POST', body: { action: 'publicPage', on: true } })).status === 400, 'no username, no page');
  let r = await call('connieUid12345', { method: 'POST', body: { action: 'publicPage', on: true } });
  check(r.status === 200 && r.data.public === true, 'Connie turns her page on');

  const pg = await view('Connie_Eats');
  check(pg.status === 200, 'the page opens (any capitalization)');
  check(/<title>Connie &lt;b&gt;&#39;s food spots<\/title>/.test(pg.html), 'titled with her name, escaped');
  check(/Tacos Chiwas/.test(pg.html) && /<b>Get:<\/b> Birria quesatacos/.test(pg.html) && /Skip: Horchata/.test(pg.html), 'shows her spots and what to order');
  check(!/<script>x/.test(pg.html) && /&lt;script&gt;x/.test(pg.html), 'spot names are escaped');
  check(!/javascript:/.test(pg.html), 'unsafe photo links are dropped');
  check(/og:url" content="https:\/\/www\.feed-the-bear\.com\/@connie_eats"/.test(pg.html), 'a link preview for bios and texts');
  const join = (pg.html.match(/href="(\/app\.html\?[^"]+)"/) || [])[1] || '';
  check(/accept=1&amp;ref=connieUid12345&amp;src=connie_eats#profile=/.test(join), `the button joins with her free month and counts for her page (${join.slice(0, 80)})`);
  const data = JSON.parse(Buffer.from(join.split('#profile=')[1], 'base64').toString('utf8'));
  check(data.id === 'connieshare01' && data.picks.length === 2 && data.picks[0].g[0] === 'Birria quesatacos', 'and carries her spots, so the new member can add them');
  await view('connie_eats');
  r = await call('connieUid12345', { query: { mine: '1' } });
  check(r.data.public === true && r.data.views === 2, `she sees her visits (${r.data.views})`);

  // I Made This rides on her saved profile (meta/profile): home cooking
  // on the public page in its own section, escaped like everything else,
  // and never inside the join payload a new member's app receives.
  docs['users/connieUid12345/meta/profile'] = { makes: [
    { name: 'Sunday Lasagna', again: true, notes: 'Three cheeses <b>rule</b>', link: 'https://example.com/lasagna', photo: 'javascript:alert(1)' },
    { name: '<script>y</script>', again: false, link: 'http://insecure.example/x' },
  ] };
  const pg2 = await view('connie_eats');
  check(pg2.status === 200 && /<h2>I Made This<\/h2>/.test(pg2.html) && /Sunday Lasagna/.test(pg2.html) && /Would make again/.test(pg2.html), 'her public page shows her makes in their own section');
  check(/Made at home, not a restaurant/.test(pg2.html), 'the makes are labeled home cooking, apart from her restaurant spots');
  check(/Three cheeses &lt;b&gt;rule&lt;\/b&gt;/.test(pg2.html) && !/<script>y/.test(pg2.html) && /&lt;script&gt;y/.test(pg2.html), 'make names and notes are escaped');
  check(!/javascript:/.test(pg2.html) && !/insecure\.example/.test(pg2.html), 'unsafe make photos and non-https recipe links are dropped');
  check(/href="https:\/\/example\.com\/lasagna"/.test(pg2.html), 'a safe recipe link is shown');
  const join2 = (pg2.html.match(/href="(\/app\.html\?[^"]+)"/) || [])[1] || '';
  const data2 = JSON.parse(Buffer.from(join2.split('#profile=')[1], 'base64').toString('utf8'));
  check(!('makes' in data2) && !JSON.stringify(data2).includes('Sunday Lasagna'), 'makes never ride the join payload or the friend data');

  // The two shiny doors under the header (ftb-v218): each jumps to one
  // list, and each shows only when its section is on the page.
  check(/<nav class="cave-jump">/.test(pg2.html) && /<a href="#where-i-ate">Where I Ate<\/a>/.test(pg2.html) && /<a href="#what-i-cooked">What I Cooked<\/a>/.test(pg2.html), 'both shiny doors sit under her header with the right labels');
  check(/<section class="spots" id="where-i-ate">/.test(pg2.html) && /<section class="makes" id="what-i-cooked">/.test(pg2.html), 'and the two sections carry the ids the doors point at');
  check(/<a href="#where-i-ate">Where I Ate<\/a>/.test(pg.html) && !/href="#what-i-cooked"/.test(pg.html) && !/id="what-i-cooked"/.test(pg.html), 'with spots but no makes (her first page), only the Where I Ate door shows');

  // A cave with neither list shows no door row at all, and a cave with
  // only home cooking shows only its own door.
  docs['handles/empty_eats'] = { public: true, uid: 'emptyUid123456', id: 'emptyshare001' };
  docs['profiles/emptyshare001'] = { uid: 'emptyUid123456', u: 'Empty' };
  const pgE = await view('empty_eats');
  check(pgE.status === 200 && !/class="cave-jump"/.test(pgE.html), 'a cave with no spots and no makes shows no jump buttons');
  docs['handles/cook_only'] = { public: true, uid: 'cookUid1234567', id: 'cookshare00001' };
  docs['profiles/cookshare00001'] = { uid: 'cookUid1234567', u: 'Cook' };
  docs['users/cookUid1234567/meta/profile'] = { makes: [{ name: 'Buttered Toast', again: true }] };
  const pgC = await view('cook_only');
  check(/href="#what-i-cooked"/.test(pgC.html) && !/href="#where-i-ate"/.test(pgC.html), 'a cave with only home cooking shows only the What I Cooked door');

  // The Christmas cave comes alive (ftb-v219): the hero scene carries a
  // muted looping video of the bear over the still scene photo, which
  // stays underneath as the fallback and the poster. Only christmas
  // gets it — every other theme's page has no video at all — and the
  // reduced-motion rule hides it so the still shows instead.
  docs['handles/xmas_eats'] = { public: true, uid: 'xmasUid1234567', id: 'xmasshare00001' };
  docs['profiles/xmasshare00001'] = { uid: 'xmasUid1234567', u: 'Noel' };
  docs['users/xmasUid1234567/meta/profile'] = { cave: { theme: 'christmas', decor: [], furniture: [] } };
  const pgX = await view('xmas_eats');
  check(pgX.status === 200 && /data-cave-theme="christmas"/.test(pgX.html), 'a christmas cave renders under the christmas theme');
  check(/<video class="cave-scene-video" autoplay muted loop playsinline poster="\/assets\/caves\/scene-christmas-bear-3d\.jpg"/.test(pgX.html) && /<source src="\/assets\/caves\/scene-christmas-bear-live\.mp4" type="video\/mp4" \/>/.test(pgX.html), 'its hero carries the bear video with the still scene as its poster');
  check(/@media \(prefers-reduced-motion: reduce\) \{ \.cave-scene-video \{ display: none; \} \}/.test(pgX.html), 'reduced motion hides the video so the still shows');
  check(!/<video/.test(pg2.html) && !/scene-christmas-bear-live/.test(pg2.html), 'a cozy cave has no video at all');
  check(!/<video/.test(pgC.html) && !/scene-christmas-bear-live/.test(pgC.html), 'and neither does any other non-christmas cave');

  // Sam joins from her page: counted once.
  r = await call('samUid1234567', { method: 'POST', body: { action: 'pageJoined', handle: 'connie_eats' } });
  check(r.data.ok === true, 'a new member who came from her page is counted');
  r = await call('samUid1234567', { method: 'POST', body: { action: 'pageJoined', handle: 'connie_eats' } });
  check(r.data.ok === false, 'only once');
  check((await call('connieUid12345', { method: 'POST', body: { action: 'pageJoined', handle: 'connie_eats' } })).data.ok === false, 'her own visit does not count');
  check((await call('connieUid12345', { query: { mine: '1' } })).data.joins === 1, 'she sees 1 joined');

  // Renaming keeps the page and its numbers.
  await call('connieUid12345', { method: 'POST', body: { action: 'claim', handle: 'connie_b', id: 'connieshare01', name: 'Connie' } });
  check((await view('connie_eats')).status === 404 && (await view('connie_b')).status === 200, 'a new username moves the page');
  r = await call('connieUid12345', { query: { mine: '1' } });
  check(r.data.public && r.data.joins === 1 && r.data.views >= 3, 'with its visits and joins');

  await call('connieUid12345', { method: 'POST', body: { action: 'publicPage', on: false } });
  check((await view('connie_b')).status === 404, 'turning it off takes the page down');
  check((await view('../etc')).status === 404, 'odd names are just not found');

  // ── App: Friends shows your page, and ?src= is remembered for the join ──
  const browser = await launch();
  const p = await newPage(browser, { seed: [{ id: 'a1', name: 'Tacos Chiwas', cuisine: 'Mexican', status: 'visited', myRating: 5, tags: [], visits: [] }] });
  await p.route(/overpass|nominatim|place-info|open-meteo/, rt => rt.abort());
  let page = { public: false, views: 0, joins: 0 };
  const posts = [];
  await p.route('**/api/handle**', async rt => {
    const req = rt.request();
    if (req.method() === 'POST') {
      const b = JSON.parse(req.postData() || '{}');
      posts.push(b);
      if (b.action === 'publicPage') { page = { ...page, public: b.on }; return rt.fulfill({ json: { public: b.on, handle: 'connie_eats' } }); }
      return rt.fulfill({ json: { ok: true } });
    }
    if (/mine=1/.test(req.url())) return rt.fulfill({ json: { handle: 'connie_eats', ...page } });
    return rt.fulfill({ json: { followers: [], invites: [] } });
  });
  await p.goto(`${BASE}/app.html?src=Connie_Eats`);
  await p.waitForTimeout(1500);
  check(await p.evaluate(() => localStorage.getItem('ftb_page_src_v1')) === 'connie_eats' && await p.evaluate(() => !/src=/.test(location.search)), 'arriving from a page remembers it (and tidies the address)');
  await p.evaluate(() => { localStorage.setItem('ftb_user_v1', JSON.stringify({ name: 'Connie' })); window._ftbUid = 'connieUid12345'; window.fbPublishFriendProfile = async () => {}; });
  await p.evaluate(() => notePageJoined());
  await p.waitForTimeout(300);
  check(posts.some(b => b.action === 'pageJoined' && b.handle === 'connie_eats') && await p.evaluate(() => !localStorage.getItem('ftb_page_src_v1')), 'once signed in, the join is counted for that page');

  await p.evaluate(() => openFoodieFriends());
  await p.waitForTimeout(600);
  check(/Your public page/.test(await p.locator('#friends-handle .my-page').innerText()), 'Friends explains the public page');
  await p.click('#friends-handle .my-page-on');
  await p.waitForTimeout(600);
  const on = await p.locator('#friends-handle .my-page').innerText();
  check(/feed-the-bear\.com\/@connie_eats/.test(on) && /0 visits · 0 people joined/.test(on), `once on, it shows the link and numbers ("${on.replace(/\s+/g, ' ')}")`);
  check(await p.locator('#friends-handle .my-page-copy').isVisible() && await p.locator('#friends-handle .my-page-off').isVisible(), 'with Copy link and Turn off');
  check(p.errors.length === 0, `no page errors (${p.errors.slice(0, 2).join(' | ')})`);
  await browser.close();
  finish('creator');
})();
