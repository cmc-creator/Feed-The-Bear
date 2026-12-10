// ftb-v250 City Caves: your cave split by city - each city gets
// its own shelf and a cave score counted with the cave's own
// points (10 a spot, 5 a dish, 5 a visit). Shelves lead with
// been-and-loved, then been, then wants labeled as wants. A
// place with no city in its address is never guessed into one.
const { BASE, check, launch, newPage, finish } = require('./lib');

const spot = (id, name, extra) => ({ id, name, cuisine: 'Diner', tags: [], dishes: [], visits: [], ...extra });

(async () => {
  const browser = await launch();
  const p = await newPage(browser, {
    seed: [
      spot('cc1', 'Pho Real', { status: 'visited', myRating: 5, address: '12 Main St, Phoenix, AZ', dateVisited: '2026-11-09',
        visits: [{ date: '2026-11-02' }, { date: '2026-11-09' }],
        dishes: [{ id: 'x1', name: 'Pho Ga', verdict: 'again', rating: 5, date: '2026-11-09' }] }),
      spot('cc2', 'Meh Diner', { status: 'visited', myRating: 2, address: '3 Oak Ave, Phoenix, AZ', dateVisited: '2026-10-01', visits: [{ date: '2026-10-01' }] }),
      spot('cc3', 'Someday Sushi', { status: 'want-to-try', myRating: 0, address: '8 Pine St, Phoenix, AZ' }),
      spot('cc4', 'Taco Truck', { status: 'visited', myRating: 4, address: '1 Beach Blvd, San Diego, CA', dateVisited: '2026-09-01', visits: [{ date: '2026-09-01' }] }),
      spot('cc5', 'No Address Eats', { status: 'visited', myRating: 5, address: '', dateVisited: '2026-11-01', visits: [{ date: '2026-11-01' }] }),
    ],
  });
  await p.goto(`${BASE}/app.html`);
  await p.waitForTimeout(1200);

  check(await p.evaluate(() => cityOfPlace({ address: '12 Main St, Phoenix, AZ' })) === 'Phoenix', 'city: read out of a street, city, state address');
  check(await p.evaluate(() => cityOfPlace({ address: 'Phoenix, AZ' })) === 'Phoenix', 'city: read out of a city, state address');
  check(await p.evaluate(() => cityOfPlace({ address: '' })) === '', 'city: no address, no city claimed');

  const groups = await p.evaluate(() => cityCavesData().map(g => ({
    city: g.city, score: g.score,
    loved: g.loved.map(r => r.name), been: g.been.map(r => r.name), wants: g.wants.map(r => r.name),
  })));
  check(groups.length === 2, `caves: two cities, no invented ones (${groups.map(g => g.city).join(', ')})`);
  check(groups[0].city === 'Phoenix' && groups[0].score === 50, `caves: Phoenix leads with its cave score (3 spots, 1 dish, 3 visits = 50) (${JSON.stringify(groups[0])})`);
  check(groups[0].loved.join() === 'Pho Real' && groups[0].been.join() === 'Meh Diner' && groups[0].wants.join() === 'Someday Sushi', 'caves: the Phoenix shelf splits loved, been and wants');
  check(groups[1].city === 'San Diego' && groups[1].score === 15, `caves: San Diego scores its own shelf (1 spot, 1 visit = 15) (${JSON.stringify(groups[1])})`);
  check(!JSON.stringify(groups).includes('No Address Eats'), 'caves: the address-less place is on no shelf');

  // The view itself.
  await p.evaluate(() => openCityCaves());
  await p.waitForSelector('#city-caves-overlay:not(.hidden)', { timeout: 8000 });
  const text = await p.$eval('#city-caves-body', el => el.textContent);
  check(/Phoenix/.test(text) && /50 cave pts/.test(text), 'view: the Phoenix shelf shows with its score');
  check(/Been there, loved it/.test(text), 'view: the loved shelf is labeled as loved');
  check(/Want to Try - wants, not recommendations/.test(text), 'view: wants are labeled wants, never recommendations');
  check(!/No Address Eats/.test(text), 'view: the address-less place stays out');

  // A shelf tap opens the place.
  await p.click('[data-cc-open="cc1"]');
  await p.waitForFunction(() => state.detailId === 'cc1', { timeout: 8000 });
  check(true, 'view: tapping a shelf place opens it');

  await browser.close();
  finish('citycaves');
})().catch(e => { console.error(e); process.exit(1); });
