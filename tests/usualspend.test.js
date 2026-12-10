// ftb-v251 Your Usual Spend: an optional price on the quick
// check-in, and the place shows the average of what you really
// spent there - from your own priced visits only. No priced
// visits means no number; the app never invents a price.
const { BASE, check, launch, newPage, finish } = require('./lib');

const spot = (id, name, extra) => ({ id, name, cuisine: 'Diner', tags: [], dishes: [], visits: [], ...extra });

(async () => {
  const browser = await launch();
  const p = await newPage(browser, {
    seed: [
      spot('s1', 'Priced Pho', { status: 'visited', myRating: 5, address: '1 Main St, Phoenix, AZ',
        visits: [{ date: '2026-11-01', rating: 5, spend: 20 }, { date: '2026-11-08', rating: 5, spend: 40 }, { date: '2026-11-15', rating: 4 }] }),
      spot('s2', 'Unpriced Udon', { status: 'visited', myRating: 4, address: '2 Main St, Phoenix, AZ',
        visits: [{ date: '2026-11-03', rating: 4 }] }),
    ],
  });
  await p.goto(`${BASE}/app.html`);
  await p.waitForTimeout(1200);

  const usual = await p.evaluate(() => {
    const byId = id => state.restaurants.find(r => r.id === id);
    return { a: usualSpendFor(byId('s1')), b: usualSpendFor(byId('s2')) };
  });
  check(usual.a && usual.a.avg === 30 && usual.a.count === 2, `average: $20 and $40 average to $30 over 2 priced visits (${JSON.stringify(usual.a)})`);
  check(usual.b === null, 'honest: a place with no priced visits has no usual spend');

  // The place sheet shows it - and only where it exists.
  await p.evaluate(() => openDetailModal('s1'));
  await p.waitForSelector('#detail-overlay:not(.hidden)', { timeout: 8000 });
  const line = await p.$eval('#detail-usual-spend', el => el.textContent);
  check(/Your usual spend here: \$30\.00 across 2 priced visits/.test(line), `sheet: the usual spend line shows (${line})`);
  check(await p.$eval('#detail-visit-log-list', el => /\$40\.00/.test(el.textContent)), 'sheet: each priced visit shows its own spend');

  // The quick check-in takes an optional price and it lands on the visit.
  await p.click('#detail-checkin-btn');
  await p.waitForSelector('#detail-checkin-form:not(.hidden)', { timeout: 5000 });
  await p.fill('.checkin-spend', '25');
  await p.click('#detail-checkin-submit');
  await p.waitForTimeout(600);
  const after = await p.evaluate(() => {
    const r = state.restaurants.find(x => x.id === 's1');
    return { lastSpend: r.visits[r.visits.length - 1].spend, usual: usualSpendFor(r) };
  });
  check(after.lastSpend === 25, `check-in: the price lands on the visit (${after.lastSpend})`);
  check(after.usual && Math.abs(after.usual.avg - 85 / 3) < 0.001 && after.usual.count === 3, 'check-in: the usual spend folds the new visit in');

  // A check-in with no price stays priceless - nothing invented.
  await p.evaluate(() => openDetailModal('s2'));
  await p.waitForSelector('#detail-overlay:not(.hidden)', { timeout: 8000 });
  check(await p.$eval('#detail-usual-spend', el => el.classList.contains('hidden')), 'sheet: the unpriced place shows no spend line');
  await p.click('#detail-checkin-btn');
  await p.waitForSelector('#detail-checkin-form:not(.hidden)', { timeout: 5000 });
  await p.click('#detail-checkin-submit');
  await p.waitForTimeout(600);
  check(await p.evaluate(() => usualSpendFor(state.restaurants.find(x => x.id === 's2'))) === null,
    'check-in: a price-free check-in invents no spend');

  await browser.close();
  finish('usualspend');
})().catch(e => { console.error(e); process.exit(1); });
