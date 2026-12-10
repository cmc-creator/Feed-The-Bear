// ftb-v250 Open in Maps: one tap sends a whole list to Google
// Maps - one place becomes a search, several become a route with
// stops, built only from the names and addresses on the list.
const { BASE, check, launch, newPage, finish } = require('./lib');

const spot = (id, name, extra) => ({ id, name, cuisine: 'Diner', tags: [], dishes: [], visits: [], ...extra });

(async () => {
  const browser = await launch();
  const p = await newPage(browser, {
    seed: [
      spot('m1', 'Alpha Eats', { status: 'visited', myRating: 4, address: '1 A St, Phoenix, AZ', collectionId: 'col1' }),
      spot('m2', 'Beta Bites', { status: 'want-to-try', myRating: 0, address: '2 B St, Phoenix, AZ', collectionId: 'col1' }),
      spot('m3', 'Gamma Grill', { status: 'visited', myRating: 5, address: '3 C St, Phoenix, AZ', collectionId: 'col1' }),
      spot('m4', 'Unlisted Diner', { status: 'visited', myRating: 3, address: '4 D St, Phoenix, AZ', collectionId: null }),
    ],
    settings: { collections: [
      { id: 'col1', name: 'Road Trip', color: '#e07a3f' },
      { id: 'col2', name: 'Empty List', color: '#3f7ae0' },
    ] },
  });
  await p.goto(`${BASE}/app.html`);
  await p.waitForTimeout(1200);

  // URL building, straight from the helper.
  const urls = await p.evaluate(() => {
    const rs = state.restaurants;
    const byId = id => rs.find(r => r.id === id);
    return {
      none: mapsUrlForPlaces([]),
      one: mapsUrlForPlaces([byId('m1')]),
      many: mapsUrlForPlaces([byId('m1'), byId('m2'), byId('m3')]),
    };
  });
  check(urls.none === '', 'maps: no places, no URL');
  check(urls.one.startsWith('https://www.google.com/maps/search/?api=1&query=') && urls.one.includes(encodeURIComponent('Alpha Eats, 1 A St, Phoenix, AZ')), `maps: one place is a search (${urls.one})`);
  check(urls.many.startsWith('https://www.google.com/maps/dir/?api=1&'), `maps: several places are a route (${urls.many.slice(0, 60)})`);
  check(urls.many.includes('destination=' + encodeURIComponent('Gamma Grill, 3 C St, Phoenix, AZ')), 'maps: the last place is the destination');
  check(urls.many.includes('waypoints=' + encodeURIComponent('Alpha Eats, 1 A St, Phoenix, AZ') + '|' + encodeURIComponent('Beta Bites, 2 B St, Phoenix, AZ')), 'maps: the rest ride as stops, in list order');
  check(!urls.many.includes('Unlisted'), 'maps: places outside the list stay out');

  // The button on the list itself, with window.open captured.
  await p.evaluate(() => { window.__opened = []; window.open = u => { window.__opened.push(u); return null; }; });
  await p.evaluate(() => document.getElementById('collections-btn').click());
  await p.waitForSelector('[data-maps="col1"]', { timeout: 8000 });
  check(await p.$('[data-maps="col2"]') === null, 'maps: an empty list gets no Maps button');
  await p.click('[data-maps="col1"]');
  const opened = await p.evaluate(() => window.__opened);
  check(opened.length === 1 && opened[0].startsWith('https://www.google.com/maps/dir/?api=1&'), `maps: one tap opens the route (${opened[0]?.slice(0, 60)})`);
  check(opened[0].includes(encodeURIComponent('Gamma Grill, 3 C St, Phoenix, AZ')), 'maps: the opened route ends at the last list place');

  await browser.close();
  finish('openmaps');
})().catch(e => { console.error(e); process.exit(1); });
