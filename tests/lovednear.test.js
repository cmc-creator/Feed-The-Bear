// ftb-v251 Loved Near You This Week: been-and-loved spots from
// the caves you follow, in your cities, from the last seven
// days - every row labeled with whose cave it came from. A
// 'save' in a friend's feed is a want and never appears; a
// 3-star visit is not loved; last month is not this week; and
// a loved place in a city you have no places in is not "near
// you" by any honest reading.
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
      spot('m1', 'My Phoenix Spot', { status: 'visited', myRating: 5, address: '1 Main St, Phoenix, AZ', visits: [{ date: day(-2), rating: 5 }] }),
    ],
  });
  await p.goto(`${BASE}/app.html`);
  await p.waitForTimeout(1200);

  await p.evaluate(days => {
    const [m2, m1, m12] = days;
    saveFriends([{
      key: 'id:sam123456', name: 'Sam', savedAt: Date.now(),
      data: { id: 'sam123456', u: 'Sam', picks: [], w: [], ts: Date.now() },
      recent: [
        { k: 'visit', n: 'Sam Loved Tacos', c: 'Mexican', a: 'Phoenix, AZ', d: '', r: 5, at: m2 },
        { k: 'dish', n: 'Sam Brisket Place', c: 'BBQ', a: 'Phoenix, AZ', d: 'Brisket', r: 4, at: m1 },
        { k: 'save', n: 'Sam Wants Sushi', c: 'Japanese', a: 'Phoenix, AZ', d: '', r: 5, at: m1 },
        { k: 'visit', n: 'Sam Meh Diner', c: 'Diner', a: 'Phoenix, AZ', d: '', r: 3, at: m1 },
        { k: 'visit', n: 'Sam Old Favorite', c: 'Diner', a: 'Phoenix, AZ', d: '', r: 5, at: m12 },
        { k: 'visit', n: 'Sam Denver Gem', c: 'Diner', a: 'Denver, CO', d: '', r: 5, at: m1 },
      ],
    }]);
  }, [day(-2), day(-1), day(-12)]);

  const items = await p.evaluate(() => lovedNearYouThisWeek().map(x => ({ name: x.name, who: x.who, rating: x.rating, city: x.city })));
  check(items.length === 2, `picks: exactly the two been-and-loved near-you rows (${JSON.stringify(items)})`);
  check(items.some(x => x.name === 'Sam Loved Tacos' && x.who === 'Sam' && x.city === 'Phoenix'), 'picks: the visit row names the cave it came from');
  check(items.some(x => x.name === 'Sam Brisket Place' && x.rating === 4), 'picks: a 4-star dish from a visit counts as loved');
  check(!items.some(x => /Wants|Meh|Old Favorite|Denver/.test(x.name)), 'rules: no wants, no 3 stars, nothing stale, nothing far away');

  // The home card renders them, labeled.
  await p.evaluate(() => renderLovedNearYou());
  await p.waitForSelector('#loved-near-home:not(.hidden)', { timeout: 8000 });
  const text = await p.$eval('#loved-near-body', el => el.textContent);
  check(/Sam Loved Tacos/.test(text) && /from Sam's cave/.test(text), 'card: rows carry the cave they came from');
  check(/get the Brisket/.test(text), 'card: the dish worth getting rides along');

  // No qualifying friends activity: the card stays hidden.
  const p2 = await newPage(browser, {
    seed: [spot('m2', 'Lonely Spot', { status: 'visited', myRating: 5, address: '1 Main St, Phoenix, AZ', visits: [{ date: day(-1), rating: 5 }] })],
  });
  await p2.goto(`${BASE}/app.html`);
  await p2.waitForTimeout(1200);
  check(await p2.evaluate(() => lovedNearYouThisWeek().length) === 0, 'empty: no followed caves, no rows');
  check(await p2.$eval('#loved-near-home', el => el.classList.contains('hidden')), 'empty: the card stays hidden');

  await browser.close();
  finish('lovednear');
})().catch(e => { console.error(e); process.exit(1); });
