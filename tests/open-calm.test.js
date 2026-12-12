// ftb-v256 - Connie, 2026-12-12, three complaints in one hour:
//   1. "pretty glitchy when it first opens and too much pop up things still"
//   2. "I logged a place but it didn't offer for me to share!!!"
//   3. "Hitting back on FTB in Android still exits the app"
//   + her screenshot ask: a Share button on the place detail.
// This suite pins the v256 fixes:
//   - a boot veil covers the half-built first paint and lifts after the
//     first full render; the header cannot change height afterwards.
//   - nothing unbidden shows during the 4s open-settle window; the badge
//     celebration takes the calm slot like everything else; at most one
//     unbidden surface is up at a time.
//   - an update found at open never reloads inside the first 30s.
//   - every save (Cub quick add AND the full form) offers Share on its
//     success toast, and tapping it opens the system share sheet with
//     honest text: Been There 4+ = recommendation, Want to Try = a want.
//   - the place detail carries a plain Share button with the same text.
//   - Back covers the fullscreen surfaces v255 missed (lists panel,
//     onboarding, add-choice, profile setup), not just .modal-overlay.
const fs = require('fs');
const path = require('path');
const { BASE, ROOT, check, launch, newPage, finish } = require('./lib');

const abortNets = p => p.route(/overpass|nominatim|open-meteo|googleapis|firebase|gstatic/, r => r.abort());
const stubSearch = (p, place) => p.route(/\/api\/place-info/, r => r.fulfill({
  status: 200, contentType: 'application/json',
  body: JSON.stringify({ places: [place] }),
}));
const shareStub = p => p.context().addInitScript(() => {
  window.__shares = [];
  Object.defineProperty(navigator, 'share', {
    configurable: true,
    value: d => { window.__shares.push({ title: d.title || '', text: d.text || '' }); return Promise.resolve(); },
  });
});
// Records show/hide transitions (performance.now ms) for the unbidden surfaces.
const showRecorder = p => p.context().addInitScript(() => {
  window.__shows = { celebration: [], proximity: [] };
  const watch = (id, key) => {
    setInterval(() => {
      const el = document.getElementById(id);
      if (!el) return;
      const vis = !el.classList.contains('hidden');
      const arr = window.__shows[key];
      const open = arr.length > 0 && arr[arr.length - 1].open;
      if (vis && !open) arr.push({ t: Math.round(performance.now()), open: true });
      if (!vis && open) arr.push({ t: Math.round(performance.now()), open: false });
    }, 150);
  };
  watch('celebration-banner', 'celebration');
  watch('proximity-alert', 'proximity');
});

const VISITED = [
  { id: 'v1', name: 'Pizzeria Bianco', cuisine: 'Pizza', status: 'visited', myRating: 5, lat: 33.4484, lng: -112.074, priceRange: 2, tags: [], dateAdded: '2026-09-02', dateVisited: '2026-11-30', notes: 'The margherita is perfect every time.', dishes: [{ id: 'a', name: 'Margherita', verdict: 'again', rating: 5 }], visits: [{ date: '2026-11-30', rating: 5 }] },
  { id: 'v2', name: 'Tacos Chiwas', cuisine: 'Mexican', status: 'visited', myRating: 4, lat: 33.5099, lng: -112.0464, priceRange: 1, tags: [], dateAdded: '2026-09-03', dateVisited: '2026-11-28', dishes: [], visits: [{ date: '2026-11-28', rating: 4 }] },
];
const NEAR_WANT = { id: 'w1', name: 'Bacanora', cuisine: 'Mexican', status: 'want-to-try', myRating: 0, lat: 33.4942, lng: -111.9261, priceRange: 2, tags: [], dateAdded: '2026-12-01', dishes: [{ id: 'c', name: 'Birria quesatacos', verdict: 'want', rating: 0 }], visits: [] };

(async () => {
  const browser = await launch();

  /* ── 1. Calm open: settle gate, one unbidden surface, veil ──── */
  {
    const p = await newPage(browser, { seed: [...VISITED, NEAR_WANT], settings: { locationEnabled: true } });
    await abortNets(p);
    await showRecorder(p);
    await p.goto(`${BASE}/app.html`);
    // The veil lifts after the first full render (or removes itself).
    await p.waitForFunction(() => !document.getElementById('boot-veil'), null, { timeout: 9000 }).catch(() => {});
    check(await p.evaluate(() => !document.getElementById('boot-veil')), 'boot veil lifts after the first render (the app is never trapped behind it)');
    const headerH1 = await p.evaluate(() => Math.round(document.querySelector('.app-header').getBoundingClientRect().height));
    await p.waitForTimeout(12000);
    const headerH2 = await p.evaluate(() => Math.round(document.querySelector('.app-header').getBoundingClientRect().height));
    check(headerH1 === headerH2, `header height is the same right after open and 12s later (${headerH1}px vs ${headerH2}px) - no late jump`);
    const shows = await p.evaluate(() => window.__shows);
    const openAt = await p.evaluate(() => window._ftbOpenAt ? performance.now() - (Date.now() - window._ftbOpenAt) : 0);
    const cel = shows.celebration.find(s => s.open);
    check(!!cel, 'the pending badge celebration does arrive (it is delayed, not swallowed)');
    if (cel) check(cel.t >= openAt + 3900, `celebration waits for the settle window (showed ${Math.round(cel.t - openAt)}ms after open)`);
    // One at a time: celebration and proximity intervals never overlap.
    const intervals = key => {
      const out = []; let start = null;
      for (const s of shows[key]) { if (s.open) start = s.t; else if (start !== null) { out.push([start, s.t]); start = null; } }
      if (start !== null) out.push([start, 1e9]);
      return out;
    };
    const overlap = intervals('celebration').some(([a, b]) => intervals('proximity').some(([c, d]) => a < d && c < b));
    check(!overlap, 'celebration and proximity alert are never on screen together');
    const prox = shows.proximity.find(s => s.open);
    if (prox) check(prox.t >= openAt + 3900, `proximity alert also waits out the opening seconds (showed ${Math.round(prox.t - openAt)}ms after open)`);
    check(p.errors.length === 0, `no page errors (${p.errors.slice(0, 2).join(' | ')})`);
    await p.close();
  }

  /* ── 2. An update at open does not reload the screen away ───── */
  {
    const p = await newPage(browser, { seed: VISITED });
    const swBody = fs.readFileSync(path.join(ROOT, 'sw.js'), 'utf8').replace(/ftb-v\d+/, 'ftb-v999');
    await p.route(/\/sw\.js\?v=/, r => r.fulfill({ status: 200, contentType: 'text/javascript', body: swBody }));
    let navs = 0;
    p.on('framenavigated', f => { if (f === p.mainFrame()) navs++; });
    await p.goto(`${BASE}/app.html`);
    await p.waitForTimeout(12000);
    check(navs === 1, `a newer build found at open does not reload inside the opening stretch (navigations: ${navs})`);
    await p.close();
  }

  /* ── 3. Cub quick-add save offers Share, every time ─────────── */
  {
    const p = await newPage(browser, { seed: VISITED });
    await abortNets(p);
    await stubSearch(p, { name: 'Share Test Taqueria', address: '44 Palm Ln, Phoenix, AZ', lat: 33.5, lng: -112.07, rating: 4.7, reviews: 512, priceLevel: 2, kind: 'Mexican Restaurant' });
    await shareStub(p);
    await p.goto(`${BASE}/app.html`);
    await p.waitForTimeout(1500);
    await p.evaluate(() => window.Cub.openAdd());
    await p.waitForTimeout(400);
    await p.fill('#quick-add-overlay .qa-input', 'Share Test');
    await p.waitForFunction(() => [...document.querySelectorAll('#quick-add-overlay .qa-sugg strong')]
      .some(s => s.textContent === 'Share Test Taqueria'), null, { timeout: 8000 }).catch(() => {});
    await p.locator('#quick-add-overlay .qa-sugg', { hasText: 'Share Test Taqueria' }).click();
    await p.waitForTimeout(300);
    await p.click('#quick-add-overlay .qa-save-top');
    await p.waitForTimeout(600);
    check(await p.evaluate(() => state.restaurants.some(r => r.name === 'Share Test Taqueria')), 'quick add saved the place');
    const shareBtn = p.locator('.cub-say-act', { hasText: 'Share' }).first();
    // The save toast can sit behind other Cub sayings in the queue;
    // give the queue time to reach it.
    await p.waitForFunction(() => [...document.querySelectorAll('.cub-say-act')].some(b => b.textContent.trim() === 'Share'), null, { timeout: 30000 }).catch(() => {});
    check(await shareBtn.count() > 0, 'the quick-add success toast carries a Share action');
    if (await shareBtn.count()) {
      // The toast animates and auto-dismisses; click it in the DOM
      // rather than chasing it with a stability-checked tap.
      await p.evaluate(() => [...document.querySelectorAll('.cub-say-act')].find(b => b.textContent.trim() === 'Share')?.click());
      await p.waitForTimeout(400);
      const shares = await p.evaluate(() => window.__shares);
      check(shares.length === 1 && /Share Test Taqueria/.test(shares[0].text) && /want to try/i.test(shares[0].text),
        `tapping it opens the share sheet with the want-to-try text (${shares[0] ? shares[0].text.split('\n')[0] : 'no share'})`);
    }
    await p.close();
  }

  /* ── 4. Full form save offers Share too ─────────────────────── */
  {
    const p = await newPage(browser, { seed: VISITED });
    await abortNets(p);
    await shareStub(p);
    await p.goto(`${BASE}/app.html`);
    await p.waitForTimeout(1500);
    await p.evaluate(() => openAddModal());
    await p.waitForTimeout(400);
    await p.fill('#form-name', 'Form Saved Pho');
    await p.evaluate(() => document.getElementById('restaurant-form').requestSubmit());
    await p.waitForTimeout(600);
    check(await p.evaluate(() => state.restaurants.some(r => r.name === 'Form Saved Pho')), 'the full form saved the place');
    const shareBtn = p.locator('.cub-say-act', { hasText: 'Share' }).first();
    await p.waitForFunction(() => [...document.querySelectorAll('.cub-say-act')].some(b => b.textContent.trim() === 'Share'), null, { timeout: 30000 }).catch(() => {});
    check(await shareBtn.count() > 0, 'the form success toast carries a Share action');
    if (await shareBtn.count()) {
      await p.evaluate(() => [...document.querySelectorAll('.cub-say-act')].find(b => b.textContent.trim() === 'Share')?.click());
      await p.waitForTimeout(400);
      const shares = await p.evaluate(() => window.__shares);
      check(shares.length === 1 && /Form Saved Pho/.test(shares[0].text), 'tapping it opens the share sheet with the new place');
    }
    await p.close();
  }

  /* ── 5. Detail Share button, honest on both lists ───────────── */
  {
    const p = await newPage(browser, { seed: [...VISITED, NEAR_WANT] });
    await abortNets(p);
    await shareStub(p);
    await p.goto(`${BASE}/app.html`);
    await p.waitForTimeout(1500);
    await p.evaluate(() => openDetailModal('v1'));
    await p.waitForTimeout(400);
    check(await p.locator('#detail-share-place-btn').isVisible(), 'Been There detail has a Share button in the action row');
    await p.click('#detail-share-place-btn');
    await p.waitForTimeout(400);
    let shares = await p.evaluate(() => window.__shares);
    check(shares.length === 1 && /^I recommend Pizzeria Bianco/.test(shares[0].text) && /★★★★★/.test(shares[0].text) && /margherita/i.test(shares[0].text),
      `a loved Been There place shares as a recommendation with rating and note (${shares[0] ? shares[0].text.split('\n')[0] : 'no share'})`);
    await p.evaluate(() => closeDetailModal());
    await p.waitForTimeout(300);
    await p.evaluate(() => openDetailModal('w1'));
    await p.waitForTimeout(400);
    check(await p.locator('#detail-share-place-btn').isVisible(), 'Want to Try detail has the Share button too');
    await p.click('#detail-share-place-btn');
    await p.waitForTimeout(400);
    shares = await p.evaluate(() => window.__shares);
    check(shares.length === 2 && /^I want to try Bacanora/.test(shares[1].text) && !/recommend/i.test(shares[1].text),
      `a Want to Try place shares as a want, never a recommendation (${shares[1] ? shares[1].text.split('\n')[0] : 'no share'})`);
    check(shares.every(s => /feed-the-bear\.com/.test(s.text) || /127\.0\.0\.1/.test(s.text) || /My Feed The Bear cave:/.test(s.text)), 'shares carry her cave link line');
    await p.close();
  }

  /* ── 6. Back walks the surfaces v255 missed ─────────────────── */
  {
    const p = await newPage(browser, { seed: [...VISITED, NEAR_WANT] });
    await abortNets(p);
    await p.goto(`${BASE}/app.html`);
    await p.waitForTimeout(2000);
    const back = async () => { await p.evaluate(() => history.back()); await p.waitForTimeout(450); };
    const onApp = () => /app\.html/.test(p.url());

    // Lists panel (slides on .open, no .hidden, no .modal-overlay).
    // The header button is icon-only and can be visibility-hidden at
    // phone width, so fire the app's own click handler in the DOM.
    await p.evaluate(() => document.getElementById('collections-btn').click());
    await p.waitForTimeout(400);
    check(await p.evaluate(() => document.getElementById('collections-panel').classList.contains('open')), 'lists panel opens');
    await back();
    check(onApp() && await p.evaluate(() => !document.getElementById('collections-panel').classList.contains('open')), 'Back closes the lists panel instead of leaving the app');

    // Onboarding overlay (fullscreen, not a .modal-overlay)
    await p.evaluate(() => document.getElementById('onboarding-overlay').classList.remove('hidden'));
    await p.waitForTimeout(500);
    await back();
    check(onApp() && await p.evaluate(() => document.getElementById('onboarding-overlay').classList.contains('hidden')), 'Back closes onboarding instead of leaving the app');

    // Add-choice sheet (built on the fly, removed on close)
    await p.evaluate(() => openAddChoice());
    await p.waitForTimeout(400);
    check(await p.evaluate(() => !!document.getElementById('add-choice')), 'add-choice sheet opens');
    await back();
    check(onApp() && await p.evaluate(() => !document.getElementById('add-choice')), 'Back closes the add-choice sheet instead of leaving the app');

    // Profile setup (first-run fullscreen)
    await p.evaluate(() => document.getElementById('profile-setup-overlay').classList.remove('hidden'));
    await p.waitForTimeout(500);
    await back();
    check(onApp() && await p.evaluate(() => document.getElementById('profile-setup-overlay').classList.contains('hidden')), 'Back closes profile setup instead of leaving the app');

    check(await p.evaluate(() => BackNav.depth()) === 0, 'back at Home with nothing open, no Back steps are left over');
    check(p.errors.length === 0, `no page errors (${p.errors.slice(0, 2).join(' | ')})`);
    await p.close();
  }

  /* ── 7. Just Ate names the place you are at, already picked ── */
  {
    const HERE = { id: 'h1', name: 'Here Cafe', cuisine: 'Cafe', status: 'visited', myRating: 4, lat: 33.4942, lng: -111.9261, priceRange: 1, tags: [], dateAdded: '2026-11-01', dateVisited: '2026-11-20', dishes: [], visits: [{ date: '2026-11-20', rating: 4 }] };
    const FAR = { id: 'h2', name: 'Far Away Diner', cuisine: 'American', status: 'visited', myRating: 3, lat: 34.5, lng: -112.5, priceRange: 1, tags: [], dateAdded: '2026-10-01', dateVisited: '2026-10-02', dishes: [], visits: [{ date: '2026-10-02', rating: 3 }] };
    const p = await newPage(browser, { seed: [HERE, FAR], settings: { locationEnabled: true } });
    await abortNets(p);
    await p.goto(`${BASE}/app.html`);
    await p.waitForFunction(() => Number.isFinite(state.userLat), null, { timeout: 9000 }).catch(() => {});
    await p.evaluate(() => openJustAte());
    await p.waitForTimeout(600);
    check(await p.locator('#just-ate-here').isVisible(), 'the You are here strip shows on the Just Ate card');
    check(/Here Cafe/.test(await p.locator('#just-ate-here-name').innerText()), 'it names the place it found where you are');
    check((await p.inputValue('#just-ate-place')) === 'Here Cafe', 'the found place is already picked in the field');
    const topSave = await p.evaluate(() => {
      const b = document.getElementById('just-ate-save-top');
      return { hidden: b.classList.contains('hidden'), disabled: b.disabled, marginTop: getComputedStyle(b).marginTop };
    });
    check(!topSave.hidden && !topSave.disabled, 'Log it is live on arrival, no typing or tapping around first');
    check(topSave.marginTop === '6px', `the Log it bar sits a little lower on the card (margin-top ${topSave.marginTop})`);
    await p.click('#just-ate-save-top');
    await p.waitForTimeout(600);
    check(await p.evaluate(() => (state.restaurants.find(r => r.id === 'h1')?.visits || []).length === 2), 'one tap on Log it logs the visit at the picked place');
    // Change hands the pick back.
    await p.evaluate(() => openJustAte());
    await p.waitForTimeout(500);
    await p.click('#just-ate-here-change');
    await p.waitForTimeout(300);
    check(await p.evaluate(() => document.getElementById('just-ate-here').classList.contains('hidden')
      && document.getElementById('just-ate-place').value === ''
      && document.getElementById('just-ate-save-top').classList.contains('hidden')), 'Change clears the pick and hides the strip');
    await p.close();
  }

  /* ── 8. Search inside each list ─────────────────────────────── */
  {
    const seed = [
      { id: 'v1', name: 'Pizzeria Bianco', cuisine: 'Pizza', status: 'visited', myRating: 5, tags: [], dateAdded: '2026-09-02', notes: '', dishes: [{ id: 'a', name: 'Margherita', verdict: 'again', rating: 5 }], visits: [] },
      { id: 'v2', name: 'Tacos Chiwas', cuisine: 'Mexican', status: 'visited', myRating: 4, tags: [], dateAdded: '2026-09-03', notes: 'cash only, tiny room', dishes: [], visits: [] },
      { id: 'w1', name: 'Bacanora', cuisine: 'Mexican', status: 'want-to-try', myRating: 0, tags: [], dateAdded: '2026-12-01', notes: '', dishes: [{ id: 'c', name: 'Birria quesatacos', verdict: 'want', rating: 0 }], visits: [] },
      { id: 'w2', name: 'Nobu', cuisine: 'Japanese', status: 'want-to-try', myRating: 0, tags: [], dateAdded: '2026-12-02', notes: '', dishes: [], visits: [] },
    ];
    const p = await newPage(browser, { seed });
    await abortNets(p);
    await p.goto(`${BASE}/app.html`);
    await p.waitForTimeout(1500);
    const cards = () => p.$$eval('#restaurant-grid .restaurant-card[data-id]', els => els.filter(e => e.offsetHeight).map(e => e.dataset.id));
    await p.evaluate(() => setView('visited'));
    await p.waitForTimeout(400);
    check(await p.locator('#list-search-input').isVisible(), 'Been There has a search field in its list header');
    check((await cards()).length === 2, 'Been There starts with the full list');
    await p.fill('#list-search-input', 'pizza');
    await p.waitForTimeout(400);
    check(JSON.stringify(await cards()) === '["v1"]', 'typing narrows Been There to the name match');
    check(/1 of 2 spots match "pizza"/.test(await p.locator('#list-search-count').innerText()), 'the count line agrees with the filtered cards');
    await p.fill('#list-search-input', 'margherita');
    await p.waitForTimeout(400);
    check(JSON.stringify(await cards()) === '["v1"]', 'a dish name finds its place in the list');
    await p.fill('#list-search-input', 'cash only');
    await p.waitForTimeout(400);
    check(JSON.stringify(await cards()) === '["v2"]', 'a note finds its place in the list');
    await p.click('#list-search-clear');
    await p.waitForTimeout(400);
    check((await cards()).length === 2 && await p.locator('#list-search-count').isHidden(), 'Clear restores the full list and hides the count');
    await p.evaluate(() => setView('want-to-try'));
    await p.waitForTimeout(400);
    check((await p.inputValue('#list-search-input')) === '', 'switching lists starts the new list unfiltered');
    await p.fill('#list-search-input', 'birria');
    await p.waitForTimeout(400);
    check(JSON.stringify(await cards()) === '["w1"]', 'Want to Try narrows by dish too');
    check(/1 of 2 spots match "birria"/.test(await p.locator('#list-search-count').innerText()), 'the Want to Try count line agrees');
    await p.fill('#list-search-input', 'zzzz');
    await p.waitForTimeout(400);
    check((await cards()).length === 0 && await p.locator('#no-results').isVisible()
      && /0 of 2 spots match "zzzz"/.test(await p.locator('#list-search-count').innerText()), 'no matches says so, with an honest zero count');
    check(await p.evaluate(() => state.filter.search === '' && state.listSearch === 'zzzz'), 'the list search never touches the global search state');
    check(p.errors.length === 0, `no page errors (${p.errors.slice(0, 2).join(' | ')})`);
    await p.close();
  }

  await browser.close();
  finish('open-calm');
})();
