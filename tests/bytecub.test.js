// Byte Cub, the floating food assistant: tap the cub to chat; he logs visits,
// saves places, picks dinner and opens lists. Plus where a spot is on its page.
const { BASE, check, launch, newPage, closeAllDialogs, finish } = require('./lib');

const say = async (p, text) => {
  await p.fill('#chat-input', text);
  await p.press('#chat-input', 'Enter');
  await p.waitForTimeout(700);
};

(async () => {
  const browser = await launch();
  const p = await newPage(browser, { seed: [
    { id: 't', name: 'Tacos Chiwas', cuisine: 'Mexican', status: 'want-to-try', tags: [], visits: [], dishes: [], address: '1923 E McDowell Rd, Phoenix', lat: 33.465, lng: -112.04 },
    { id: 'p', name: 'Pizzeria Bianco', cuisine: 'Pizza', status: 'visited', myRating: 4, tags: [], visits: [{ date: '2026-10-01', rating: 4 }], dishes: [] },
  ] });
  await p.route(/overpass|nominatim|open-meteo/, r => r.abort());
  await p.route('**/api/place-info?mode=search**', r => r.fulfill({ json: { places: [
    { placeId: 'g1', name: 'Bacanora', address: '1301 Grand Ave, Phoenix', lat: 33.46, lng: -112.09, kind: 'Mexican Restaurant', rating: 4.6, reviews: 800, priceLevel: 2 }] } }));
  await p.route('**/api/place-info?name=**', r => r.fulfill({ json: { found: false } }));
  await p.goto(`${BASE}/app.html`);
  await p.waitForTimeout(1800);
  await closeAllDialogs(p);

  // He's there, and tapping him opens his chat (free, no upsell).
  check(await p.locator('#cub-buddy .cub-btn').isVisible(), 'the floating Byte Cub is on screen');
  await p.click('#cub-buddy .cub-btn');
  check(await p.locator('#chat-panel').isVisible(), 'tapping him opens the chat');
  check(!(await p.locator('#upgrade-overlay:not(.hidden)').count()), 'no upgrade wall for free users');
  check(!(await p.locator('#cub-buddy').isVisible()), 'the floating cub steps aside while chatting');

  // "I went to …" logs a saved spot, with dish and stars.
  await say(p, 'I went to Tacos Chiwas and had the birria, 5 stars');
  let r = await p.evaluate(() => { const x = state.restaurants.find(r => r.id === 't'); return { s: x.status, my: x.myRating, dish: x.dishes?.[0]?.name, v: x.visits.length }; });
  check(r.s === 'visited' && r.my === 5 && r.dish === 'birria' && r.v === 1, `logs the visit with dish and stars (${JSON.stringify(r)})`);
  check(/Done!.*Tacos Chiwas.*Been There/s.test(await p.locator('#chat-messages').innerText()), 'and says where it went');

  // A place you haven't saved: he finds the real one and asks.
  await say(p, 'just had lunch at Bacanora, it was amazing');
  check(/Is it Bacanora, 1301 Grand Ave/.test(await p.locator('#chat-messages').innerText()), 'finds the real restaurant and checks');
  await p.locator('.chat-actions button', { hasText: 'Yes' }).last().click();
  await p.waitForTimeout(300);
  r = await p.evaluate(() => { const x = state.restaurants.find(r => r.name === 'Bacanora'); return x && { s: x.status, my: x.myRating, addr: x.address, g: x.googleRating }; });
  check(r && r.s === 'visited' && r.my === 5 && r.addr === '1301 Grand Ave, Phoenix' && r.g === 4.6, `adds it to Been There with the real details (${JSON.stringify(r)})`);

  // Save to Want to Try.
  await p.route('**/api/place-info?mode=search**', route => route.fulfill({ json: { places: [{ placeId: 'g2', name: 'Kai Restaurant', address: '5594 W Wild Horse Pass Blvd, Chandler', lat: 33.27, lng: -111.97, kind: 'Fine Dining Restaurant', rating: 4.8 }] } }));
  await say(p, 'add Kai to my want to try');
  await p.locator('.chat-actions button', { hasText: 'Yes' }).last().click();
  await p.waitForTimeout(300);
  check(await p.evaluate(() => state.restaurants.find(r => r.name === 'Kai Restaurant')?.status) === 'want-to-try', 'saves a place to Want to Try');

  // Pick for me, and lists.
  await say(p, 'what should I eat tonight?');
  check(/My picks for/.test(await p.locator('#chat-messages').innerText()), 'picks somewhere to eat');
  await say(p, 'show my want to try');
  await p.waitForTimeout(400);
  check(await p.evaluate(() => state.currentView) === 'want-to-try' && await p.locator('#chat-panel').isHidden(), 'opens your Want to Try list');

  // Spot page shows where it is.
  await p.evaluate(() => openDetailModal('t'));
  await p.waitForTimeout(400);
  check(await p.locator('#detail-location .dl-map').count() === 1, 'a spot page has a map');
  check(/1923 E McDowell Rd/.test(await p.locator('#detail-location').innerText()), 'and the address');
  check(await p.locator('#detail-location .dl-maps').isVisible() && await p.locator('#detail-directions-btn').isVisible(), 'and Google Maps + Directions');
  check(!(await p.locator('#cub-buddy').isVisible()), 'the floating cub does not hang over the page');
  await closeAllDialogs(p);

  // Header Friends (on phones it takes the Invite button's spot; Invite is first inside).
  check(await p.locator('#header-friends-btn').isVisible(), 'a moss Friends button in the header');

  // "places to get subs near me" searches real places, not just saved ones.
  const asked = [];
  await p.route('**/api/place-info?mode=search**', r => { asked.push(new URL(r.request().url()).searchParams.get('q')); return r.fulfill({ json: { places: [
    { placeId: 's2', name: 'Far Subs', address: '9 Far Rd, Mesa', lat: 33.42, lng: -111.80, kind: 'Sandwich Shop', rating: 4.2, reviews: 90 },
    { placeId: 's1', name: 'Cheba Hut', address: '7 Near St, Scottsdale', lat: 33.495, lng: -111.927, kind: 'Sandwich Shop', rating: 4.5, reviews: 300 }] } }); });
  await p.evaluate(() => openChat());
  await say(p, 'show me places to get subs near me');
  await p.waitForTimeout(800);
  const subs = await p.locator('#chat-messages').innerText();
  check(asked.includes('subs'), `searches for "subs" (${asked})`);
  check(/spots for subs near you/.test(subs) && subs.indexOf('Cheba Hut') < subs.indexOf('Far Subs'), 'lists real places, closest first');
  check(!/save a few|don't have any|no saved/i.test(subs.split('subs near me').pop()), 'never says you need saved places');
  await p.locator('#chat-messages button', { hasText: 'Cheba Hut' }).click();
  await p.waitForTimeout(300);
  check(await p.evaluate(() => state.restaurants.some(r => r.name === 'Cheba Hut' && r.status === 'want-to-try')), 'tapping one saves it to Want to Try');
  check(await p.evaluate(() => parseCubCommand('where should we eat tonight')?.kind) === 'pick', '"where should we eat" still picks from your list');

  // Grizzly AI: any other way of asking turns into a real nearby search, never "where are you?".
  check(await p.evaluate(() => /Never ask for their location/.test(AI.chat.toString())), 'the AI is told never to ask where you are');
  await p.evaluate(() => { window.AI.hasAccess = () => true; window.AI.chat = async () => '[[FIND: Hoagies]]'; });
  await say(p, 'craving a big hoagie, ideas?');
  await p.waitForTimeout(800);
  check(asked.includes('hoagies'), `the AI's search runs for real (${asked})`);
  check(!/\[\[FIND/.test(await p.locator('#chat-messages').innerText()), 'the search tag is never shown');

  // He knows what part of town you're in.
  await p.route('**/nominatim.openstreetmap.org/reverse**', r => r.fulfill({ json: { address: { neighbourhood: 'Arcadia', city: 'Phoenix', state: 'Arizona' } } }));
  await p.evaluate(() => { window.__area = null; window.AI.chat = async (t, h, rs, area) => { window.__area = area; return 'Arcadia has great options!'; }; });
  await say(p, 'what is good around my neighborhood for date night');
  await p.waitForTimeout(500);
  check(await p.evaluate(() => window.__area) === 'Arcadia, Phoenix, Arizona', `the AI is told your area (${await p.evaluate(() => window.__area)})`);
  await closeAllDialogs(p);

  // "I went to X in <city>": the city is where it is, not part of its
  // name. The bare name is looked up the way the Add form looks it up,
  // and the place is found even when the city-laden query finds nothing.
  const p2 = await newPage(browser, { seed: [] });
  await p2.route(/overpass|nominatim|open-meteo/, r => r.abort());
  const cubQueries = [];
  await p2.route('**/api/place-info?mode=search**', r => {
    const q = new URL(r.request().url()).searchParams.get('q');
    cubQueries.push(q);
    return r.fulfill({ json: { places: /Daily Grind/.test(q) && !/Halifax/.test(q)
      ? [{ placeId: 'h1', name: 'The Daily Grind', address: '123 Spring Garden Rd, Halifax', lat: 44.64, lng: -63.57, kind: 'Cafe', rating: 4.7, reviews: 210, priceLevel: 1 }]
      : [] } });
  });
  await p2.route('**/api/place-info?name=**', r => r.fulfill({ json: { found: false } }));
  await p2.goto(`${BASE}/app.html`);
  await p2.waitForTimeout(1800);
  await closeAllDialogs(p2);
  await p2.click('#cub-buddy .cub-btn');
  await say(p2, 'I went to The Daily Grind in Halifax, had the latte, 4 stars');
  const askedCity = await p2.waitForFunction(() => /Is it The Daily Grind, 123 Spring Garden Rd, Halifax/.test(document.getElementById('chat-messages').innerText), null, { timeout: 20000 }).then(() => true).catch(() => false);
  check(askedCity, 'Byte Cub finds the place by its bare name, city stripped');
  check(cubQueries.some(q => /Daily Grind/.test(q) && !/Halifax/.test(q)), `the lookup ran with the bare name (${cubQueries.join(' | ')})`);
  await p2.locator('.chat-actions button', { hasText: 'Yes' }).last().click();
  await p2.waitForTimeout(400);
  const loggedCity = await p2.evaluate(() => state.restaurants.map(r => ({ n: r.name, s: r.status })));
  check(loggedCity.some(r => r.n === 'The Daily Grind' && r.s === 'visited') && !loggedCity.some(r => /in Halifax/.test(r.n)), `logged under the clean name (${JSON.stringify(loggedCity)})`);
  check(!p2.errors.length, `no page errors on the city page ${p2.errors.join(' | ')}`);

  check(!p.errors.length, `no page errors ${p.errors.join(' | ')}`);
  await browser.close();
  finish('bytecub');
})();
