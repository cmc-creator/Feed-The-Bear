// ftb-v255: Connie's spec, in her words - "I need it as soon as I confirm
// the restaurant is accurate when it finds it, then it should be at the
// top of the form that opens." v254 put an always-visible DISABLED gold
// bar on the quick-add sheet and the Log it form from the moment they
// opened; she called it a useless fake save button. The new rule:
//   - the search/selection step carries NO save bar at all;
//   - confirming a place opens the entry form with the glowing gold save
//     pinned at its top, ACTIVE from that moment;
//   - the status defaults to Want to Try, visibly selected, one tap to
//     change it; one tap on the top save saves with the shown status.
// This suite drives the REAL entry points (Cub.openAdd, the share URL,
// openAddModal + its place suggestions, openJustAte, openPlacePreview).
const { BASE, check, launch, newPage, finish } = require('./lib');

const abortNets = p => p.route(/overpass|nominatim|open-meteo|googleapis|firebase|gstatic/, r => r.abort());
const vis = sel => async p => p.evaluate(s => {
  const el = document.querySelector(s);
  return !!el && el.getClientRects().length > 0 && getComputedStyle(el).visibility !== 'hidden';
}, sel);
const stubSearch = (p, place) => p.route(/\/api\/place-info/, r => r.fulfill({
  status: 200, contentType: 'application/json',
  body: JSON.stringify({ places: [place] }),
}));

const GOOGLE_PLACE = { name: 'Confirmed Taqueria', address: '44 Palm Ln, Phoenix, AZ', lat: 33.5, lng: -112.07, rating: 4.7, reviews: 512, priceLevel: 2, kind: 'Mexican Restaurant' };

(async () => {
  const browser = await launch();
  const seed = [{ id: 'r1', name: 'Taco Cafe', status: 'visited', tags: [], visits: [], dishes: [] }];

  /* ── 1. Quick Add: no bar while searching, live bar on confirm ── */
  const p = await newPage(browser, { seed, viewport: { width: 412, height: 915 } });
  await abortNets(p);
  await stubSearch(p, GOOGLE_PLACE);
  await p.goto(`${BASE}/app.html`, { waitUntil: 'load' });
  await p.waitForTimeout(1200);
  await p.evaluate(() => window.Cub.openAdd());
  await p.waitForTimeout(400);
  check(await vis('#quick-add-overlay')(p), 'quick add sheet opens from the plain Add entry');
  check(!(await vis('#quick-add-overlay .qa-save-top')(p)), '(a) NO save bar on the search step');
  await p.fill('#quick-add-overlay .qa-input', 'Confirmed');
  await p.waitForFunction(() => [...document.querySelectorAll('#quick-add-overlay .qa-sugg strong')]
    .some(s => s.textContent === 'Confirmed Taqueria'), null, { timeout: 6000 }).catch(() => {});
  check(await p.evaluate(() => [...document.querySelectorAll('#quick-add-overlay .qa-sugg strong')]
    .some(s => s.textContent === 'Confirmed Taqueria')), 'the app finds the restaurant');
  check(!(await vis('#quick-add-overlay .qa-save-top')(p)), '(a) still NO save bar while she is picking the match');
  // She confirms it: this tap is the trigger.
  await p.locator('#quick-add-overlay .qa-sugg', { hasText: 'Confirmed Taqueria' }).click();
  await p.waitForTimeout(300);
  check(await p.evaluate(() => document.getElementById('quick-add-overlay').classList.contains('step-2')),
    'confirming the place opens the entry form (step 2)');
  check(await vis('#quick-add-overlay .qa-save-top')(p), '(b) the gold top save is there the moment the form opens');
  check(await p.evaluate(() => {
    const b = document.querySelector('#quick-add-overlay .qa-save-top');
    const bar = document.querySelector('#quick-add-overlay .qa-top');
    return b.classList.contains('btn-save-top') && !b.disabled && b.clientHeight >= 48
      && bar.contains(b) && getComputedStyle(bar).position === 'sticky';
  }), '(b) it is enabled, gold, and pinned in the sticky bar at the top');
  check(await p.evaluate(() => {
    const b = document.querySelector('#quick-add-overlay .qa-status[data-status="want-to-try"]');
    return b.classList.contains('active') && b.getAttribute('aria-pressed') === 'true';
  }), 'Want to Try is visibly pre-picked as the status');
  // It stays pinned while the form scrolls.
  await p.evaluate(() => { document.querySelector('#quick-add-overlay .qa-card').scrollTop = 900; });
  await p.waitForTimeout(250);
  const qaBox = await p.locator('#quick-add-overlay .qa-save-top').boundingBox();
  const cardBox = await p.locator('#quick-add-overlay .qa-card').boundingBox();
  check(!!qaBox && !!cardBox && qaBox.y >= cardBox.y - 2 && qaBox.y < cardBox.y + 260,
    '(e) the top save stays pinned while the form scrolls');
  // One tap, no other input: it saves as Want to Try.
  await p.click('#quick-add-overlay .qa-save-top');
  await p.waitForTimeout(500);
  check(await p.evaluate(() => document.getElementById('quick-add-overlay').classList.contains('hidden')),
    '(c) one tap on the top save closes the sheet');
  check(await p.evaluate(() => state.restaurants.some(r => r.name === 'Confirmed Taqueria' && r.status === 'want-to-try')),
    '(c) the place lands as Want to Try with no other input');
  await p.close();

  /* ── 2. Quick Add: flip the status first, then the top save ──── */
  const p2 = await newPage(browser, { seed, viewport: { width: 412, height: 915 } });
  await abortNets(p2);
  await stubSearch(p2, { ...GOOGLE_PLACE, name: 'Been There BBQ', kind: 'Barbecue Restaurant' });
  await p2.goto(`${BASE}/app.html`, { waitUntil: 'load' });
  await p2.waitForTimeout(1200);
  await p2.evaluate(() => window.Cub.openAdd());
  await p2.waitForTimeout(300);
  await p2.fill('#quick-add-overlay .qa-input', 'Been There');
  await p2.waitForFunction(() => [...document.querySelectorAll('#quick-add-overlay .qa-sugg strong')]
    .some(s => s.textContent === 'Been There BBQ'), null, { timeout: 6000 }).catch(() => {});
  await p2.locator('#quick-add-overlay .qa-sugg', { hasText: 'Been There BBQ' }).click();
  await p2.waitForTimeout(300);
  await p2.click('#quick-add-overlay .qa-status[data-status="visited-before"]');
  await p2.waitForTimeout(200);
  check(await p2.evaluate(() => {
    const top = document.querySelector('#quick-add-overlay .qa-save-top');
    return !top.disabled && top.textContent.trim() === 'Save my visit';
  }), '(d) after tapping Went before, the top save is live for a visit');
  await p2.click('#quick-add-overlay .qa-save-top');
  await p2.waitForTimeout(500);
  check(await p2.evaluate(() => state.restaurants.some(r => r.name === 'Been There BBQ' && r.status === 'visited')),
    '(d) the top save files it as Been There');
  await p2.close();

  /* ── 3. Log it: the bar arrives with the confirmation ────────── */
  const p3 = await newPage(browser, { seed, viewport: { width: 412, height: 915 } });
  await p3.route(/overpass|nominatim|open-meteo|googleapis|firebase|gstatic|place-info|link-spot/, r => r.abort());
  await p3.goto(`${BASE}/app.html`, { waitUntil: 'load' });
  await p3.waitForTimeout(1200);
  await p3.evaluate(() => openJustAte());
  await p3.waitForTimeout(300);
  check(await vis('#just-ate-overlay')(p3), 'Log it form opens');
  check(!(await vis('#just-ate-save-top')(p3)), '(a) NO save bar at the top of Log it while searching');
  await p3.fill('#just-ate-place', 'Taco');
  await p3.waitForTimeout(300);
  check(!(await vis('#just-ate-save-top')(p3)), '(a) typing a name is not a confirmation - still no bar');
  // Confirming = tapping the place she ate at.
  await p3.click('#just-ate-places .ja-place[data-id="r1"]');
  await p3.waitForTimeout(250);
  check(await vis('#just-ate-save-top')(p3), '(b) the gold top save arrives the moment the place is picked');
  check(await p3.evaluate(() => {
    const b = document.getElementById('just-ate-save-top');
    const header = document.querySelector('#just-ate-overlay .modal-header');
    return b.classList.contains('btn-save-top') && header.contains(b)
      && getComputedStyle(header).position === 'sticky' && !b.disabled;
  }), '(b) it sits enabled in the sticky header at the top');
  await p3.evaluate(() => { document.querySelector('#just-ate-overlay .modal-card').scrollTop = 900; });
  await p3.waitForTimeout(250);
  const jaBox = await p3.locator('#just-ate-save-top').boundingBox();
  check(!!jaBox && jaBox.y >= 0 && jaBox.y < 220, '(e) the Log it top save stays pinned while the form scrolls');
  await p3.click('#just-ate-save-top');
  await p3.waitForTimeout(500);
  check(await p3.evaluate(() => document.getElementById('just-ate-overlay').classList.contains('hidden')),
    'one tap on the Log it top save closes the form');
  check(await p3.evaluate(() => (state.restaurants.find(r => r.id === 'r1')?.visits || []).length === 1),
    'the visit is logged on the picked place');
  await p3.close();

  /* ── 3b. Log it: confirming a typed new place works the same ─── */
  const p3b = await newPage(browser, { seed, viewport: { width: 412, height: 915 } });
  await p3b.route(/overpass|nominatim|open-meteo|googleapis|firebase|gstatic|place-info|link-spot/, r => r.abort());
  await p3b.goto(`${BASE}/app.html`, { waitUntil: 'load' });
  await p3b.waitForTimeout(1200);
  await p3b.evaluate(() => openJustAte());
  await p3b.waitForTimeout(300);
  await p3b.fill('#just-ate-place', 'Top Bar Ramen');
  await p3b.waitForSelector('#just-ate-places .ja-place-new', { timeout: 5000 }).catch(() => {});
  check(!(await vis('#just-ate-save-top')(p3b)), '(a) no bar before she confirms the typed name');
  await p3b.click('#just-ate-places .ja-place-new');
  await p3b.waitForTimeout(250);
  check(await p3b.evaluate(() => {
    const b = document.getElementById('just-ate-save-top');
    return b.getClientRects().length > 0 && !b.disabled;
  }), '(b) tapping "+ Use" the typed name brings the live top save');
  await p3b.click('#just-ate-save-top');
  await p3b.waitForTimeout(500);
  check(await p3b.evaluate(() => state.restaurants.some(r => r.name === 'Top Bar Ramen' && r.status === 'visited')),
    'the typed place lands as Been There from the top save');
  await p3b.close();

  /* ── 4. Full form: confirmed via its own suggestions ─────────── */
  const p4 = await newPage(browser, { seed, viewport: { width: 412, height: 915 } });
  await abortNets(p4);
  await stubSearch(p4, GOOGLE_PLACE);
  await p4.goto(`${BASE}/app.html`, { waitUntil: 'load' });
  await p4.waitForTimeout(1200);
  await p4.evaluate(() => openAddModal());
  await p4.waitForTimeout(300);
  await p4.fill('#form-name', 'Confirmed');
  await p4.waitForFunction(() => !!document.querySelector('#form-name-suggs .qa-sugg'), null, { timeout: 6000 }).catch(() => {});
  await p4.click('#form-name-suggs .qa-sugg');
  await p4.waitForTimeout(250);
  check(await p4.evaluate(() => document.getElementById('form-name').value === 'Confirmed Taqueria'
    && document.getElementById('form-address').value === '44 Palm Ln, Phoenix, AZ'),
    'confirming in the full form fills the place in');
  check(await p4.evaluate(() => {
    const b = document.getElementById('modal-save-btn-top');
    const radio = document.querySelector('input[name="form-status"][value="want-to-try"]');
    return b.getClientRects().length > 0 && !b.disabled && radio.checked;
  }), '(b) the full form top save is live after confirmation, status defaulted to Want to Try');
  await p4.click('#modal-save-btn-top');
  await p4.waitForTimeout(400);
  check(await p4.evaluate(() => state.restaurants.some(r => r.name === 'Confirmed Taqueria' && r.status === 'want-to-try')),
    '(c) one tap on the full form top save lands it as Want to Try');
  await p4.close();

  /* ── 5. Share flow: find, confirm, form opens with live save ─── */
  const p5 = await newPage(browser, { seed, viewport: { width: 412, height: 915 } });
  await abortNets(p5);
  const sharedPlace = { name: 'Shared Noodle House', address: '9 Broth St, Phoenix, AZ', lat: 33.51, lng: -112.06, rating: 4.8, website: '', type: 'restaurant' };
  await p5.route(/\/api\/link-spot/, r => r.fulfill({
    status: 200, contentType: 'application/json',
    body: JSON.stringify({ caption: '', guess: { name: sharedPlace.name, city: 'Phoenix', dish: '' }, places: [sharedPlace], error: '' }),
  }));
  await p5.goto(`${BASE}/app.html?text=${encodeURIComponent('https://www.tiktok.com/t/ZPNvGck7b/')}`, { waitUntil: 'load' });
  await p5.waitForFunction(() => !!document.querySelector('#quick-add-overlay .qa-sugg'), null, { timeout: 8000 }).catch(() => {});
  check(await p5.evaluate(() => !!document.querySelector('#quick-add-overlay .qa-sugg')), 'the shared post lands a suggestion to pick');
  check(!(await vis('#quick-add-overlay .qa-save-top')(p5)), '(a) no save bar while she checks the match');
  await p5.click('#quick-add-overlay .qa-sugg');
  await p5.waitForFunction(() => {
    const mo = document.getElementById('modal-overlay');
    return !!mo && !mo.classList.contains('hidden');
  }, null, { timeout: 8000 }).catch(() => {});
  await p5.waitForFunction(n => document.getElementById('form-name').value === n, sharedPlace.name, { timeout: 5000 }).catch(() => {});
  check((await p5.inputValue('#form-name')) === sharedPlace.name, 'confirming opens the form filled in with the shared place');
  check(await p5.evaluate(() => {
    const b = document.getElementById('modal-save-btn-top');
    const radio = document.querySelector('input[name="form-status"][value="want-to-try"]');
    return b.getClientRects().length > 0 && !b.disabled && radio.checked;
  }), '(b) the form opens with the live top save, Want to Try picked');
  await p5.click('#modal-save-btn-top');
  await p5.waitForTimeout(400);
  check(await p5.evaluate(() => state.restaurants.some(r => r.name === 'Shared Noodle House' && r.status === 'want-to-try')),
    '(c) one tap saves the shared place as Want to Try');
  await p5.close();

  /* ── 6. Place page preview: unchanged from v254 ──────────────── */
  const p6 = await newPage(browser, { seed, viewport: { width: 412, height: 915 } });
  await p6.route(/overpass|nominatim|open-meteo|googleapis|firebase|gstatic|place-info|link-spot/, r => r.abort());
  await p6.goto(`${BASE}/app.html`, { waitUntil: 'load' });
  await p6.waitForTimeout(1200);
  await p6.evaluate(() => window.openPlacePreview({
    name: 'Preview Bistro', cuisine: 'French', address: '1 Rue Test, Phoenix, AZ',
    lat: 33.45, lng: -112.07, googleRating: 4.5, googleReviews: 207, priceRange: 2,
  }));
  await p6.waitForTimeout(300);
  check(await vis('#detail-overlay')(p6), 'the place page opens for an unsaved place');
  check(await vis('#detail-save-top')(p6), 'the gold save sits at the top of the unsaved place page');
  await p6.click('#detail-save-top');
  await p6.waitForTimeout(500);
  check(await p6.evaluate(() => state.restaurants.some(r => r.name === 'Preview Bistro' && r.status === 'want-to-try')),
    'the place-page save lands the place as Want to Try');
  check(await p6.evaluate(() => {
    const b = document.getElementById('detail-save-top');
    return b.classList.contains('hidden') && !document.getElementById('detail-overlay').classList.contains('detail-preview');
  }), 'once saved, the page is the saved spot page and the save bar is gone');
  await p6.evaluate(() => openDetailModal('r1'));
  await p6.waitForTimeout(300);
  check(await p6.evaluate(() => {
    const b = document.getElementById('detail-save-top');
    return b.classList.contains('hidden') && !document.getElementById('detail-overlay').classList.contains('detail-preview');
  }), 'a saved spot page shows no save bar');
  await p6.close();

  await browser.close();
  finish('topsave-v255');
})().catch(e => { console.error('FATAL', e); process.exit(1); });
