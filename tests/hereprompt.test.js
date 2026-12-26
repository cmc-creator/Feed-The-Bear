// Log where I am (ftb-v342): opening the app at a place asks if you
// want to log it. The Google nearby lookup is faked at the network
// layer, the same way placeinfo.test.js fakes place-info.
const { BASE, check, launch, newPage, finish } = require('./lib');

// The test phone stands in Surprise, AZ. Places are offsets from it.
const ME = { latitude: 33.6295, longitude: -112.2380 };
const mNorth = m => ME.latitude + m / 111320;
const PLACE = (name, distM, extra = {}) => ({
  placeId: extra.placeId || `pid-${name.replace(/\s+/g, '-')}`,
  name,
  address: extra.address || '15241 N Reems Rd, Surprise, AZ',
  lat: mNorth(distM), lng: ME.longitude,
  kind: extra.kind || 'Bakery',
  rating: 4.5, reviews: 900, priceLevel: 2, businessStatus: 'OPERATIONAL',
  distM,
});

async function fakeNearby (p, places) {
  await p.route(/overpass|nominatim/, r => r.abort());
  await p.route(/\/api\/place-info/, r => {
    const url = new URL(r.request().url());
    if (url.searchParams.get('mode') === 'nearby') {
      return r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ places }) });
    }
    return r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ found: false, places: [] }) });
  });
}

const promptVisible = p => p.waitForFunction(
  () => !document.getElementById('here-prompt').classList.contains('hidden'),
  null, { timeout: 15000 });

(async () => {
  const browser = await launch();

  /* ── Pure pick logic ─────────────────────────────────────── */
  {
    const p = await newPage(browser, { seed: [], settings: { locationEnabled: true, herePrompt: true }, geo: ME });
    await fakeNearby(p, []);
    await p.goto(`${BASE}/app.html`);
    await p.waitForFunction(() => !!window.HerePrompt, null, { timeout: 15000 });
    const out = await p.evaluate(() => {
      const hp = window.HerePrompt;
      const far = { name: 'Far Away', lat: 33.6295 + 900 / 111320, lng: -112.2380 };
      const near = { name: 'Wildflower Bread Company', placeId: 'w1', lat: 33.6295 + 40 / 111320, lng: -112.2380 };
      const plaza2 = { name: 'Plaza Tacos', placeId: 'p2', lat: 33.6295 + 70 / 111320, lng: -112.2380 };
      const closed = { name: 'Shut Down', businessStatus: 'CLOSED_PERMANENTLY', lat: 33.6295 + 10 / 111320, lng: -112.2380 };
      const clear = hp.pick([far, near, closed], 33.6295, -112.2380, {}, new Set());
      const plaza = hp.pick([near, plaza2], 33.6295, -112.2380, {}, new Set());
      const quiet = hp.pick([near], 33.6295, -112.2380, { 'pid:w1': Date.now() + 60000 }, new Set());
      const logged = hp.pick([near], 33.6295, -112.2380, {}, new Set(['pid:w1']));
      const noneFar = hp.pick([far], 33.6295, -112.2380, {}, new Set());
      return { clear, plaza, quiet, logged, noneFar };
    });
    check(out.clear?.type === 'clear' && out.clear.place.name === 'Wildflower Bread Company', 'pick: one clear closest place wins');
    check(out.plaza?.type === 'plaza' && out.plaza.places.length === 2, 'pick: two close places are a plaza, not a guess');
    check(out.quiet === null, 'pick: a resting place stays quiet');
    check(out.logged === null, 'pick: a place logged today stays quiet');
    check(out.noneFar === null, 'pick: nothing within range, no prompt');
    await p.close();
  }

  /* ── Clear match: prompt, Log it, saved ──────────────────── */
  {
    const wild = PLACE('Wildflower Bread Company', 40, { placeId: 'wildflower-1' });
    const p = await newPage(browser, { seed: [], settings: { locationEnabled: true, herePrompt: true }, geo: ME });
    await fakeNearby(p, [wild]);
    await p.goto(`${BASE}/app.html`);
    await promptVisible(p);
    const title = await p.locator('#here-prompt-title').innerText();
    check(title === 'It looks like you might be at Wildflower Bread Company, want to log this?', `prompt asks about Wildflower (${title})`);
    await p.click('#here-prompt-log');
    await p.waitForFunction(() => !document.getElementById('just-ate-overlay').classList.contains('hidden'), null, { timeout: 8000 });
    check((await p.inputValue('#just-ate-place')) === 'Wildflower Bread Company', 'Log it opens Just Ate with the place picked');
    await p.fill('#just-ate-dish', 'Turkey avocado sandwich');
    await p.click('#just-ate-stars .ja-star[data-n="5"]');
    await p.click('#just-ate-save');
    await p.waitForTimeout(600);
    const saved = await p.evaluate(() => state.restaurants.find(r => r.name === 'Wildflower Bread Company'));
    check(!!saved && saved.status === 'visited' && saved.visits?.length === 1, 'the log lands on Been There with one visit');
    await p.close();
  }

  /* ── Dismiss rests the place across a reload ─────────────── */
  {
    const wild = PLACE('Wildflower Bread Company', 40, { placeId: 'wildflower-1' });
    const p = await newPage(browser, { seed: [], settings: { locationEnabled: true, herePrompt: true }, geo: ME });
    await fakeNearby(p, [wild]);
    await p.goto(`${BASE}/app.html`);
    await promptVisible(p);
    await p.click('#here-prompt-close');
    await p.waitForTimeout(300);
    const rested = await p.evaluate(() => JSON.parse(localStorage.getItem('ftb_here_prompt_v1') || '{}'));
    check(rested['pid:wildflower-1'] > Date.now() + 60 * 60 * 1000, 'dismiss rests the place for hours');
    await p.reload();
    await p.waitForTimeout(9000);
    check(await p.locator('#here-prompt').evaluate(el => el.classList.contains('hidden')), 'no second prompt for the rested place after reload');
    await p.close();
  }

  /* ── Plaza: Not here offers the picks ────────────────────── */
  {
    const a = PLACE('Wildflower Bread Company', 40, { placeId: 'wildflower-1' });
    const b = PLACE('Plaza Tacos', 65, { placeId: 'plaza-tacos-1', kind: 'Mexican restaurant' });
    const p = await newPage(browser, { seed: [], settings: { locationEnabled: true, herePrompt: true }, geo: ME });
    await fakeNearby(p, [a, b]);
    await p.goto(`${BASE}/app.html`);
    await promptVisible(p);
    check((await p.locator('#here-prompt-picks .here-pick').count()) === 2, 'plaza prompt shows both picks');
    await p.click('#here-prompt-picks .here-pick:text-is("Plaza Tacos · 213 ft")').catch(async () => {
      await p.locator('#here-prompt-picks .here-pick').nth(1).click();
    });
    await p.waitForFunction(() => !document.getElementById('just-ate-overlay').classList.contains('hidden'), null, { timeout: 8000 });
    check((await p.inputValue('#just-ate-place')) === 'Plaza Tacos', 'tapping a pick opens Just Ate with that place');
    await p.close();
  }

  /* ── Already logged today: no prompt ─────────────────────── */
  {
    const today = new Date();
    const isoToday = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
    const seed = [{ id: 'r1', name: 'Wildflower Bread Company', placeId: 'wildflower-1', cuisine: 'Bakery', status: 'visited', address: '15241 N Reems Rd, Surprise, AZ', lat: mNorth(40), lng: ME.longitude, tags: [], dishes: [], dateVisited: isoToday, visits: [{ date: isoToday, dish: 'Soup', rating: 5 }] }];
    const wild = PLACE('Wildflower Bread Company', 40, { placeId: 'wildflower-1' });
    const p = await newPage(browser, { seed, settings: { locationEnabled: true, herePrompt: true }, geo: ME });
    await fakeNearby(p, [wild]);
    await p.goto(`${BASE}/app.html`);
    await p.waitForTimeout(9000);
    check(await p.locator('#here-prompt').evaluate(el => el.classList.contains('hidden')), 'a place already logged today never prompts');
    await p.close();
  }

  /* ── Feature off: no prompt, and no lookup either ────────── */
  {
    const wild = PLACE('Wildflower Bread Company', 40, { placeId: 'wildflower-1' });
    const p = await newPage(browser, { seed: [], settings: { locationEnabled: true }, geo: ME });
    let lookups = 0;
    await p.route(/overpass|nominatim/, r => r.abort());
    await p.route(/\/api\/place-info/, r => {
      const url = new URL(r.request().url());
      if (url.searchParams.get('mode') === 'nearby') lookups++;
      return r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ places: [wild], found: false }) });
    });
    await p.goto(`${BASE}/app.html`);
    await p.waitForTimeout(9000);
    check(await p.locator('#here-prompt').evaluate(el => el.classList.contains('hidden')), 'feature off by default: no prompt');
    check(lookups === 0, 'feature off by default: no nearby lookup is sent');
    await p.close();
  }

  await browser.close();
  finish('hereprompt');
})().catch(err => { console.error(err); process.exit(1); });
