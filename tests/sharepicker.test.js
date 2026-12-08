// ftb-v221 items 3+4: share-intake candidates are anchored to the
// reader's area (a Phoenix reader was offered three London Breakfast
// Clubs), and the import-a-list pitch leaves the sheet while one shared
// restaurant is being resolved.
const { BASE, check, launch, newPage, finish } = require('./lib');

const abortNets = p => p.route(/overpass|nominatim|open-meteo|googleapis|firebase|gstatic/, r => r.abort());
const importDisplay = p => p.evaluate(() => {
  const d = document.querySelector('#quick-add-overlay .qa-import-options');
  return d ? getComputedStyle(d).display : 'missing';
});

(async () => {
  const browser = await launch();
  const seed = [{ id: 'r1', name: 'Taco Cafe', status: 'visited', tags: [], visits: [], dishes: [] }];

  /* ── 1. The ranking seam itself ────────────────────────────── */
  const p = await newPage(browser, { seed });
  await abortNets(p);
  await p.goto(`${BASE}/app.html`, { waitUntil: 'load' });
  await p.waitForTimeout(1200);
  const ranked = await p.evaluate(() => {
    state.userLat = 33.4942; state.userLng = -111.9261; // Phoenix
    const rank = window.Cub.rankShareCandidates;
    const mixed = rank([
      { name: 'Breakfast Club London A', dist: 8487000 },
      { name: 'Breakfast Club Phoenix', dist: 2100 },
      { name: 'Breakfast Club London B', dist: 8510000 },
    ]).map(x => x.name);
    const far = rank([
      { name: 'Breakfast Club London', dist: 8487000 },
      { name: 'Breakfast Club New York', dist: 3200000 },
    ]).map(x => x.name);
    state.userLat = null; state.userLng = null;
    const noLoc = rank([
      { name: 'Far First', dist: 9000000 },
      { name: 'Near Second', dist: 1000 },
    ]).map(x => x.name);
    return { mixed, far, noLoc };
  });
  check(ranked.mixed.length === 1 && ranked.mixed[0] === 'Breakfast Club Phoenix',
    `with a local candidate the far ones are dropped (${JSON.stringify(ranked.mixed)})`);
  check(ranked.far.length === 2 && ranked.far[0] === 'Breakfast Club New York',
    `with nothing local the far candidates stay, nearest first (${JSON.stringify(ranked.far)})`);
  check(ranked.noLoc.join('|') === 'Far First|Near Second', 'with no reader location the list is left as served');
  await p.close();

  /* ── 2. The picker itself, fed the owner's screenshot mix ──── */
  const londonA = { name: 'The Breakfast Club', address: 'Shoreditch, London, UK', lat: 51.5246, lng: -0.0877, rating: 4.4, website: '', type: 'restaurant' };
  const phoenix = { name: 'The Breakfast Club', address: 'Downtown, Phoenix, AZ', lat: 33.4486, lng: -112.0773, rating: 4.3, website: '', type: 'restaurant' };
  const londonB = { name: 'The Breakfast Club', address: 'Soho, London, UK', lat: 51.5129, lng: -0.1264, rating: 4.5, website: '', type: 'restaurant' };
  const p2 = await newPage(browser, { seed });
  await abortNets(p2);
  await p2.route(/\/api\/link-spot/, r => r.fulfill({
    status: 200, contentType: 'application/json',
    body: JSON.stringify({ caption: '', guess: { name: 'The Breakfast Club', city: '', dish: '' }, places: [londonA, phoenix, londonB], error: '' }),
  }));
  await p2.goto(`${BASE}/app.html`, { waitUntil: 'load' });
  await p2.waitForTimeout(1200);
  await p2.evaluate(() => {
    state.userLat = 33.4942; state.userLng = -111.9261;
    window.Cub.openAdd('https://www.tiktok.com/t/ZPNnxhyQx/');
  });
  await p2.waitForFunction(() => document.querySelectorAll('#quick-add-overlay .qa-sugg').length > 0, null, { timeout: 8000 }).catch(() => {});
  const suggs = await p2.$$eval('#quick-add-overlay .qa-sugg', els => els.map(e => e.innerText));
  check(suggs.length === 1 && /Phoenix/.test(suggs[0]), `the picker offers only the Phoenix Breakfast Club (${JSON.stringify(suggs)})`);
  check(!suggs.some(t => /London/.test(t)), 'no London candidate survives the picker');
  await p2.close();

  /* ── 3. Import pitch: home in plain Add, gone in share mode ── */
  const p3 = await newPage(browser, { seed });
  await abortNets(p3);
  await p3.route(/\/api\/link-spot/, async r => {
    await new Promise(done => setTimeout(done, 4000));
    await r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ caption: '', guess: { name: phoenix.name, city: '', dish: '' }, places: [phoenix], error: '' }) });
  });
  await p3.goto(`${BASE}/app.html`, { waitUntil: 'load' });
  await p3.waitForTimeout(1200);
  await p3.evaluate(() => window.Cub.openAdd());
  await p3.waitForTimeout(300);
  check((await importDisplay(p3)) !== 'none', 'plain Add keeps the import-a-list pitch');
  await p3.evaluate(() => window.Cub.close());
  await p3.waitForTimeout(200);
  await p3.evaluate(() => {
    state.userLat = 33.4942; state.userLng = -111.9261;
    window.Cub.openAdd('https://www.tiktok.com/t/ZPNnxhyQx/');
  });
  await p3.waitForTimeout(600);
  check((await importDisplay(p3)) === 'none', 'share mode hides the import-a-list pitch while the post is read');
  await p3.waitForFunction(() => document.querySelectorAll('#quick-add-overlay .qa-sugg').length > 0, null, { timeout: 9000 }).catch(() => {});
  check((await importDisplay(p3)) === 'none', 'the import pitch stays hidden while the candidate is picked');
  await p3.evaluate(() => window.Cub.close());
  await p3.waitForTimeout(200);
  await p3.evaluate(() => window.Cub.openAdd());
  await p3.waitForTimeout(300);
  check((await importDisplay(p3)) !== 'none', 'back in plain Add the import pitch returns');
  await p3.close();

  await browser.close();
  finish('sharepicker');
})().catch(e => { console.error('FATAL', e); process.exit(1); });
