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
  const collections = {
    'users/fallbackUid123/restaurants': [
      { name: 'Cloud Tacos', cuisine: 'Mexican', address: 'Mesa', status: 'want-to-try', photo: 'data:image/jpeg;base64,AAAA', dateAdded: '2026-12-01' },
      { name: 'Been There BBQ', cuisine: 'BBQ', address: 'Phoenix', status: 'visited', dateAdded: '2026-11-01' },
    ],
  };
  const fake = {
    apps: [1],
    auth: () => ({ verifyIdToken: async t => { if (!t.startsWith('token-')) throw new Error('bad'); return { uid: t.slice(6) }; } }),
    firestore: () => ({
      doc: ref,
      collection: p => ({ get: async () => ({ docs: (collections[p] || []).map(d => ({ data: () => d })) }) }),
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
  check(/<title>Connie &lt;b&gt;&#39;s cave<\/title>/.test(pg.html), 'titled with her name, escaped');
  check(/<h1>Connie &lt;b&gt;'s cave<\/h1>/.test(pg.html), 'the heading calls it her cave');
  check(/og:title" content="Connie &lt;b&gt;&#39;s cave"/.test(pg.html), 'the link preview title calls it her cave too');
  check(/var title = "Connie <b>'s cave"/.test(pg.html), 'and the share sheet title agrees');
  check(!/'s food spots/.test(pg.html), 'no food spots wording left on the cave page');
  check(/Tacos Chiwas/.test(pg.html) && /<b>Get:<\/b> Birria quesatacos/.test(pg.html) && /Skip: Horchata/.test(pg.html), 'shows her spots and what to order');
  check(!/<script>x/.test(pg.html) && /&lt;script&gt;x/.test(pg.html), 'spot names are escaped');
  check(!/javascript:/.test(pg.html), 'unsafe photo links are dropped');
  check(/og:url" content="https:\/\/www\.feed-the-bear\.com\/@connie_eats"/.test(pg.html), 'a link preview for bios and texts');
  // The share image is the cave itself: the preview shows the cave's
  // own theme scene, not the generic app card, so a shared cave link
  // looks like the cave it opens. Her cave here is the default cozy.
  check(/og:image" content="https:\/\/www\.feed-the-bear\.com\/assets\/caves\/scene-cozy-3d\.jpg"/.test(pg.html) && /twitter:image" content="https:\/\/www\.feed-the-bear\.com\/assets\/caves\/scene-cozy-3d\.jpg"/.test(pg.html), 'the link preview shows the cave scene, not the generic app card');
  check(/og:image:width" content="1920"/.test(pg.html) && /og:image:height" content="1280"/.test(pg.html), 'and the preview size tags tell the truth about the scene photo');
  // A share button on the cave itself: the owner shares her page from
  // the page instead of hunting for the link, and a visitor can pass it
  // on - the share sheet where the device offers one, a copied link
  // with a confirmation everywhere else.
  check(/<button type="button" class="cave-share-btn" id="cave-share-btn">Share this cave<\/button>/.test(pg.html), 'the cave page carries a share button');
  check(/navigator\.share/.test(pg.html) && /clipboard\.writeText/.test(pg.html), 'it uses the share sheet where offered and copies the link elsewhere');
  check(/Share my cave/.test(pg.html) && /https:\/\/www\.feed-the-bear\.com\/@connie_eats/.test(pg.html), 'and the owner wording plus the canonical cave link ride along');
  const join = (pg.html.match(/href="(\/app\.html\?accept=1[^"]+)"/) || [])[1] || '';
  check(/accept=1&amp;ref=connieUid12345&amp;src=connie_eats#profile=/.test(join), `the button joins with her free month and counts for her page (${join.slice(0, 80)})`);
  const data = JSON.parse(Buffer.from(join.split('#profile=')[1], 'base64').toString('utf8'));
  check(data.id === 'connieshare01' && data.picks.length === 2 && data.picks[0].g[0] === 'Birria quesatacos', 'and carries her spots, so the new member can add them');
  // The follow also sits at the top now, right under the header and
  // before her first spot: the bottom of a long cave is too late to
  // ask. Same join link as the bottom bar, her first name on it, and
  // a gold glow that breathes - resting still for reduced motion.
  const followTop = pg.html.match(/<a class="follow-top-btn" href="([^"]+)">Follow ([^<]+)<\/a>/);
  check(!!followTop && followTop[1] === join, 'the top follow button carries the same join link as the bottom bar');
  check(!!followTop && followTop[2] === 'Connie', 'and it says Follow with her first name only');
  check(pg.html.indexOf('class="follow-top"') > pg.html.indexOf('</header>') && pg.html.indexOf('class="follow-top"') < pg.html.indexOf('Tacos Chiwas'), 'sitting under the header, above her first spot');
  check(/@keyframes follow-glow/.test(pg.html) && /prefers-reduced-motion: reduce\) \{ \.follow-top-btn \{ animation: none; \} \}/.test(pg.html), 'with a glow that breathes, and rests still for reduced motion');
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
  // Want to Try rides the live profile payload (friends.js
  // buildProfileWants): places she has NOT been to, in their own cave
  // section, labeled wants - never mixed into her picks.
  docs['profiles/connieshare01'].profile.wants = [
    { n: 'Chula Seafood', c: 'Seafood', a: 'Phoenix', p: 'https://example.com/chula.jpg' },
    { n: '<script>z</script>', c: 'Thai', a: 'Tempe', p: 'javascript:alert(1)' },
    { n: 'Long Wait Taqueria', c: 'Mexican' },
  ];
  const pg2 = await view('connie_eats');
  check(pg2.status === 200 && /<h2>I Made This<\/h2>/.test(pg2.html) && /Sunday Lasagna/.test(pg2.html) && /Would make again/.test(pg2.html), 'her public page shows her makes in their own section');
  check(/Made at home, not a restaurant/.test(pg2.html), 'the makes are labeled home cooking, apart from her restaurant spots');
  check(/Three cheeses &lt;b&gt;rule&lt;\/b&gt;/.test(pg2.html) && !/<script>y/.test(pg2.html) && /&lt;script&gt;y/.test(pg2.html), 'make names and notes are escaped');
  check(!/javascript:/.test(pg2.html) && !/insecure\.example/.test(pg2.html), 'unsafe make photos and non-https recipe links are dropped');
  check(/href="https:\/\/example\.com\/lasagna"/.test(pg2.html), 'a safe recipe link is shown');
  const join2 = (pg2.html.match(/href="(\/app\.html\?accept=1[^"]+)"/) || [])[1] || '';
  const data2 = JSON.parse(Buffer.from(join2.split('#profile=')[1], 'base64').toString('utf8'));
  check(!('makes' in data2) && !JSON.stringify(data2).includes('Sunday Lasagna'), 'makes never ride the join payload or the friend data');

  // The shiny doors under the header (ftb-v218, third door ftb-v223):
  // each jumps to one list, and each shows only when its section is on
  // the page. Order is Where I Ate, Want to Try, What I Cooked.
  check(/<nav class="cave-jump three">/.test(pg2.html) && /<a href="#where-i-ate">Where I Ate<\/a>/.test(pg2.html) && /<a href="#want-to-try">Want to Try<\/a>/.test(pg2.html) && /<a href="#what-i-cooked">What I Cooked<\/a>/.test(pg2.html), 'all three shiny doors sit under her header with the right labels');
  check(pg2.html.indexOf('href="#where-i-ate"') < pg2.html.indexOf('href="#want-to-try"') && pg2.html.indexOf('href="#want-to-try"') < pg2.html.indexOf('href="#what-i-cooked"'), 'in the order she eats, wants, and cooks');
  check(/<section class="spots" id="where-i-ate">/.test(pg2.html) && /<section class="wants" id="want-to-try">/.test(pg2.html) && /<section class="makes" id="what-i-cooked">/.test(pg2.html), 'and the three sections carry the ids the doors point at');
  check(/<a href="#where-i-ate">Where I Ate<\/a>/.test(pg.html) && !/href="#what-i-cooked"/.test(pg.html) && !/id="what-i-cooked"/.test(pg.html) && !/href="#want-to-try"/.test(pg.html) && !/id="want-to-try"/.test(pg.html), 'with spots but no makes and no wants (her first page), only the Where I Ate door shows');

  // Her Want to Try list on the page: her own wants, escaped, labeled
  // as wants (never as recommendations), each with an add link that
  // carries just that place into the app as a want.
  check(/<h2>Want to Try<\/h2>/.test(pg2.html) && /Chula Seafood/.test(pg2.html) && /Seafood · Phoenix/.test(pg2.html) && /Long Wait Taqueria/.test(pg2.html), 'her public page shows her Want to Try list in its own section');
  check(/they have not been to these yet/.test(pg2.html), 'the section says plainly that she has not been to these places');
  check(/src="https:\/\/example\.com\/chula\.jpg"/.test(pg2.html), 'a safe want photo is shown');
  check(!/<script>z/.test(pg2.html) && /&lt;script&gt;z/.test(pg2.html), 'a hostile want name is escaped, never raw');
  const wantSection = pg2.html.slice(pg2.html.indexOf('id="want-to-try"'), pg2.html.indexOf('id="what-i-cooked"'));
  check(!/recommend/i.test(wantSection) && !/must try/i.test(wantSection) && !/top spot/i.test(wantSection), 'nothing in the Want to Try section calls a want a recommendation');
  const wantLinks = [...pg2.html.matchAll(/<a class="want-add" href="([^"]+)">Add to my Want to Try<\/a>/g)].map(m => m[1].replace(/&amp;/g, '&'));
  check(wantLinks.length === 3, `every want card carries its add button (${wantLinks.length})`);
  const wantData = JSON.parse(Buffer.from(wantLinks[0].split('#profile=')[1], 'base64').toString('utf8'));
  check(wantData.id === 'connieshare01' && wantData.picks.length === 0 && wantData.wants.length === 1 && wantData.wants[0].n === 'Chula Seafood' && wantData.wants[0].p === 'https://example.com/chula.jpg', 'the add button carries just that place into the app, as a want and not a pick');
  check(/src=connie_eats/.test(wantLinks[0]) && /ref=connieUid12345/.test(wantLinks[0]), 'and the add link counts the visit for her page and her referral');
  const join3 = (pg2.html.match(/href="(\/app\.html\?accept=1[^"]+)"/) || [])[1] || '';
  const joinData = JSON.parse(Buffer.from(join3.split('#profile=')[1], 'base64').toString('utf8'));
  check(!('wants' in joinData), 'the follow payload itself stays picks-only - wants arrive through the live profile and the per-card links');

  // Place shares (ftb-v264): /@handle?spot=<place name> previews THAT
  // place. Connie shared a Want to Try place to Facebook and got her
  // cave card, because the app's share carried no place link at all -
  // Facebook scraped the only link in the text, her cave. The spot
  // URL's preview is the place: its name in the title, want framing
  // for a want, and its own photo when it has a safe one.
  const viewQ = (h, extra) => new Promise(resolve => {
    const res = { h: {}, setHeader (k, v) { this.h[k] = v; }, status (c) { this.c = c; return this; }, send (d) { resolve({ status: this.c, html: String(d) }); return this; } };
    creatorApi({ method: 'GET', query: { h, ...extra }, headers: { 'x-forwarded-for': '1.2.3.4' } }, res);
  });
  const pgSpotW = await viewQ('connie_eats', { spot: 'Chula Seafood' });
  check(pgSpotW.status === 200 && /og:title" content="Chula Seafood - on Connie &lt;b&gt;&#39;s want to try list"/.test(pgSpotW.html), 'a shared want previews with the place name and want framing');
  check(/og:description" content="[^"]*has not been to Chula Seafood yet/.test(pgSpotW.html) && !/og:title" content="[^"]*[Rr]ecommend/.test(pgSpotW.html), 'and its description says she has not been yet - never a recommendation');
  check(/og:image" content="https:\/\/example\.com\/chula\.jpg"/.test(pgSpotW.html), 'and the preview photo is the place photo, not the cave scene');
  check(/og:url" content="https:\/\/www\.feed-the-bear\.com\/@connie_eats\?spot=Chula%20Seafood"/.test(pgSpotW.html), 'and the preview URL is the place link itself');
  const pgSpotW2 = await viewQ('connie_eats', { spot: 'long wait taqueria' });
  check(/og:title" content="Long Wait Taqueria - on Connie/.test(pgSpotW2.html) && /og:image" content="https:\/\/www\.feed-the-bear\.com\/assets\/caves\//.test(pgSpotW2.html), 'a want with no photo falls back to the cave scene, matched case-insensitively');
  const pgSpotP = await viewQ('connie_eats', { spot: 'Tacos Chiwas' });
  check(/og:title" content="Tacos Chiwas - one of Connie/.test(pgSpotP.html) && /og:image" content="https:\/\/www\.feed-the-bear\.com\/assets\/caves\//.test(pgSpotP.html), 'a shared spot previews as her spot, its unsafe photo dropped to the cave scene');
  const pgSpotX = await viewQ('connie_eats', { spot: 'No Such Place' });
  check(/og:title" content="Connie &lt;b&gt;&#39;s cave"/.test(pgSpotX.html), 'an unknown spot name keeps the plain cave card');
  // ftb-v265: the name key ignores punctuation and spacing drift
  // between her phone and the published cave (her live list carries
  // a curly apostrophe in "Cooper’s Hawk" while her phone sends a
  // straight one, and that share fell back to the cave card).
  const pgSpotPunct = await viewQ('connie_eats', { spot: 'tacos-chiwas!' });
  check(/og:title" content="Tacos Chiwas - one of Connie/.test(pgSpotPunct.html), 'a shared name with different punctuation still finds her spot');
  const pgSpotSpaces = await viewQ('connie_eats', { spot: 'Chula  Seafood' });
  check(/og:title" content="Chula Seafood - on Connie/.test(pgSpotSpaces.html), 'and doubled spaces in the shared name still match the want, framed as a want');

  // A cave with neither list shows no door row at all, and a cave with
  // only home cooking shows only its own door.
  docs['handles/empty_eats'] = { public: true, uid: 'emptyUid123456', id: 'emptyshare001' };
  docs['profiles/emptyshare001'] = { uid: 'emptyUid123456', u: 'Empty' };
  const pgE = await view('empty_eats');
  check(pgE.status === 200 && !/class="cave-jump"/.test(pgE.html), 'a cave with no spots and no makes shows no jump buttons');
  check(/id="cave-share-btn"/.test(pgE.html), 'but even a cave with no doors still has its share button');
  check(!/id="want-to-try"/.test(pgE.html) && !/class="want-add" href/.test(pgE.html), 'and a cave with no wants shows no Want to Try section or add buttons');
  docs['handles/cook_only'] = { public: true, uid: 'cookUid1234567', id: 'cookshare00001' };
  docs['profiles/cookshare00001'] = { uid: 'cookUid1234567', u: 'Cook' };
  docs['users/cookUid1234567/meta/profile'] = { makes: [{ name: 'Buttered Toast', again: true }] };
  const pgC = await view('cook_only');
  check(/href="#what-i-cooked"/.test(pgC.html) && !/href="#where-i-ate"/.test(pgC.html), 'a cave with only home cooking shows only the What I Cooked door');

  // A cave with only a Want to Try list shows only its own door.
  docs['handles/wants_only'] = { public: true, uid: 'wantsUid123456', id: 'wantsshare0001' };
  docs['profiles/wantsshare0001'] = { uid: 'wantsUid123456', u: 'Wanda', profile: { wants: [{ n: 'Sushi Roku', c: 'Japanese', a: 'Scottsdale' }] } };
  const pgW = await view('wants_only');
  check(pgW.status === 200 && /<nav class="cave-jump">/.test(pgW.html) && /href="#want-to-try"/.test(pgW.html) && !/href="#where-i-ate"/.test(pgW.html) && !/href="#what-i-cooked"/.test(pgW.html), 'a cave with only wants shows only the Want to Try door');
  check(/<section class="wants" id="want-to-try">/.test(pgW.html) && /Sushi Roku/.test(pgW.html) && /class="want-add"/.test(pgW.html), 'with the wants section and its add button');

  // Until her phone republishes on the new build, the payload has no
  // wants field at all: the page then reads her synced restaurant list
  // (the same list the payload is built from) and shows its wants.
  docs['handles/fallback_eats'] = { public: true, uid: 'fallbackUid123', id: 'fallbackshare1' };
  docs['profiles/fallbackshare1'] = { uid: 'fallbackUid123', u: 'Fallon', profile: { picks: [] } };
  const pgF = await view('fallback_eats');
  check(pgF.status === 200 && /id="want-to-try"/.test(pgF.html) && /Cloud Tacos/.test(pgF.html) && /Mexican · Mesa/.test(pgF.html), 'a cave whose payload predates wants still shows them, from her synced list');
  check(!/Been There BBQ/.test(pgF.html), 'and only the want-to-try places - a visited place never leaks into the wants');
  check(!/base64,AAAA/.test(pgF.html), 'a data photo from the synced list is not published on the page');

  // v233: the cave's own name heads the page when the owner set one,
  // and every section carries an owner-only add action - rendered
  // hidden, revealed by the page's owner script for the owner alone.
  check((pg2.html.match(/owner-add-row" style="display:none"/g) || []).length === 3, 'all three sections carry a hidden owner add row');
  check(pg2.html.includes('/app.html?action=add&amp;list=been') && pg2.html.includes('/app.html?action=add&amp;list=want'), 'the place sections route to the app Add flow with their list picked');
  check(pg2.html.includes('/app.html?action=make') && /Add a dish/.test(pg2.html), 'the cooking section routes to the app makes form');
  check((pg.html.match(/class="owner-add-row"/g) || []).length === 1, 'a spots-only cave carries just its own add row');
  docs['profiles/connieshare01'].profile.cave = { t: 'forest', d: [], n: "Connie's Treehouse" };
  const pg3 = await view('connie_eats');
  check(/<h1>Connie&#39;s Treehouse<\/h1>/.test(pg3.html) && /<title>Connie&#39;s Treehouse<\/title>/.test(pg3.html) && /var title = "Connie's Treehouse"/.test(pg3.html), 'a set cave name heads the page, the title and the share sheet');
  check(/og:image" content="https:\/\/www\.feed-the-bear\.com\/assets\/caves\/scene-forest-3d\.jpg"/.test(pg3.html), 'and the share preview follows the cave theme (forest scene for a forest cave)');
  delete docs['profiles/connieshare01'].profile.cave;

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
  check(/og:image" content="https:\/\/www\.feed-the-bear\.com\/assets\/caves\/scene-christmas-bear-3d\.jpg"/.test(pgX.html) && /twitter:image" content="https:\/\/www\.feed-the-bear\.com\/assets\/caves\/scene-christmas-bear-3d\.jpg"/.test(pgX.html), 'and its share preview is the christmas bear scene');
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

  // v233 in the browser: the owner sees her add actions on her own
  // cave page; a visitor and an anonymous reader never do. (The page
  // is a serverless route, so it is rendered in-process and written
  // into the app origin, the cave-owner.test.js pattern.)
  const viewCaveAs = async (uid) => {
    const ctx = await browser.newContext();
    const cp = await ctx.newPage();
    if (uid) await cp.addInitScript(v => localStorage.setItem('ftb_data_owner_v1', v), uid);
    await cp.goto(`${BASE}/app.html`);
    await cp.evaluate(html => { document.open(); document.write(html); document.close(); }, pg2.html);
    await cp.waitForTimeout(300);
    const rows = await cp.evaluate(() => [...document.querySelectorAll('.owner-add-row')].map(r => ({ visible: r.style.display !== 'none', href: r.querySelector('a')?.getAttribute('href') || '', text: r.textContent.trim() })));
    await ctx.close();
    return rows;
  };
  let rows = await viewCaveAs('connieUid12345');
  check(rows.length === 3 && rows.every(r => r.visible), 'the owner sees all three add actions on her own cave');
  check(rows.some(r => r.href === '/app.html?action=add&list=been' && r.text === 'Add a place') && rows.some(r => r.href === '/app.html?action=add&list=want') && rows.some(r => r.href === '/app.html?action=make' && r.text === 'Add a dish'), 'with the right labels and routes');
  rows = await viewCaveAs('samUid1234567');
  check(rows.length === 3 && rows.every(r => !r.visible), 'a signed-in visitor never sees the add actions');
  rows = await viewCaveAs(null);
  check(rows.length === 3 && rows.every(r => !r.visible), 'an anonymous reader never sees them either');
  await browser.close();
  finish('creator');
})();
