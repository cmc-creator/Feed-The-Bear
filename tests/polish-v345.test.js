// Polish pass (ftb-v345): one-row phone header, readable light theme, the
// share offer never covers the Byte Cub chat, landing page content never
// depends on a scroll animation having run.
const { BASE, check, launch, newPage, closeAllDialogs, finish } = require('./lib');

const seed = [{ id: 'r1', name: 'Pho Saigon', cuisine: 'Vietnamese', status: 'visited', myRating: 4, googleRating: 4.5, priceRange: 2, tags: [], visits: [], dishes: [] }];
const light = { theme: 'light', themeChoice: 'light', themeManual: true };

// Contrast of an element's text colour against a plain backdrop [r, g, b].
const contrast = (page, sel, bg) => page.evaluate(([s, back]) => {
  const lum = c => { const [r, g, b] = c.map(v => { v /= 255; return v <= .03928 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4; }); return .2126 * r + .7152 * g + .0722 * b; };
  const ink = getComputedStyle(document.querySelector(s)).color.match(/[\d.]+/g).slice(0, 3).map(Number);
  const [a, b] = [lum(ink), lum(back)].sort((x, y) => y - x);
  return (a + .05) / (b + .05);
}, [sel, bg]);

(async () => {
  const browser = await launch();
  const open = async (width, settings = {}) => {
    const p = await newPage(browser, { seed, settings, viewport: { width, height: 800 } });
    await p.route('**/api/**', r => r.fulfill({ json: {} }));
    await p.route(/overpass|nominatim|open-meteo|wikimedia/, r => r.abort());
    await p.goto(`${BASE}/app.html`);
    await p.waitForTimeout(1500);
    await closeAllDialogs(p);
    return p;
  };

  await Promise.all([320, 360, 375, 390, 430].map(async width => {
    const p = await open(width);
    await p.evaluate(() => document.getElementById('grizzly-pill').classList.remove('hidden'));
    const h = await p.evaluate(() => Math.round(document.querySelector('.app-header').getBoundingClientRect().height));
    check(h <= 64, `the header is one row at ${width}px (${h}px tall)`);
    await p.close();
  }));

  const p = await open(390, light);
  await p.evaluate(() => { setView('all'); document.getElementById('stats-bar').classList.remove('hidden'); });
  for (const sel of ['#stat-want', '#stat-visited', '.stat-label', '.stat-makes-label']) {
    check(await contrast(p, sel, [45, 30, 20]) >= 4.5, `light Home: ${sel} reads on the dark cave strip`);
  }
  await p.evaluate(() => setView('visited'));
  check(await contrast(p, '.stat-makes-label', [255, 255, 255]) >= 4.5, 'light lists: "I Made This" reads on white');

  const shown = await p.evaluate(() => {
    const n = document.createElement('div');
    n.className = 'share-nudge in';
    document.body.append(n);
    const chat = document.getElementById('chat-panel');
    chat.classList.remove('hidden');
    const during = getComputedStyle(n).display;
    chat.classList.add('hidden');
    const after = getComputedStyle(n).display;
    n.remove();
    return { during, after };
  });
  check(shown.during === 'none' && shown.after !== 'none', 'the share offer waits behind the chat and returns when it closes');
  check(await p.locator('.restaurant-card[role="button"]').count() === 0 && await p.locator('.restaurant-card [data-action="open"]').count() > 0, 'cards are not buttons wrapped around buttons');
  await p.close();

  // A spot's own rating stands out from the empty stars, and the picked status is readable, in both themes.
  for (const theme of ['dark', 'light']) {
    const d = await newPage(browser, { seed: [{ id: 'rated', name: 'Rated', status: 'visited', myRating: 3, tags: [], visits: [], dishes: [] }], settings: { themeChoice: theme, themeManual: true } });
    await d.goto(`${BASE}/app.html`);
    await d.waitForTimeout(1000);
    await d.evaluate(() => openDetailModal('rated'));
    await d.waitForTimeout(500);
    const c = await d.evaluate(() => {
      const rgba = v => { const n = v.match(/[\d.]+/g).map(Number); return n.length < 4 ? [...n, 1] : n; };
      const light = document.body.classList.contains('light-mode');
      const back = light ? [255, 250, 240] : [45, 28, 18];
      const lum = ([r, g, b, a]) => [r, g, b].map((v, i) => (v * a + back[i] * (1 - a)) / 255).map(v => (v <= .03928 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4)).reduce((t, v, i) => t + v * [.2126, .7152, .0722][i], 0);
      const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((m, n) => n - m); return (x + .05) / (y + .05); };
      const color = s => rgba(getComputedStyle(document.querySelector(s)).color);
      const button = getComputedStyle(document.querySelector('#dq-status .active'));
      const stops = button.backgroundImage.match(/rgba?\([^)]+\)/g).map(rgba);
      return { light, stars: ratio(color('#dq-stars .on'), color('#dq-stars .dq-star:not(.on)')), on: ratio(color('#dq-stars .on'), [...back, 1]), button: Math.min(...stops.map(s => ratio(rgba(button.color), s))) };
    });
    check(c.light === (theme === 'light') && c.stars >= 1.3 && c.on >= 3 && c.button >= 4.5, `${theme}: your stars and picked status stand out (${JSON.stringify(c)})`);
    await d.close();
  }

  const ctx = await browser.newContext({ reducedMotion: 'reduce', viewport: { width: 390, height: 800 } });
  const landing = await ctx.newPage();
  await landing.goto(`${BASE}/index.html?landing`);
  check(await landing.evaluate(() => [...document.querySelectorAll('.fade-in')].every(e => getComputedStyle(e).opacity === '1')), 'with reduced motion the whole landing page is visible at once');
  await ctx.close();
  await browser.close();
  finish('polish-v345');
})();
