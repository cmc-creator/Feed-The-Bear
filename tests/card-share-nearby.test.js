// ftb-v257 - three of Connie's same-day reports:
//   Item 2: the expanded place card (Open / Directions / Website / Edit /
//     Delete) had NO Share button - sharePlace was only on the detail
//     modal and the save toasts. The card action row now carries Share
//     in both lists, with the same honest voice (a Want to Try place
//     shares as a want, never a recommendation).
//   Item 3: tapping the body of a nearby (not saved) search card ejected
//     her to Google Maps. The card body now opens the place INSIDE the
//     app (place preview for unsaved, detail modal for saved); Google
//     opens only from the explicit Directions / Find menu controls.
//   Item 5: "I'm tapping been there and getting my last search instead."
//     Choosing a list (stats bar, nav, tabs) now clears an active home
//     search first via clearSearch(), so the chosen list is what renders
//     - no search summary or Nearby matches left on top of it.
const { BASE, check, launch, newPage, closeAllDialogs, finish } = require('./lib');

const abortNets = p => p.route(/overpass|nominatim|open-meteo|googleapis|firebase|gstatic/, r => r.abort());
const shareStub = p => p.context().addInitScript(() => {
  window.__shares = [];
  Object.defineProperty(navigator, 'share', {
    configurable: true,
    value: d => { window.__shares.push({ title: d.title || '', text: d.text || '' }); return Promise.resolve(); },
  });
});

const VISITED = { id: 'v1', name: 'Pizzeria Bianco', cuisine: 'Pizza', status: 'visited', myRating: 5, lat: 33.4484, lng: -112.074, priceRange: 2, tags: [], dateAdded: '2026-09-02', dateVisited: '2026-11-30', notes: 'The margherita is perfect every time.', dishes: [], visits: [{ date: '2026-11-30', rating: 5 }] };
const WANT = { id: 'w1', name: 'Bacanora', cuisine: 'Mexican', status: 'want-to-try', myRating: 0, lat: 33.4942, lng: -111.9261, priceRange: 2, tags: [], dateAdded: '2026-12-01', dishes: [], visits: [] };

(async () => {
  const browser = await launch();
  try {
    /* ── Item 2: Share on the place card, both lists ──────────── */
    {
      const p = await newPage(browser, { seed: [VISITED, WANT] });
      await abortNets(p);
      await shareStub(p);
      await p.goto(`${BASE}/app.html`);
      await p.waitForTimeout(1200);
      await closeAllDialogs(p);

      await p.evaluate(() => setView('visited'));
      const visitedCard = p.locator('.restaurant-card[data-id="v1"]');
      check(await visitedCard.locator('[data-action="share"]').isVisible(), 'Been There card has a Share button in the action row');
      await visitedCard.locator('[data-action="share"]').click();
      await p.waitForTimeout(350);
      let shares = await p.evaluate(() => window.__shares);
      check(shares.length === 1 && /^I recommend Pizzeria Bianco/.test(shares[0].text),
        `card Share fires sharePlace with recommendation voice (${shares[0] ? shares[0].text.split('\n')[0] : 'no share'})`);
      check(await p.locator('#detail-overlay').isHidden(), 'card Share click does not also open the detail screen');

      await p.evaluate(() => setView('want-to-try'));
      const wantCard = p.locator('.restaurant-card[data-id="w1"]');
      check(await wantCard.locator('[data-action="share"]').isVisible(), 'Want to Try card has a Share button in the action row');
      await wantCard.locator('[data-action="share"]').click();
      await p.waitForTimeout(350);
      shares = await p.evaluate(() => window.__shares);
      check(shares.length === 2 && /^I want to try Bacanora/.test(shares[1].text) && !/recommend/i.test(shares[1].text),
        `Want to Try card Share reads as a want, never a recommendation (${shares[1] ? shares[1].text.split('\n')[0] : 'no share'})`);

      // The detail modal keeps its own Share button beside Directions.
      await p.evaluate(() => openDetailModal('v1'));
      await p.waitForTimeout(300);
      check(await p.locator('#detail-share-place-btn').isVisible(), 'detail modal still renders its Share button');
      await p.click('#detail-share-place-btn');
      await p.waitForTimeout(350);
      shares = await p.evaluate(() => window.__shares);
      check(shares.length === 3 && /^I recommend Pizzeria Bianco/.test(shares[2].text), 'detail Share button still fires sharePlace');
      // One filtered error: clicking detail Share on the PRISTINE v256
      // build throws the same localStorage SecurityError in this harness
      // (verified against a restored v256 copy) - pre-existing, not ours.
      const realErrors = p.errors.filter(e => !/localStorage.*Access is denied/.test(e));
      check(!realErrors.length, `card share paths have no new uncaught errors (${realErrors.join(' | ')})`);
      await p.context().close();
    }

    /* ── Item 3: nearby card body stays inside the app ────────── */
    {
      const p = await newPage(browser, { seed: [
        { id: 'saved', name: 'Ramen Tatsu', cuisine: 'Japanese', status: 'want-to-try', tags: [], visits: [], dishes: [] },
      ] });
      await abortNets(p);
      await p.goto(`${BASE}/app.html`);
      await p.waitForTimeout(1200);
      await closeAllDialogs(p);
      await p.evaluate(() => {
        window.__opened = [];
        window.open = url => { window.__opened.push(String(url)); return null; };
        state.userLat = 33.63; state.userLng = -112.37;
        setNearbyCards([
          { key: 'twisted', name: 'Twisted Sugar', cuisine: 'Dessert', amenity: 'restaurant', address: '14455 W Bell Rd, Surprise', lat: 33.638, lon: -112.361, distMeters: 900, isSaved: false },
          { key: 'ramen', name: 'Ramen Tatsu', cuisine: 'Japanese', amenity: 'restaurant', address: '102 Main Street', lat: 33.6305, lon: -112.3695, distMeters: 120, isSaved: true, restaurantId: 'saved' },
        ]);
      });
      await p.waitForTimeout(300);

      // Home nearby card, unsaved: body tap opens the in-app preview.
      const homeCard = p.locator('#nearby-home-list .nearby-home-card[data-nearby-key="twisted"]');
      check(await homeCard.count() === 1, 'home nearby card renders');
      await homeCard.locator('.nearby-home-card-name').click();
      await p.waitForTimeout(400);
      check(await p.evaluate(() => window.__opened.length === 0), 'body tap does NOT open Google Maps (no window.open at all)');
      check(await p.locator('#detail-overlay').isVisible()
        && await p.evaluate(() => document.getElementById('detail-overlay').classList.contains('detail-preview')),
        'body tap opens the in-app place preview');
      check((await p.locator('#detail-name').innerText()) === 'Twisted Sugar', 'preview shows the tapped place');
      check(await p.locator('#detail-save-top').isVisible(), 'preview offers Save');
      check(await p.locator('#detail-preview-actions').isVisible()
        && await p.locator('#detail-preview-directions').isVisible()
        && await p.locator('#detail-preview-menu').isVisible(), 'preview offers Directions and Find menu');

      // Only the explicit controls may open Google.
      await p.click('#detail-preview-directions');
      await p.waitForTimeout(200);
      check(await p.evaluate(() => window.__opened.length === 1 && /google\.com\/maps\/dir/.test(window.__opened[0])),
        'explicit Directions opens Google directions');
      await p.click('#detail-preview-menu');
      await p.waitForTimeout(200);
      check(await p.evaluate(() => window.__opened.length === 2 && /google\.com\/search/.test(window.__opened[1]) && /menu/i.test(decodeURIComponent(window.__opened[1]))),
        'explicit Find menu opens the menu search');
      await p.evaluate(() => closeDetailModal());
      await p.waitForTimeout(300);

      // Home nearby card, saved: body tap opens the saved detail modal.
      const savedCard = p.locator('#nearby-home-list .nearby-home-card[data-nearby-key="ramen"]');
      await savedCard.locator('.nearby-home-card-name').click();
      await p.waitForTimeout(400);
      check(await p.locator('#detail-overlay').isVisible()
        && await p.evaluate(() => !document.getElementById('detail-overlay').classList.contains('detail-preview')),
        'saved nearby card body tap opens its detail modal, not a preview');
      check((await p.locator('#detail-name').innerText()) === 'Ramen Tatsu', 'saved detail shows the tapped place');
      check(await p.evaluate(() => window.__opened.length === 2), 'saved card body tap opens nothing external');
      await p.evaluate(() => closeDetailModal());
      await p.waitForTimeout(300);

      // Connie's exact surface: the main search's "Nearby matches · not saved".
      await p.fill('#search-input', 'Twisted');
      await p.waitForTimeout(900);
      const searchCard = p.locator('#search-nearby-results .nearby-home-card[data-nearby-key="twisted"]');
      check(await searchCard.count() === 1, 'search shows the unsaved nearby match');
      await searchCard.locator('.nearby-home-card-name').click();
      await p.waitForTimeout(400);
      check(await p.evaluate(() => window.__opened.length === 2), 'search card body tap does NOT eject to Google Maps');
      check(await p.locator('#detail-overlay').isVisible()
        && await p.evaluate(() => document.getElementById('detail-overlay').classList.contains('detail-preview'))
        && (await p.locator('#detail-name').innerText()) === 'Twisted Sugar',
        'search card body tap opens the in-app preview');
      check(!p.errors.length, `nearby card paths have no uncaught errors (${p.errors.join(' | ')})`);
      await p.context().close();
    }

    /* ── Item 5: choosing a list clears an active search ──────── */
    {
      const p = await newPage(browser, { seed: [VISITED, WANT] });
      await abortNets(p);
      await p.goto(`${BASE}/app.html`);
      await p.waitForTimeout(1200);
      await closeAllDialogs(p);
      await p.evaluate(() => {
        state.userLat = 33.63; state.userLng = -112.37;
        setNearbyCards([
          { key: 'twisted', name: 'Twisted Sugar', cuisine: 'Dessert', amenity: 'restaurant', address: '14455 W Bell Rd, Surprise', lat: 33.638, lon: -112.361, distMeters: 900, isSaved: false },
        ]);
      });

      const assertSearchCleared = async (view, cardId, label) => {
        check(await p.evaluate(() => document.getElementById('search-input').value) === '', `${label}: search box is empty`);
        check(await p.evaluate(() => state.filter.search) === '', `${label}: search state is cleared`);
        check(await p.locator('#search-summary').count() === 0, `${label}: search summary is gone`);
        check(await p.locator('#search-nearby-results').count() === 0, `${label}: Nearby matches section is gone`);
        check(await p.evaluate(() => state.currentView) === view, `${label}: the ${view} view is active`);
        check(await p.locator(`.restaurant-card[data-id="${cardId}"]`).count() === 1, `${label}: the chosen list is what renders`);
      };

      // Search first, exactly like Connie: results + summary + nearby on top.
      await p.fill('#search-input', 'Twisted');
      await p.waitForTimeout(900);
      check(await p.locator('#search-summary').count() === 1 && await p.locator('#search-nearby-results').count() === 1,
        'search renders its summary and Nearby matches before the tap');
      await p.click('.stat-item[data-view-filter="visited"]');
      await p.waitForTimeout(400);
      await assertSearchCleared('visited', 'v1', 'Been There stat tap');

      // Same for Want To Try, starting from a fresh search on Home.
      await p.evaluate(() => setView('all'));
      await p.fill('#search-input', 'Bacanora');
      await p.waitForTimeout(900);
      check(await p.evaluate(() => state.filter.search) === 'Bacanora', 'second search is active before the tap');
      await p.click('.stat-item[data-view-filter="want-to-try"]');
      await p.waitForTimeout(400);
      await assertSearchCleared('want-to-try', 'w1', 'Want To Try stat tap');

      const realErrors = p.errors.filter(e => !/localStorage.*Access is denied/.test(e));
      check(!realErrors.length, `list navigation paths have no new uncaught errors (${realErrors.join(' | ')})`);
      await p.context().close();
    }
  } finally { await browser.close(); }
  finish('card-share-nearby');
})().catch(err => { console.error(err); process.exitCode = 1; });
