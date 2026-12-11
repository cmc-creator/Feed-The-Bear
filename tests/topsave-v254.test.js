// ftb-v254: the glowing top save reaches the surfaces Connie actually
// uses. The Dec 8 button lived only in the full restaurant form, but
// the plain Add button opens Byte Cub's quick-add sheet, the Log it
// form is its own dialog, and the place page had no save at all for a
// spot that is not in the cave yet. This suite drives the REAL entry
// points (Cub.openAdd, openJustAte, openPlacePreview), in the states
// the topsave-cookie suite never covered.
const { BASE, check, launch, newPage, finish } = require('./lib');

const abortNets = p => p.route(/overpass|nominatim|open-meteo|googleapis|firebase|gstatic|place-info|link-spot/, r => r.abort());
const vis = sel => async p => p.evaluate(s => {
  const el = document.querySelector(s);
  return !!el && el.getClientRects().length > 0 && getComputedStyle(el).visibility !== 'hidden';
}, sel);

(async () => {
  const browser = await launch();
  const seed = [{ id: 'r1', name: 'Taco Cafe', status: 'visited', tags: [], visits: [], dishes: [] }];

  /* ── 1. Quick Add (the plain Add flow): top save in all states ── */
  const p = await newPage(browser, { seed, viewport: { width: 412, height: 915 } });
  await abortNets(p);
  await p.goto(`${BASE}/app.html`, { waitUntil: 'load' });
  await p.waitForTimeout(1200);
  // The real plain-Add entry point: the Cub sheet, not openAddModal.
  await p.evaluate(() => window.Cub.openAdd());
  await p.waitForTimeout(400);
  check(await vis('#quick-add-overlay')(p), 'quick add sheet opens from the plain Add entry');
  check(await vis('#quick-add-overlay .qa-save-top')(p), 'top save is visible the moment the sheet opens');
  check(await p.evaluate(() => {
    const b = document.querySelector('#quick-add-overlay .qa-save-top');
    return b.classList.contains('btn-save-top') && b.disabled && b.clientHeight >= 48;
  }), 'top save starts out gold but disabled (nothing picked yet)');
  check(await p.evaluate(() => {
    const bar = document.querySelector('#quick-add-overlay .qa-top');
    const b = document.querySelector('#quick-add-overlay .qa-save-top');
    return bar.contains(b) && getComputedStyle(bar).position === 'sticky';
  }), 'top save rides in the sticky bar at the top of the sheet');

  // Pick a place by typing a name and pressing Enter (typed pick).
  await p.fill('#quick-add-overlay .qa-input', 'Top Bar Tacos');
  await p.press('#quick-add-overlay .qa-input', 'Enter');
  await p.waitForTimeout(400);
  check(await p.evaluate(() => document.getElementById('quick-add-overlay').classList.contains('step-2')),
    'picking a place moves the sheet to step 2');
  check(await vis('#quick-add-overlay .qa-save-top')(p), 'top save still visible after a place is picked');
  check(await p.evaluate(() => document.querySelector('#quick-add-overlay .qa-save-top').disabled),
    'top save still disabled until a status is chosen');

  // Choose a status: the top button wakes up and mirrors the footer one.
  await p.click('#quick-add-overlay .qa-status[data-status="want-to-try"]');
  await p.waitForTimeout(200);
  check(await p.evaluate(() => {
    const top = document.querySelector('#quick-add-overlay .qa-save-top');
    const foot = document.querySelector('#quick-add-overlay .qa-save');
    return !top.disabled && top.textContent.trim() === foot.textContent.trim() && top.textContent.trim() === 'Save place';
  }), 'top save enables with the status and mirrors the footer label');

  // It stays pinned while the sheet scrolls.
  await p.evaluate(() => { document.querySelector('#quick-add-overlay .qa-card').scrollTop = 900; });
  await p.waitForTimeout(250);
  const qaBox = await p.locator('#quick-add-overlay .qa-save-top').boundingBox();
  const cardBox = await p.locator('#quick-add-overlay .qa-card').boundingBox();
  check(!!qaBox && !!cardBox && qaBox.y >= cardBox.y - 2 && qaBox.y < cardBox.y + 260,
    'top save stays pinned at the top while the sheet is scrolled');

  // A save through the TOP button lands the place.
  await p.click('#quick-add-overlay .qa-save-top');
  await p.waitForTimeout(500);
  check(await p.evaluate(() => document.getElementById('quick-add-overlay').classList.contains('hidden')),
    'saving from the quick-add top button closes the sheet');
  check(await p.evaluate(() => state.restaurants.some(r => r.name === 'Top Bar Tacos' && r.status === 'want-to-try')),
    'the quick-add top-button save lands the place as Want to Try');
  await p.close();

  /* ── 2. Log it (Just Ate): top save mirrors the footer ───────── */
  const p2 = await newPage(browser, { seed, viewport: { width: 412, height: 915 } });
  await abortNets(p2);
  await p2.goto(`${BASE}/app.html`, { waitUntil: 'load' });
  await p2.waitForTimeout(1200);
  await p2.evaluate(() => openJustAte());
  await p2.waitForTimeout(300);
  check(await vis('#just-ate-save-top')(p2), 'top save is visible at the top of the Log it form');
  check(await p2.evaluate(() => {
    const b = document.getElementById('just-ate-save-top');
    const header = document.querySelector('#just-ate-overlay .modal-header');
    return b.classList.contains('btn-save-top') && header.contains(b)
      && getComputedStyle(header).position === 'sticky' && b.disabled;
  }), 'Log it top save sits in the sticky header, disabled until a place is named');
  await p2.fill('#just-ate-place', 'Top Bar Ramen');
  await p2.waitForTimeout(300);
  check(await p2.evaluate(() => !document.getElementById('just-ate-save-top').disabled
    && !document.getElementById('just-ate-save').disabled),
    'typing a place wakes the Log it top save with the footer');
  await p2.evaluate(() => { document.querySelector('#just-ate-overlay .modal-card').scrollTop = 900; });
  await p2.waitForTimeout(250);
  const jaBox = await p2.locator('#just-ate-save-top').boundingBox();
  check(!!jaBox && jaBox.y >= 0 && jaBox.y < 220, 'Log it top save stays pinned while the form scrolls');
  await p2.click('#just-ate-save-top');
  await p2.waitForTimeout(500);
  check(await p2.evaluate(() => document.getElementById('just-ate-overlay').classList.contains('hidden')),
    'saving from the Log it top button closes the form');
  check(await p2.evaluate(() => state.restaurants.some(r => r.name === 'Top Bar Ramen' && r.status === 'visited')),
    'the Log it top-button save lands the place as Been There');
  await p2.close();

  /* ── 3. Place page: preview of an unsaved place gets the save ── */
  const p3 = await newPage(browser, { seed, viewport: { width: 412, height: 915 } });
  await abortNets(p3);
  await p3.goto(`${BASE}/app.html`, { waitUntil: 'load' });
  await p3.waitForTimeout(1200);
  await p3.evaluate(() => window.openPlacePreview({
    name: 'Preview Bistro', cuisine: 'French', address: '1 Rue Test, Phoenix, AZ',
    lat: 33.45, lng: -112.07, googleRating: 4.5, googleReviews: 207, priceRange: 2,
  }));
  await p3.waitForTimeout(300);
  check(await vis('#detail-overlay')(p3), 'the place page opens for an unsaved place');
  check(await vis('#detail-save-top')(p3), 'the gold save sits at the top of the unsaved place page');
  check(await p3.evaluate(() => document.getElementById('detail-name').textContent === 'Preview Bistro'),
    'the preview page shows the place');
  await p3.click('#detail-save-top');
  await p3.waitForTimeout(500);
  check(await p3.evaluate(() => state.restaurants.some(r => r.name === 'Preview Bistro' && r.status === 'want-to-try')),
    'the place-page save lands the place as Want to Try');
  check(await p3.evaluate(() => {
    const b = document.getElementById('detail-save-top');
    return b.classList.contains('hidden') && !document.getElementById('detail-overlay').classList.contains('detail-preview');
  }), 'once saved, the page is the saved spot page and the save bar is gone');

  /* ── 4. Place page: a saved spot shows nothing new ───────────── */
  await p3.evaluate(() => openDetailModal('r1'));
  await p3.waitForTimeout(300);
  check(await p3.evaluate(() => {
    const b = document.getElementById('detail-save-top');
    return b.classList.contains('hidden') && !document.getElementById('detail-overlay').classList.contains('detail-preview');
  }), 'a saved spot page shows no save bar');
  await p3.close();

  await browser.close();
  finish('topsave-v254');
})().catch(e => { console.error('FATAL', e); process.exit(1); });
