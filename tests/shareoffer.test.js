// Share offer after a save (ftb-v342): Connie reported on 2026-12-12
// and again on 2026-12-26 (logging Wildflower) that a finished log
// never offered to share. The card was gated once-a-day plus a 4-hour
// calm slot, and several log paths never offered at all. These tests
// pin the fix: with BOTH gates already consumed, every finished
// save/log still ends with the place card offer.
const { BASE, check, launch, newPage, closeAllDialogs, finish } = require('./lib');

const day = n => { const d = new Date(Date.now() - n * 864e5); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const SEED = [
  { id: 'been', name: 'Been There Bistro', cuisine: 'French', status: 'visited', myRating: 4, tags: [], dishes: [], visits: [{ date: day(9), rating: 4, note: '' }], dateAdded: day(30), dateVisited: day(9), address: '1 Main St, Phoenix, AZ', lat: 33.45, lng: -112.07 },
  { id: 'markme', name: 'Mark Me Diner', cuisine: 'American', status: 'want-to-try', myRating: 0, tags: [], dishes: [], visits: [], dateAdded: day(20), address: '2 Main St, Phoenix, AZ', lat: 33.46, lng: -112.08 },
];

// Both old gates consumed, the way Connie's Wildflower log found them.
async function consumeGates (p) {
  await p.evaluate(() => {
    window._ftbOpenAt = Date.now() - 10000;
    localStorage.setItem('ftb_share_offer_day_v1', new Date().toDateString());
    localStorage.setItem('ftb_calm_slot_v1', String(Date.now()));
  });
}
const nudgeVisible = p => p.waitForSelector('.share-nudge.in', { timeout: 6000 }).then(() => true).catch(() => false);

(async () => {
  const browser = await launch();

  /* ── Just Ate, gates consumed: the Wildflower repro ─────── */
  {
    const p = await newPage(browser, { seed: SEED });
    await p.route(/overpass|nominatim|place-info/, r => r.abort());
    await p.goto(`${BASE}/app.html`);
    await p.waitForTimeout(1500);
    await closeAllDialogs(p);
    await consumeGates(p);
    await p.evaluate(() => openJustAte());
    await p.click('.ja-place[data-id="been"]');
    await p.fill('#just-ate-dish', 'French onion soup');
    await p.click('#just-ate-save');
    check(await nudgeVisible(p), 'Just Ate log offers the share card even with the day gate and calm slot already used');
    check((await p.locator('.share-nudge .sn-text strong').innerText()).includes('Share this meal?'), 'the offer is the place card, framed as a meal for a visit');
    // Dismiss it, log a second place the same day: offered again.
    await p.click('.share-nudge .sn-x');
    await p.waitForSelector('.share-nudge', { state: 'detached', timeout: 4000 }).catch(() => {});
    await p.evaluate(() => openJustAte());
    await p.fill('#just-ate-place', 'Second Spot Cafe');
    await p.waitForTimeout(300);
    await p.click('#just-ate-save');
    check(await nudgeVisible(p), 'a second log the same day offers the share card again');
    check((await p.locator('.share-nudge .sn-caption-text').inputValue()).includes('Second Spot Cafe'), 'the second offer is for the second place, not the first');
    await p.close();
  }

  /* ── Full form: a Want to Try save is framed as a want ──── */
  {
    const p = await newPage(browser, { seed: SEED });
    await p.route(/overpass|nominatim|place-info/, r => r.abort());
    await p.goto(`${BASE}/app.html`);
    await p.waitForTimeout(1500);
    await closeAllDialogs(p);
    await consumeGates(p);
    await p.evaluate(() => openAddModalPreFilled('Someday Sushi', 'Japanese', { name: 'Someday Sushi', address: '3 Main St, Phoenix, AZ', website: '', lat: 33.47, lon: -112.09 }));
    await p.waitForTimeout(400);
    await p.click('#modal-save-btn');
    check(await nudgeVisible(p), 'form save offers the share card even with the gates already used');
    check((await p.locator('.share-nudge .sn-text strong').innerText()).includes('Share this spot?'), 'a Want to Try save is offered as a spot, not a meal');
    const caption = await p.locator('.share-nudge .sn-caption-text').inputValue();
    check(/Want to try Someday Sushi/.test(caption) && !/recommend/i.test(caption), `a want is framed as a want, never a recommendation (${caption.slice(0, 80)})`);
    await p.close();
  }

  /* ── Check-in on an existing place ──────────────────────── */
  {
    const p = await newPage(browser, { seed: SEED });
    await p.route(/overpass|nominatim|place-info/, r => r.abort());
    await p.goto(`${BASE}/app.html`);
    await p.waitForTimeout(1500);
    await closeAllDialogs(p);
    await consumeGates(p);
    await p.evaluate(() => openDetailModal('been'));
    await p.waitForTimeout(400);
    await p.click('#detail-checkin-btn');
    await p.fill('.checkin-note', 'Back again');
    await p.click('#detail-checkin-submit');
    check(await nudgeVisible(p), 'a detail check-in ends with the share offer (this path never offered before)');
    await p.close();
  }

  /* ── Mark Been There on a Want to Try spot ───────────────── */
  {
    const p = await newPage(browser, { seed: SEED });
    await p.route(/overpass|nominatim|place-info/, r => r.abort());
    await p.goto(`${BASE}/app.html`);
    await p.waitForTimeout(1500);
    await closeAllDialogs(p);
    await consumeGates(p);
    await p.evaluate(() => markVisited('markme'));
    check(await nudgeVisible(p), 'marking a place Been There ends with the share offer (this path never offered before)');
    await p.close();
  }

  await browser.close();
  finish('shareoffer');
})().catch(err => { console.error(err); process.exit(1); });
