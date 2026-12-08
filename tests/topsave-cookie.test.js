// ftb-v221: the Log It form gains a glowing top save (same submit as the
// footer button), and the Cub's share reader gets a cookie that is nibbled
// away while a shared post is being read, so the wait never looks frozen.
const { BASE, check, launch, newPage, finish } = require('./lib');

const formVis = p => p.evaluate(() => {
  const mo = document.getElementById('modal-overlay');
  return !!mo && !mo.classList.contains('hidden');
});
const cookieVisible = p => p.evaluate(() => [...document.querySelectorAll('.qa-cookie')]
  .some(el => el.getClientRects().length > 0 && getComputedStyle(el).visibility !== 'hidden'));
const abortNets = p => p.route(/overpass|nominatim|open-meteo|googleapis|firebase|gstatic/, r => r.abort());

(async () => {
  const browser = await launch();
  const seed = [{ id: 'r1', name: 'Taco Cafe', status: 'visited', tags: [], visits: [], dishes: [] }];

  /* ── 1. Top save on the plain add form ─────────────────────── */
  const p = await newPage(browser, { seed, viewport: { width: 412, height: 915 } });
  await abortNets(p);
  await p.goto(`${BASE}/app.html`, { waitUntil: 'load' });
  await p.waitForTimeout(1200);
  await p.evaluate(() => openAddModal());
  await p.waitForTimeout(300);
  check(await formVis(p), 'add form opens');
  check(await p.locator('#modal-save-btn-top').isVisible(), 'top save button is visible at the top of the form');
  check((await p.locator('#modal-save-btn-top').innerText()).trim() === 'Save Restaurant', 'top save mirrors the add-mode label');
  check(await p.evaluate(() => {
    const b = document.getElementById('modal-save-btn-top');
    const header = document.querySelector('#modal-overlay .modal-header');
    return header.contains(b) && getComputedStyle(header).position === 'sticky';
  }), 'top save lives in the sticky header');
  // ftb-v222: the button left the title row for its own full-width bar
  // under it (in the pill row it got lost among the form's other gold).
  check(await p.evaluate(() => {
    const b = document.getElementById('modal-save-btn-top');
    const row = document.querySelector('#modal-overlay .modal-header-row');
    const header = document.querySelector('#modal-overlay .modal-header');
    const br = b.getBoundingClientRect();
    const rr = row.getBoundingClientRect();
    return row.contains(document.getElementById('modal-title'))
      && !row.contains(b)
      && br.top >= rr.bottom - 1
      && b.clientWidth >= header.clientWidth - 60
      && b.clientHeight >= 48;
  }), 'top save is a full-width bar of its own under the title row');
  // It stays in reach while the form scrolls.
  await p.evaluate(() => { document.querySelector('#modal-overlay .modal-card').scrollTop = 1200; });
  await p.waitForTimeout(250);
  const box = await p.locator('#modal-save-btn-top').boundingBox();
  check(!!box && box.y >= 0 && box.y < 200, 'top save stays pinned while the form is scrolled');
  // A save through the top button lands identically to the footer button.
  await p.fill('#form-name', 'Top Save Diner');
  await p.click('#modal-save-btn-top');
  await p.waitForTimeout(400);
  check(!(await formVis(p)), 'saving from the top button closes the form');
  check(await p.evaluate(() => state.restaurants.some(r => r.name === 'Top Save Diner' && r.status === 'want-to-try')),
    'the top-button save lands the restaurant like a footer save');

  /* ── 2. Validation still surfaces from the top button ──────── */
  await p.evaluate(() => openAddModal());
  await p.waitForTimeout(300);
  const countBefore = await p.evaluate(() => state.restaurants.length);
  await p.click('#modal-save-btn-top');
  await p.waitForFunction(() => document.getElementById('toast-container')?.innerText.includes('Please enter a restaurant name'), null, { timeout: 4000 }).catch(() => {});
  check(await p.evaluate(() => document.getElementById('toast-container').innerText.includes('Please enter a restaurant name')),
    'an empty name from the top button raises the same name error');
  check(await formVis(p), 'the form stays open after the top-button validation error');
  check((await p.evaluate(() => state.restaurants.length)) === countBefore, 'nothing was saved on the validation error');
  await p.click('#modal-cancel-btn');
  await p.waitForTimeout(200);

  /* ── 3. Edit mode: label mirrors, save works ───────────────── */
  await p.evaluate(() => openEditModal('r1'));
  await p.waitForTimeout(300);
  check((await p.locator('#modal-save-btn-top').innerText()).trim() === 'Save Changes', 'top save mirrors the edit-mode label');
  await p.fill('#form-notes', 'edited from the top');
  await p.click('#modal-save-btn-top');
  await p.waitForTimeout(400);
  check(await p.evaluate(() => state.restaurants.find(r => r.id === 'r1')?.notes === 'edited from the top'),
    'an edit saved from the top button lands');
  await p.close();

  /* ── 4. Reduced motion: tracer rests, glow stays ───────────── */
  const prm = await newPage(browser, { seed });
  await abortNets(prm);
  await prm.emulateMedia({ reducedMotion: 'reduce' });
  await prm.goto(`${BASE}/app.html`, { waitUntil: 'load' });
  await prm.waitForTimeout(1000);
  await prm.evaluate(() => openAddModal());
  await prm.waitForTimeout(300);
  check(await prm.evaluate(() => {
    const b = document.getElementById('modal-save-btn-top');
    return getComputedStyle(b).animationName === 'none' && getComputedStyle(b, '::before').animationName === 'none'
      && getComputedStyle(b).boxShadow !== 'none';
  }), 'reduced motion stops the tracer but keeps the button and its glow');
  await prm.close();

  /* ── 5. Top save on the share-prefilled form ───────────────── */
  const site = 'https://www.salvatoresitalian.com/menu';
  const p2 = await newPage(browser, { seed });
  await abortNets(p2);
  await p2.goto(`${BASE}/app.html?text=${encodeURIComponent("Salvatore's Italian\n" + site)}`, { waitUntil: 'load' });
  await p2.waitForTimeout(1200);
  check(await formVis(p2), 'website share opens the form pre-filled');
  check(await p2.locator('#modal-save-btn-top').isVisible(), 'top save is there on the share-prefilled form');
  await p2.click('#modal-save-btn-top');
  await p2.waitForTimeout(400);
  check(await p2.evaluate(() => state.restaurants.some(r => r.name === "Salvatore's Italian")),
    'the shared place saves from the top button');
  await p2.close();

  /* ── 6. Cookie while a social post is being read ───────────── */
  const place = { name: 'La Tante DC 10 Restaurant', address: 'Airport Area, Accra, Ghana', lat: 5.6, lng: -0.17, rating: 4.2, website: '', type: 'restaurant' };
  const p3 = await newPage(browser, { seed });
  await abortNets(p3);
  await p3.route(/\/api\/link-spot/, async r => {
    await new Promise(done => setTimeout(done, 5000));
    await r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ caption: '', guess: { name: place.name, city: 'Accra', dish: '' }, places: [place], error: '' }) });
  });
  await p3.goto(`${BASE}/app.html?text=${encodeURIComponent('https://www.tiktok.com/t/ZPNnxhyQx/')}`, { waitUntil: 'load' });
  await p3.waitForFunction(() => !!document.querySelector('#quick-add-overlay .qa-cookie'), null, { timeout: 6000 }).catch(() => {});
  check(await cookieVisible(p3), 'the cookie shows while the post is being read');
  check(await p3.evaluate(() => document.querySelector('.qa-link-wait')?.innerText.includes('Nibbling a cookie')),
    'the wait line is the cookie line');
  // Bites land one by one while the read runs.
  const nibbled = await p3.waitForFunction(() => [...document.querySelectorAll('.qa-cookie .qa-bite')]
    .some(b => getComputedStyle(b).fillOpacity === '1'), null, { timeout: 4000 }).then(() => true).catch(() => false);
  check(nibbled, 'a bite appears on the cookie while waiting');
  // The name populates: the cookie is gone, not just hidden.
  await p3.waitForFunction(() => !!document.querySelector('#quick-add-overlay .qa-sugg'), null, { timeout: 9000 }).catch(() => {});
  check(await p3.evaluate(() => !!document.querySelector('#quick-add-overlay .qa-sugg')), 'the read lands a suggestion');
  check(await p3.evaluate(() => !document.querySelector('.qa-cookie')), 'the cookie is gone once the name populates');
  await p3.close();

  /* ── 7. Cookie clears when the read fails ──────────────────── */
  const p4 = await newPage(browser, { seed });
  await abortNets(p4);
  await p4.route(/\/api\/link-spot/, async r => {
    await new Promise(done => setTimeout(done, 1500));
    await r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ caption: '', guess: {}, places: [], error: '' }) });
  });
  await p4.goto(`${BASE}/app.html?text=${encodeURIComponent('https://www.tiktok.com/t/ZPNnxhyQx/')}`, { waitUntil: 'load' });
  await p4.waitForFunction(() => !!document.querySelector('#quick-add-overlay .qa-cookie'), null, { timeout: 6000 }).catch(() => {});
  check(await cookieVisible(p4), 'the cookie shows while the doomed read runs');
  // Failure falls back to the full form: no cookie left on screen.
  await p4.waitForFunction(() => {
    const mo = document.getElementById('modal-overlay');
    return !!mo && !mo.classList.contains('hidden');
  }, null, { timeout: 9000 }).catch(() => {});
  check(await formVis(p4), 'a failed read falls back to the form');
  check(!(await cookieVisible(p4)), 'no cookie is left on screen after the read fails');
  await p4.close();

  /* ── 8. Cookie clears when the user backs out mid-read ─────── */
  const p5 = await newPage(browser, { seed });
  await abortNets(p5);
  await p5.route(/\/api\/link-spot/, async r => {
    await new Promise(done => setTimeout(done, 6000));
    await r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ caption: '', guess: {}, places: [place], error: '' }) });
  });
  await p5.goto(`${BASE}/app.html?text=${encodeURIComponent('https://www.tiktok.com/t/ZPNnxhyQx/')}`, { waitUntil: 'load' });
  await p5.waitForFunction(() => !!document.querySelector('#quick-add-overlay .qa-cookie'), null, { timeout: 6000 }).catch(() => {});
  check(await cookieVisible(p5), 'the cookie shows before the user backs out');
  await p5.evaluate(() => window.Cub.close());
  await p5.waitForTimeout(300);
  check(!(await cookieVisible(p5)), 'backing out mid-read leaves no cookie on screen');
  await p5.close();

  /* ── 9. Share handoff: the form opens with NO "Found" popup ── */
  // ftb-v222: the floating "Found X / Filled in on your Want to Try list"
  // banner over the pre-filled form is gone - the filled fields confirm.
  const phoenixPlace = { name: 'Vic & Ola\'s', address: '20775 N Pima Rd, Scottsdale, AZ', lat: 33.502, lng: -111.926, rating: 4.6, website: '', type: 'restaurant' };
  const p6 = await newPage(browser, { seed });
  await abortNets(p6);
  await p6.route(/\/api\/link-spot/, async r => {
    await r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ caption: '', guess: { name: phoenixPlace.name, city: 'Scottsdale', dish: '' }, places: [phoenixPlace], error: '' }) });
  });
  await p6.goto(`${BASE}/app.html?text=${encodeURIComponent('https://www.tiktok.com/t/ZPNvGck7b/')}`, { waitUntil: 'load' });
  await p6.waitForFunction(() => !!document.querySelector('#quick-add-overlay .qa-sugg'), null, { timeout: 8000 }).catch(() => {});
  check(await p6.evaluate(() => !!document.querySelector('#quick-add-overlay .qa-sugg')), 'the shared post lands a suggestion to pick');
  await p6.click('#quick-add-overlay .qa-sugg');
  await p6.waitForFunction(() => {
    const mo = document.getElementById('modal-overlay');
    return !!mo && !mo.classList.contains('hidden');
  }, null, { timeout: 8000 }).catch(() => {});
  check(await formVis(p6), 'picking the shared place opens the pre-filled form');
  // The prefill lands a beat after the form opens; wait for it.
  await p6.waitForFunction(n => document.getElementById('form-name').value === n, phoenixPlace.name, { timeout: 5000 }).catch(() => {});
  check((await p6.inputValue('#form-name')) === phoenixPlace.name, 'the form is filled in with the shared place');
  await p6.waitForTimeout(600);
  check(await p6.evaluate(() => {
    const t = document.getElementById('toast-container')?.innerText || '';
    return !t.includes('Found ') && !t.includes('Filled in on your Want to Try list');
  }), 'no "Found" popup floats over the pre-filled form');
  await p6.close();

  await browser.close();
  finish('topsave-cookie');
})().catch(e => { console.error('FATAL', e); process.exit(1); });
