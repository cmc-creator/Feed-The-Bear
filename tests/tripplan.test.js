// ftb-v250 Trip Plan: pick a city in Travel Mode and your saved
// places there line up into an ordered day plan you can reorder;
// the order sticks per city. Wants stay labeled as wants, and
// places outside the city stay out.
const { BASE, check, launch, newPage, finish } = require('./lib');

const spot = (id, name, cuisine, extra) => ({ id, name, cuisine, tags: [], dishes: [], ...extra });
const PHX = { city: 'Phoenix, USA', lat: 33.4484, lng: -112.0740 };

(async () => {
  const browser = await launch();
  const p = await newPage(browser, {
    seed: [
      spot('tp1', 'Desert Taco', 'Mexican', { status: 'visited', myRating: 5, address: '12 Main St, Phoenix, AZ', lat: 33.4484, lng: -112.0740, visits: [{ date: '2026-11-02' }] }),
      spot('tp2', 'Old Town Pizza', 'Pizza', { status: 'visited', myRating: 3, address: '9 Mill Ave, Phoenix, AZ', lat: 33.4500, lng: -112.0700, visits: [{ date: '2026-11-03' }] }),
      spot('tp3', 'Someday Ramen', 'Japanese', { status: 'want-to-try', myRating: 0, address: '44 Camelback Rd, Phoenix, AZ', lat: 33.5100, lng: -112.0600, visits: [] }),
      spot('tp4', 'Far Away BBQ', 'BBQ', { status: 'visited', myRating: 5, address: '1 Ocean Ave, San Diego, CA', lat: 32.7157, lng: -117.1611, visits: [{ date: '2026-11-04' }] }),
    ],
  });
  await p.goto(`${BASE}/app.html`);
  await p.waitForTimeout(1200);
  await p.evaluate(t => { localStorage.setItem('ftb_travel_v1', JSON.stringify(t)); openTravelMode(); }, PHX);
  await p.waitForSelector('#trip-plan .tp-stop', { timeout: 8000 });

  const names = () => p.$$eval('#trip-plan .tp-stop .tp-main strong', els => els.map(e => e.textContent));
  const first = await names();
  check(first.length === 3, `plan: only the city's places line up (${first.join(', ')})`);
  check(first[0] === 'Desert Taco', `plan: the 5-star place leads (${first[0]})`);
  check(!first.includes('Far Away BBQ'), 'plan: the San Diego place stays out');

  const wantRow = await p.$eval('#trip-plan .tp-stop:nth-child(3) .tp-main span', el => el.textContent);
  check(/Want to Try/.test(wantRow) && /want/i.test(wantRow), `plan: the want is labeled a want (${wantRow})`);
  check(await p.$('#trip-plan .tp-maps') !== null, 'plan: offers Open in Maps for the whole plan');

  // Reorder: move the third stop up, then the order must stick.
  await p.click('#trip-plan .tp-stop:nth-child(3) [data-tp-up]');
  const second = await names();
  check(second.join('|') === 'Desert Taco|Someday Ramen|Old Town Pizza', `plan: reorder moves a stop up (${second.join(', ')})`);

  await p.reload();
  await p.waitForTimeout(1200);
  await p.evaluate(() => openTravelMode());
  await p.waitForSelector('#trip-plan .tp-stop', { timeout: 8000 });
  const third = await names();
  check(third.join('|') === 'Desert Taco|Someday Ramen|Old Town Pizza', `plan: the order sticks after a reload (${third.join(', ')})`);

  const viaFn = await p.evaluate(t => tripPlanFor(t).map(r => r.name), PHX);
  check(viaFn.join('|') === third.join('|'), 'plan: tripPlanFor agrees with the rendered order');

  await browser.close();
  finish('tripplan');
})().catch(e => { console.error(e); process.exit(1); });
