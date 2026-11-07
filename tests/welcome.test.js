// The cub's first-run welcome.
const path = require('path');
const { BASE, SHOTS, check, launch, newPage, finish } = require('./lib');

// A brand-new user: profile done, welcome not seen yet.
async function freshPage (browser) {
  const p = await newPage(browser);
  await p.context().addInitScript(() => {
    if (localStorage.getItem('seeded')) return;
    localStorage.setItem('seeded', '1');
    localStorage.setItem('ftb_settings_v1', JSON.stringify({ profileSetupDone: true }));
  });
  await p.route(/nominatim\.openstreetmap\.org|overpass/, route => route.fulfill({ json: { elements: [] } }));
  await p.goto(`${BASE}/app.html`);
  await p.waitForSelector('#cub-welcome:not(.hidden)', { timeout: 8000 }).catch(() => {});
  return p;
}

const step = p => p.getAttribute('#cub-welcome', 'data-step');
const settings = p => p.evaluate(() => JSON.parse(localStorage.getItem('ftb_settings_v1') || '{}'));
const featureSteps = [
  ['social', /TikTok, Instagram, YouTube/, /copy.*link.*paste/i],
  ['challenges', /Bear Challenges.*See all/, /source.*rules.*organizer/i],
  ['friends', /Foodie Friends.*username.*profile link/, /Anyone can invite.*follow one friend.*Grizzly/],
  ['memories', /I just ate.*dishes.*ratings.*notes.*photos/, /Order again or Skip so/],
  ['ai', /Byte Cub.*swipes.*personalize/, /With Grizzly.*AI recommendations.*menu/],
];
async function walkFeatures (p) {
  for (const [key, content, details] of featureSteps) {
    check(await step(p) === key, `walkthrough introduces ${key}`);
    const body = await p.locator('.cw-body').innerText();
    check(content.test(body) && details.test(body), `${key} explains the real feature, how to use it and any limits`);
    await p.click('.cw-go');
  }
}

(async () => {
  const browser = await launch();

  // Walk through every step and add a first spot.
  const p = await freshPage(browser);
  check(await p.locator('#cub-welcome').isVisible(), 'a new user is greeted by the cub');
  check(!(await p.locator('#onboarding-overlay').isVisible()), 'the old text slides stay hidden');
  check(await step(p) === 'hi', 'starts on the hello step');
  check(!(await p.locator('#cub-buddy .cub-btn').isVisible()), 'the buddy waits until the welcome is over');
  await p.locator('#cub-welcome .cw-card').screenshot({ path: path.join(SHOTS, 'welcome-1.png') }).catch(() => {});

  await p.click('.cw-go');
  check(await step(p) === 'location', 'next asks for location');
  check(await p.$$eval('.cw-dots i.on', d => d.length) === 2, 'progress dots move along');
  await p.click('.cw-go');
  await p.waitForTimeout(600);
  check(await step(p) === 'spot', 'then asks for a first spot');
  check(await p.evaluate(() => state.locationEnabled === true), 'location is turned on');

  await p.click('.cw-go');
  await p.waitForSelector('#quick-add-overlay:not(.hidden)');
  check(await p.locator('#cub-welcome').isHidden(), 'Quick Add opens in place of the welcome');
  await p.fill('.qa-input', 'Pho Corner');
  await p.waitForTimeout(250);
  await p.locator('.qa-sugg-new').click();
  await p.click('.qa-status[data-status="want-to-try"]');
  await p.click('.qa-save');
  await p.waitForSelector('#cub-welcome:not(.hidden)', { timeout: 4000 }).catch(() => {});
  check(await step(p) === 'social', 'after saving, the cub comes back to show social-link saving');
  check(await p.evaluate(() => state.restaurants.some(r => r.name === 'Pho Corner')), 'the first spot is saved');
  await walkFeatures(p);
  check(await step(p) === 'swipe' && /Grizzly/.test(await p.locator('.cw-body').innerText()), 'finishes with taste learning and clearly labels Grizzly craving discovery');

  await p.click('.cw-go');
  await p.waitForTimeout(400);
  check(await p.locator('#cub-welcome').isHidden(), 'the welcome closes at the end');
  check((await settings(p)).onboardingDone === true, 'it is marked done');
  check(!(await p.evaluate(() => document.body.classList.contains('overlay-open'))), 'the page is usable again');
  await p.reload();
  await p.waitForTimeout(1500);
  check(await p.locator('#cub-welcome').count() === 0 || await p.locator('#cub-welcome').isHidden(), 'it does not come back on the next visit');
  check(p.errors.length === 0, `no page errors (${p.errors.slice(0, 2).join(' | ')})`);
  await p.context().close();

  // Closing Quick Add without saving still moves on.
  const q = await freshPage(browser);
  await q.click('.cw-go');
  await q.click('.cw-skip');
  check(await step(q) === 'spot', '"Not now" skips location');
  await q.click('.cw-go');
  await q.waitForSelector('#quick-add-overlay:not(.hidden)');
  await q.evaluate(() => Cub.close());
  await q.waitForTimeout(400);
  check(await step(q) === 'social' && await q.locator('#cub-welcome').isVisible(), 'closing Quick Add returns to the feature walkthrough');
  await walkFeatures(q);
  await q.click('.cw-skip');
  check(await q.locator('#cub-welcome').isHidden() && (await settings(q)).onboardingDone === true, 'skipping the last step finishes');
  await q.context().close();

  // Skip everything from the first screen.
  const s = await freshPage(browser);
  await s.click('.cw-skip');
  check(await s.locator('#cub-welcome').isHidden(), '"Skip setup" closes the welcome right away');
  check((await settings(s)).onboardingDone === true, 'and it stays done');
  check(await s.locator('#cub-buddy .cub-btn').isVisible(), 'the buddy shows up after');
  check(s.errors.length === 0, `no page errors (${s.errors.slice(0, 2).join(' | ')})`);
  await s.context().close();

  // Existing users never see it.
  const e = await newPage(browser, { seed: [] });
  await e.goto(`${BASE}/app.html`);
  await e.waitForTimeout(1500);
  check(await e.locator('#cub-welcome').count() === 0, 'returning users skip the welcome');
  const storedBefore = await e.evaluate(() => ({ settings: localStorage.getItem('ftb_settings_v1'), places: localStorage.getItem('ftb_restaurants_v2') }));
  await e.evaluate(() => openPersonalizeSettings());
  await e.click('#settings-walkthrough-btn');
  check(await step(e) === 'hi' && await e.locator('#personalize-overlay').isHidden(), 'Settings replays the walkthrough for a returning user');
  check(await e.locator('.cw-skip').innerText() === 'Close walkthrough', 'a replay can be closed immediately');
  await e.click('.cw-go');
  await e.click('.cw-back');
  check(await step(e) === 'hi' && await e.locator('.cw-progress').innerText() === 'Step 1 of 9', 'Back revisits a tip and updates the visible progress');
  await e.click('.cw-skip');
  check(JSON.stringify(await e.evaluate(() => ({ settings: localStorage.getItem('ftb_settings_v1'), places: localStorage.getItem('ftb_restaurants_v2') }))) === JSON.stringify(storedBefore), 'replaying and closing does not reset settings or places');
  check(await e.locator('#cub-welcome').isHidden() && !(await e.evaluate(() => document.body.classList.contains('overlay-open'))), 'closing a replay releases the page');

  for (const [width, height, fontSize, light] of [[320, 568, 32, false], [320, 568, 32, true], [844, 390, 32, false], [768, 1024, 32, false], [390, 340, 20, false]]) {
    await e.setViewportSize({ width, height });
    await e.evaluate(({ fontSize, light }) => { document.documentElement.style.fontSize = `${fontSize}px`; applyThemeChoice(light ? 'light' : 'dark', { persist: false }); showOnboarding({ replay: true }); }, { fontSize, light });
    check(await e.locator('.cw-card').evaluate(card => {
      const luminance = color => {
        const rgb = color.match(/[\d.]+/g).slice(0, 3).map(Number).map(value => { value /= 255; return value <= .04045 ? value / 12.92 : ((value + .055) / 1.055) ** 2.4; });
        return .2126 * rgb[0] + .7152 * rgb[1] + .0722 * rgb[2];
      };
      const bg = luminance(getComputedStyle(card).backgroundColor);
      return [...card.querySelectorAll('.cw-body,.cw-progress,.cw-back,.cw-skip')].every(el => {
        const fg = luminance(getComputedStyle(el).color);
        return (Math.max(fg, bg) + .05) / (Math.min(fg, bg) + .05) >= 4.5;
      });
    }), `${light ? 'light' : 'dark'} walkthrough text and secondary actions have at least 4.5:1 contrast`);
    for (let i = 0; i < 9; i++) {
      const key = await step(e);
      const fits = await e.locator('.cw-card').evaluate(card => {
        const box = card.getBoundingClientRect();
        card.scrollTop = card.scrollHeight;
        const skip = card.querySelector('.cw-skip').getBoundingClientRect();
        return card.scrollWidth <= card.clientWidth + 1 && box.left >= 0 && box.right <= innerWidth && box.top >= 0 && box.bottom <= innerHeight && skip.bottom <= box.bottom;
      });
      check(fits, `${key} in ${light ? 'light' : 'dark'} theme reflows and its actions scroll into reach at ${width}x${height}, ${fontSize}px text`);
      if (key === 'location' || key === 'spot' || key === 'swipe') await e.click('.cw-skip');
      else await e.click('.cw-go');
    }
    check(await e.locator('#cub-welcome').isHidden(), 'the complete replay finishes without a stranded overlay');
  }
  await e.evaluate(() => { document.documentElement.style.fontSize = ''; applyThemeChoice('dark', { persist: false }); });
  await e.evaluate(() => { window.Cub = null; showOnboarding({ replay: true }); });
  check(await e.locator('#onboarding-overlay').isVisible(), 'the fallback walkthrough remains available without Cub');
  for (let i = 0; i < 9; i++) {
    const same = await e.evaluate(i => document.getElementById('onboarding-desc').textContent === ONBOARDING_STEPS[i].desc, i);
    check(same && await e.locator('#onboarding-progress').innerText() === `Step ${i + 1} of 9`, 'fallback walkthrough uses the same current feature copy and progress');
    await e.click('#onboarding-next-btn');
  }
  check(await e.locator('#onboarding-overlay').isHidden() && (await settings(e)).onboardingDone === true, 'fallback finishes and preserves onboarding completion');
  check(!e.errors.length, `replay and fallback have no page errors (${e.errors.join(' | ')})`);
  await e.context().close();

  await browser.close();
  finish('welcome');
})();
