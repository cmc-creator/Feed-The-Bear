// ftb-v264 - Connie's report, 2026-12-13: she saved a TikTok
// restaurant to Want to Try, tapped Share, picked Facebook - and the
// composer showed her CAVE card (Christmas bear, "Connie's cave"),
// not the restaurant. Cause: sharePlace sent text only, no URL, and
// the only link in the text was her cave, so Facebook scraped the
// cave page's preview. A place share now carries the place's own
// link (/@handle?spot=<name>), which the cave server renders with
// the place's own preview card, and the text drops the cave link
// line when that link rides along. With no public page yet, the
// share stays exactly as it was: text plus the cave link line.
const { BASE, check, launch, newPage, closeAllDialogs, finish } = require('./lib');

const abortNets = p => p.route(/overpass|nominatim|open-meteo|googleapis|firebase|gstatic/, r => r.abort());
const shareStub = p => p.context().addInitScript(() => {
  window.__shares = [];
  Object.defineProperty(navigator, 'share', {
    configurable: true,
    value: d => { window.__shares.push({ title: d.title || '', text: d.text || '', url: d.url || '' }); return Promise.resolve(); },
  });
});

const VISITED = { id: 'v1', name: 'Pizzeria Bianco', cuisine: 'Pizza', status: 'visited', myRating: 5, lat: 33.4484, lng: -112.074, priceRange: 2, tags: [], dateAdded: '2026-09-02', dateVisited: '2026-11-30', notes: 'The margherita is perfect every time.', dishes: [], visits: [{ date: '2026-11-30', rating: 5 }] };
const WANT = { id: 'w1', name: 'Bacanora', cuisine: 'Mexican', status: 'want-to-try', myRating: 0, lat: 33.4942, lng: -111.9261, priceRange: 2, tags: [], dateAdded: '2026-12-01', dishes: [], visits: [] };

(async () => {
  const browser = await launch();
  try {
    /* ── With a public cave page: the share carries the place link ── */
    {
      const p = await newPage(browser, { seed: [VISITED, WANT] });
      await abortNets(p);
      await shareStub(p);
      await p.goto(`${BASE}/app.html`);
      await p.waitForTimeout(1200);
      await closeAllDialogs(p);
      await p.evaluate(() => { window.myPageUrl = () => 'https://www.feed-the-bear.com/@connie_eats'; });

      await p.evaluate(() => setView('want-to-try'));
      await p.locator('.restaurant-card[data-id="w1"] [data-action="share"]').click();
      await p.waitForTimeout(350);
      let shares = await p.evaluate(() => window.__shares);
      check(shares.length === 1 && shares[0].url === 'https://www.feed-the-bear.com/@connie_eats?spot=Bacanora',
        `a Want to Try share carries the place link, not the cave link (${shares[0] ? shares[0].url : 'no share'})`);
      check(/^I want to try Bacanora/.test(shares[0].text) && !/recommend/i.test(shares[0].text) && !/My Feed The Bear cave:/.test(shares[0].text),
        'and its text is the want itself, with no second cave link inside');

      await p.evaluate(() => setView('visited'));
      await p.locator('.restaurant-card[data-id="v1"] [data-action="share"]').click();
      await p.waitForTimeout(350);
      shares = await p.evaluate(() => window.__shares);
      check(shares.length === 2 && shares[1].url === 'https://www.feed-the-bear.com/@connie_eats?spot=Pizzeria%20Bianco',
        `a Been There share carries its own place link (${shares[1] ? shares[1].url : 'no share'})`);
      check(/^I recommend Pizzeria Bianco/.test(shares[1].text), 'and a loved place still shares as a recommendation');
      await p.context().close();
    }

    /* ── Handle still loading: the share waits for it (ftb-v265) ─── */
    {
      const p = await newPage(browser, { seed: [WANT] });
      await abortNets(p);
      await shareStub(p);
      await p.goto(`${BASE}/app.html`);
      await p.waitForTimeout(1200);
      await closeAllDialogs(p);
      // Her cave handle loads lazily (Friends/Settings fetch it). A
      // share tapped before that load read ".../@null" and fell back
      // to a text-only share - the wrong preview card. The stub handle
      // "arrives" only when window.myHandle() is awaited.
      await p.evaluate(() => {
        window.myPageUrl = () => 'https://www.feed-the-bear.com/@null';
        window.myHandle = async () => { window.myPageUrl = () => 'https://www.feed-the-bear.com/@connie_eats'; };
      });
      await p.evaluate(() => setView('want-to-try'));
      await p.locator('.restaurant-card[data-id="w1"] [data-action="share"]').click();
      await p.waitForTimeout(350);
      const shares = await p.evaluate(() => window.__shares);
      check(shares.length === 1 && shares[0].url === 'https://www.feed-the-bear.com/@connie_eats?spot=Bacanora',
        `a share tapped before the cave handle loads still carries the place link (${shares[0] ? shares[0].url : 'no share'})`);
      await p.context().close();
    }

    /* ── No public page yet: the old text share, unchanged ─────────── */
    {
      const p = await newPage(browser, { seed: [WANT] });
      await abortNets(p);
      await shareStub(p);
      await p.goto(`${BASE}/app.html`);
      await p.waitForTimeout(1200);
      await closeAllDialogs(p);
      await p.evaluate(() => setView('want-to-try'));
      await p.locator('.restaurant-card[data-id="w1"] [data-action="share"]').click();
      await p.waitForTimeout(350);
      const shares = await p.evaluate(() => window.__shares);
      check(shares.length === 1 && shares[0].url === '' && /^I want to try Bacanora/.test(shares[0].text) && /My Feed The Bear cave:/.test(shares[0].text) && !/@(null|undefined)/.test(shares[0].text),
        `with no page loaded, the share stays text plus a working cave line (${shares[0] ? shares[0].text.split('\n').pop() : 'no share'})`);
      await p.context().close();
    }
  } finally {
    await browser.close();
  }
  finish('placeshare');
})();
