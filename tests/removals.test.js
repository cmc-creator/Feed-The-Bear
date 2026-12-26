// ftb-v343 (staged): City Caves and the bear mood buttons are removed.
// Connie, Dec 26: the city caves make no sense to her, neither do the
// yawn and roar. This pins the removal: no City Caves button or overlay,
// no mood buttons (Roar / Nap / Yawn / Pet), no tap-the-bear roar, the
// removed functions are gone, and My Cave still loads clean at 412px.
const { BASE, check, launch, newPage, finish } = require('./lib');

const spot = (id, name, extra) => ({ id, name, cuisine: 'Diner', tags: [], dishes: [], visits: [], ...extra });

(async () => {
  const browser = await launch();
  const p = await newPage(browser, {
    viewport: { width: 412, height: 915 },
    seed: [
      spot('rm1', 'Pho Real', { status: 'visited', myRating: 5, address: '12 Main St, Phoenix, AZ', dateVisited: '2026-11-09', visits: [{ date: '2026-11-09' }] }),
      spot('rm2', 'Someday Sushi', { status: 'want-to-try', myRating: 0, address: '8 Pine St, Phoenix, AZ' }),
    ],
  });
  const consoleErrors = [];
  p.on('console', m => { if (m.type() === 'error') consoleErrors.push(m.text()); });
  p.on('pageerror', e => consoleErrors.push('pageerror: ' + e.message));

  await p.goto(`${BASE}/app.html`);
  await p.waitForTimeout(1500);

  check(await p.evaluate(() => !document.getElementById('my-cave-cities-btn')), 'removed: no City Caves button in My Cave');
  check(await p.evaluate(() => !document.getElementById('city-caves-overlay')), 'removed: no City Caves overlay in the page');
  check(await p.evaluate(() => typeof window.openCityCaves === 'undefined' && typeof window.cityCavesData === 'undefined'), 'removed: openCityCaves and cityCavesData are gone');
  check(await p.evaluate(() => !document.querySelector('[data-bear-mood]')), 'removed: no bear mood buttons (roar, nap, yawn, pet)');
  check(await p.evaluate(() => !document.querySelector('.my-cave-mood-row')), 'removed: the mood button row is gone');
  check(await p.evaluate(() => typeof window.playBearRoarSfx === 'undefined'), 'removed: tap-the-bear roar is gone');
  check(await p.evaluate(() => !document.querySelector('img.bear-mark[title="Tap for a bear roar"]')), 'removed: bear marks carry no roar tooltip');

  // What stays: My Cave itself, its 3D view and Feed the Bear.
  check(await p.evaluate(() => !!document.getElementById('my-cave-home')), 'kept: My Cave section still exists');
  check(await p.evaluate(() => !!document.getElementById('my-cave-home-3d-btn') && !!document.getElementById('my-cave-home-feed-btn')), 'kept: View 3D and Feed the Bear still exist');
  check(await p.evaluate(() => !!document.getElementById('my-cave-makes-btn') && !!document.getElementById('my-cave-shop-btn')), 'kept: I Made This and Cave Shop still exist');
  check(await p.evaluate(() => typeof window.cityOfPlace === 'function' && window.cityOfPlace({ address: '12 Main St, Phoenix, AZ' }) === 'Phoenix'), 'kept: cityOfPlace still serves Trip Plan and friends');

  // Layout at 412: show the My Cave card and measure.
  const metrics = await p.evaluate(() => {
    const sec = document.getElementById('my-cave-home');
    sec.classList.remove('hidden');
    sec.scrollIntoView({ block: 'start' });
    return { sw: document.documentElement.scrollWidth, iw: window.innerWidth };
  });
  await p.waitForTimeout(400);
  check(metrics.sw === metrics.iw, `layout: no horizontal overflow at 412 (${metrics.sw} vs ${metrics.iw})`);
  if (process.env.REMOVALS_SHOT) await p.screenshot({ path: process.env.REMOVALS_SHOT });

  const removalErrors = consoleErrors.filter(t => /cityCaves|CityCaves|city-caves|bear-mood|BearRoar|closeCityCaves/i.test(t));
  check(removalErrors.length === 0, `errors: nothing from the removals (${removalErrors.join(' | ') || 'none'})`);

  await browser.close();
  finish('removals');
})().catch(e => { console.error(e); process.exit(1); });
