// ftb-v249 Your Year in Food: stats come from the real 2026
// diary data; the card draws; no data is an honest empty state.
const { BASE, check, launch, newPage, finish } = require('./lib');

const spot = (id, name, cuisine, extra) => ({ id, name, cuisine, status: 'visited', tags: [], dishes: [], ...extra });

(async () => {
  const browser = await launch();
  const p = await newPage(browser, {
    seed: [
      spot('y1', 'Pho Real', 'Vietnamese', { myRating: 5, dateVisited: '2026-03-04', visits: [{ date: '2026-03-04', dishes: [] }, { date: '2026-05-11', dishes: [] }] }),
      spot('y2', 'Sushi Den', 'Japanese', { myRating: 4, dateVisited: '2026-06-02', visits: [{ date: '2026-06-02', dishes: [] }] }),
      spot('y3', 'Old Spot', 'Diner', { myRating: 3, dateVisited: '2025-11-01', visits: [{ date: '2025-11-01', dishes: [] }] }),
      { id: 'y4', name: 'Someday', cuisine: 'Thai', status: 'want-to-try', myRating: 0, tags: [], visits: [], dishes: [] },
    ],
    settings: { collections: [{ id: 'c1', name: 'Date Night', emoji: '🌙', restaurantIds: ['y1'] }] },
  });
  await p.goto(`${BASE}/app.html`);
  await p.waitForTimeout(1200);

  const stats = await p.evaluate(() => window.yearInFoodStats(2026));
  check(stats.visits === 3, `stats: 2026 visits counted (${stats.visits})`);
  check(stats.places === 2, `stats: 2026 places counted (${stats.places})`);
  check(stats.avg === 4.5, `stats: average rating over 2026 places (${stats.avg})`);
  check(stats.top && stats.top.name === 'Pho Real', `stats: top-rated place (${stats.top && stats.top.name})`);
  check(stats.points > 0, `stats: cave points come from the real counter (${stats.points})`);
  check(stats.lists === 1, `stats: lists counted (${stats.lists})`);

  await p.evaluate(() => window.YearInFood.open());
  await p.waitForSelector('.year-overlay:not(.hidden) img.year-img', { timeout: 8000 });
  check(true, 'card: preview image renders');
  await p.close();

  const p2 = await newPage(browser, { seed: [] });
  await p2.goto(`${BASE}/app.html`);
  await p2.waitForTimeout(1200);
  await p2.evaluate(() => window.YearInFood.open());
  await p2.waitForFunction(() => document.querySelector('.year-body')?.textContent.includes('Log your first visit'), null, { timeout: 5000 });
  check(true, 'empty: honest log-your-first-visit state, no fake numbers');

  await browser.close();
  finish('yearfood');
})().catch(e => { console.error(e); process.exit(1); });
