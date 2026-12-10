// ftb-v250 Order This Again: a flag on a dish, set by hand in the
// Dish Tracker, so the next visit shows what you marked. Flagging
// makes the dish an order-again dish everywhere they surface;
// unflagging hands the spot back unless its rating earned it.
const { BASE, check, launch, newPage, finish } = require('./lib');

const spot = () => ({
  id: 'oa1', name: 'Taqueria Dos', cuisine: 'Mexican', status: 'visited',
  myRating: 4, tags: [], visits: [], updatedAt: 1,
  dishes: [
    { id: 'od1', name: 'Elote', verdict: 'ok', rating: 3, note: '', date: '2026-11-10' },
    { id: 'od2', name: 'Churros', verdict: 'ok', rating: 2, note: '', date: '2026-11-10' },
    { id: 'od3', name: 'Flan', verdict: 'again', rating: 5, note: '', date: '2026-11-10' },
  ],
});
const dishOf = id => state.restaurants.find(r => r.id === 'oa1').dishes.find(d => d.id === id);

(async () => {
  const browser = await launch();
  const p = await newPage(browser, { seed: [spot()] });
  await p.goto(`${BASE}/app.html`);
  await p.waitForTimeout(1200);
  await p.evaluate(() => openDishTracker('oa1'));
  await p.waitForSelector('#dish-list .dish-item', { timeout: 8000 });

  const rowOf = async name => p.evaluate(n => {
    const row = [...document.querySelectorAll('#dish-list .dish-item')].find(el => el.querySelector('.dish-item-name')?.textContent.includes(n));
    return row ? { pressed: row.querySelector('.dish-item-again')?.getAttribute('aria-pressed'), badge: !!row.querySelector('.dish-badge-again') } : null;
  }, name);

  const before = await rowOf('Elote');
  check(before && before.pressed === 'false', `flag: an unmarked dish starts unflagged (${JSON.stringify(before)})`);

  // Flag Elote from its tracker row.
  await p.evaluate(() => {
    const row = [...document.querySelectorAll('#dish-list .dish-item')].find(el => el.querySelector('.dish-item-name')?.textContent.includes('Elote'));
    row.querySelector('.dish-item-again').click();
  });
  const flagged = await p.evaluate(dishOf, 'od1').then(d => ({ flag: d.orderAgain, verdict: d.verdict }));
  check(flagged.flag === true && flagged.verdict === 'again', `flag: marking a dish flags it and makes it an order-again dish (${JSON.stringify(flagged)})`);
  const after = await rowOf('Elote');
  check(after.pressed === 'true' && after.badge, 'flag: the tracker row shows it pressed, with the Order again badge');

  // The card line leads with the flagged dish, labeled as the order.
  const line = await p.evaluate(() => cardOrderLine(state.restaurants.find(r => r.id === 'oa1')));
  check(/Order again/.test(line) && /Elote/.test(line), `surface: the card line leads with the flagged dish (${line.replace(/<[^>]+>/g, ' ').trim()})`);

  // Unflag: a 3-star dish hands the verdict back.
  await p.evaluate(() => toggleOrderAgain('oa1', 'od1'));
  const unflagged = await p.evaluate(dishOf, 'od1').then(d => ({ flag: d.orderAgain, verdict: d.verdict }));
  check(unflagged.flag === false && unflagged.verdict === 'ok', `unflag: a dish that only had the flag goes back to ok (${JSON.stringify(unflagged)})`);

  // A 5-star dish keeps its earned verdict even when unflagged.
  await p.evaluate(() => toggleOrderAgain('oa1', 'od3'));
  const earned = await p.evaluate(dishOf, 'od3').then(d => ({ flag: d.orderAgain, verdict: d.verdict }));
  check(earned.flag === false && earned.verdict === 'again', `unflag: a 5-star dish keeps the verdict its rating earned (${JSON.stringify(earned)})`);

  await browser.close();
  finish('orderagain');
})().catch(e => { console.error(e); process.exit(1); });
