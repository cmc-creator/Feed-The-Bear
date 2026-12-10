// ftb-v250 How Was It: a visit logged yesterday with no rating
// yet gets one gentle home-screen ask with a quick rate action.
// Rating or dismissing settles that visit for good - it never
// nags twice, and older unrated visits are never dredged up.
const { BASE, check, launch, newPage, finish } = require('./lib');

const dstr = offset => {
  const d = new Date();
  d.setDate(d.getDate() + offset);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
const spot = (id, name, extra) => ({ id, name, cuisine: 'Diner', tags: [], dishes: [], ...extra });

(async () => {
  const browser = await launch();
  const seed = [
    spot('hw1', 'Yesterday Tacos', { status: 'visited', myRating: 0, dateVisited: dstr(-1), visits: [{ date: dstr(-1), dish: 'Green chile stew', rating: null }] }),
    spot('hw2', 'Already Rated', { status: 'visited', myRating: 4, dateVisited: dstr(-1), visits: [{ date: dstr(-1), rating: 4 }] }),
    spot('hw3', 'Old Unrated', { status: 'visited', myRating: 0, dateVisited: dstr(-4), visits: [{ date: dstr(-4), rating: null }] }),
  ];
  const p = await newPage(browser, { seed });
  await p.goto(`${BASE}/app.html`);
  await p.waitForSelector('#how-was-it:not(.hidden)', { timeout: 8000 });

  const name = await p.$eval('#how-was-it .hwi-name', el => el.textContent);
  check(name === 'Yesterday Tacos', `ask: yesterday's unrated visit is the one asked about (${name})`);
  const sub = await p.$eval('#how-was-it .hwi-sub', el => el.textContent);
  check(/Green chile stew/.test(sub), `ask: it remembers the dish (${sub})`);
  check(await p.$$eval('#how-was-it .hwi-star', els => els.length) === 5, 'ask: five quick-rate stars are right there');

  // Rate it: the visit and the place both take the rating, the card goes away.
  await p.click('#how-was-it [data-hwi-star="5"]');
  await p.waitForFunction(() => document.getElementById('how-was-it').classList.contains('hidden'), { timeout: 8000 });
  const after = await p.evaluate(() => {
    const r = state.restaurants.find(x => x.id === 'hw1');
    return { visit: r.visits[0].rating, mine: r.myRating };
  });
  check(after.visit === 5 && after.mine === 5, `rate: the stars land on the visit and the place (${JSON.stringify(after)})`);

  await p.reload();
  await p.waitForTimeout(1500);
  check(await p.$eval('#how-was-it', el => el.classList.contains('hidden')), 'rate: the ask never comes back for a rated visit');
  await p.close();

  // Dismiss instead: gone today, gone after reload, other visits untouched.
  const p2 = await newPage(browser, { seed });
  await p2.goto(`${BASE}/app.html`);
  await p2.waitForSelector('#how-was-it:not(.hidden)', { timeout: 8000 });
  await p2.click('#how-was-it .hwi-dismiss');
  check(await p2.$eval('#how-was-it', el => el.classList.contains('hidden')), 'dismiss: the card goes away');
  await p2.reload();
  await p2.waitForTimeout(1500);
  check(await p2.$eval('#how-was-it', el => el.classList.contains('hidden')), 'dismiss: it never nags twice for the same visit');
  const untouched = await p2.evaluate(() => state.restaurants.find(x => x.id === 'hw1').visits[0].rating);
  check(untouched === null, 'dismiss: the visit itself is left unrated, just unasked');

  await browser.close();
  finish('howwasit');
})().catch(e => { console.error(e); process.exit(1); });
