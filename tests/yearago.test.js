// ftb-v251 A Year Ago You Loved This: a memory out of your own
// diary - a place you visited about this time last year (the
// same date, give or take two weeks) and rated 4 or 5. A place
// merely saved back then is not a memory, a low rating is not
// loved, and last month is not a year ago.
const { BASE, check, launch, newPage, finish } = require('./lib');

const day = offset => {
  const d = new Date();
  d.setDate(d.getDate() + offset);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
const spot = (id, name, extra) => ({ id, name, cuisine: 'Diner', tags: [], dishes: [], visits: [], ...extra });

(async () => {
  const browser = await launch();
  const p = await newPage(browser, {
    seed: [
      // A year ago, minus three days, rated 5 on the visit itself.
      spot('ya1', 'Anniversary Ramen', { status: 'visited', myRating: 5, address: '1 Main St, Phoenix, AZ',
        visits: [{ date: day(-368), rating: 5, dish: 'Tonkotsu' }] }),
      // A year ago, rated 3: been, but not loved.
      spot('ya2', 'Meh Anniversary', { status: 'visited', myRating: 3, address: '2 Main St, Phoenix, AZ',
        visits: [{ date: day(-365), rating: 3 }] }),
      // Loved, but last month: not a year-ago memory.
      spot('ya3', 'Recent Favorite', { status: 'visited', myRating: 5, address: '3 Main St, Phoenix, AZ',
        visits: [{ date: day(-30), rating: 5 }] }),
      // Loved and old, but forty days off the date: outside the window.
      spot('ya4', 'Off Season Gem', { status: 'visited', myRating: 5, address: '4 Main St, Phoenix, AZ',
        visits: [{ date: day(-405), rating: 5 }] }),
      // Saved a year ago, never visited: not a memory.
      spot('ya5', 'Never Went', { status: 'want-to-try', myRating: 0, address: '5 Main St, Phoenix, AZ', dateAdded: day(-365) }),
    ],
  });
  await p.goto(`${BASE}/app.html`);
  await p.waitForTimeout(1200);

  const mem = await p.evaluate(() => { const m = yearAgoMemory(); return m && { name: m.r.name, date: m.date, rating: m.rating }; });
  check(mem && mem.name === 'Anniversary Ramen', `memory: the loved place from a year ago surfaces (${JSON.stringify(mem)})`);
  check(mem && mem.date === day(-368) && mem.rating === 5, 'memory: it carries the real visit date and rating');

  // The card itself.
  await p.waitForSelector('#year-ago-home:not(.hidden)', { timeout: 8000 });
  const text = await p.$eval('#year-ago-body', el => el.textContent);
  check(/Anniversary Ramen/.test(text) && /you rated it ★★★★★/.test(text), 'card: names the place and your rating');
  check(!/Meh Anniversary|Recent Favorite|Off Season Gem|Never Went/.test(text), 'card: nothing unloved, recent, off-window or unvisited sneaks in');

  // A tap opens the place.
  await p.click('[data-year-ago="ya1"]');
  await p.waitForFunction(() => state.detailId === 'ya1', { timeout: 8000 });
  check(true, 'card: tapping the memory opens the place');

  // No qualifying history: no card, no invented memory.
  const p2 = await newPage(browser, {
    seed: [spot('yn1', 'Fresh Spot', { status: 'visited', myRating: 5, visits: [{ date: day(-10), rating: 5 }] })],
  });
  await p2.goto(`${BASE}/app.html`);
  await p2.waitForTimeout(1200);
  check(await p2.evaluate(() => yearAgoMemory()) === null, 'empty: no year-ago visit, no memory');
  check(await p2.$eval('#year-ago-home', el => el.classList.contains('hidden')), 'empty: the card stays hidden');

  await browser.close();
  finish('yearago');
})().catch(e => { console.error(e); process.exit(1); });
