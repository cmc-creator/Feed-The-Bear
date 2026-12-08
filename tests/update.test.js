// The update path: a new build must land even when the first check
// finds the user busy. The old flow stamped ftb_reloaded_for BEFORE
// checking busy, so one busy check burned the session's only chance on
// a toast that could sit hidden behind the open dialog, and the app
// stayed builds behind forever (Connie's phone, 2026-12-07).
const { BASE, check, launch, newPage, finish } = require('./lib');

(async () => {
  const browser = await launch();
  const p = await newPage(browser, { seed: [{ id: 's1', name: 'Casa', status: 'want-to-try', tags: [], visits: [], dishes: [] }] });
  await p.goto(`${BASE}/app.html`);
  await p.waitForTimeout(2500);

  // Pretend the server has a newer build, and open a dialog (busy).
  await p.evaluate(() => {
    const prof = loadUserProfile() || { name: 'Shopper', avatar: '🧸', joinDate: new Date().toISOString() };
    saveUserProfile(prof);
    window.__realFetch = window.fetch;
    window.fetch = (u, o) => String(u).includes('sw.js')
      ? Promise.resolve({ text: () => Promise.resolve("const CACHE = 'ftb-v999';") })
      : window.__realFetch(u, o);
    _freshCheckedAt = 0;
    openCaveShop();
  });
  await p.waitForFunction(() => !document.getElementById('cave-shop-overlay')?.classList.contains('hidden'));
  await p.evaluate(() => { window.__marker = 1; checkForNewBuild(); });
  await p.waitForTimeout(1500);
  check(await p.evaluate(() => sessionStorage.getItem('ftb_reloaded_for')) === null,
    'a busy check does not burn the reload stamp');
  check(await p.evaluate(() => window.__marker) === 1, 'no reload while a dialog is open');

  // Close the dialog: the quiet retry reloads on its own (15s tick).
  await p.evaluate(() => document.getElementById('cave-shop-close-btn').click());
  await p.waitForFunction(() => window.__marker === undefined, null, { timeout: 30000 }).catch(() => {});
  check(await p.evaluate(() => window.__marker).catch(() => undefined) === undefined,
    'once free, the app reloads itself for the new build');

  // ftb-v214: a service worker handover (controllerchange) must hand the
  // moment to the update check, so the new build lands without the user
  // restarting again. The page has just reloaded; sessionStorage (and so
  // the ftb_reloaded_for stamp for v999) persists in this tab.
  await p.waitForTimeout(2500);
  await p.evaluate(() => {
    window.__realFetch = window.fetch;
    window.fetch = (u, o) => String(u).includes('sw.js')
      ? Promise.resolve({ text: () => Promise.resolve("const CACHE = 'ftb-v1000';") })
      : window.__realFetch(u, o);
    window.__marker2 = 1;
    navigator.serviceWorker.dispatchEvent(new Event('controllerchange'));
  });
  await p.waitForFunction(() => window.__marker2 === undefined, null, { timeout: 20000 }).catch(() => {});
  check(await p.evaluate(() => window.__marker2).catch(() => undefined) === undefined,
    'a service worker handover reloads the page for the new build');
  check(await p.evaluate(() => sessionStorage.getItem('ftb_sw_reloaded')) !== null,
    'the handover stamps the session guard');

  // A second handover in the same session must NOT reload again: the
  // session stamp makes a reload loop impossible.
  await p.waitForTimeout(2500);
  await p.evaluate(() => {
    window.__marker3 = 1;
    navigator.serviceWorker.dispatchEvent(new Event('controllerchange'));
  });
  await p.waitForTimeout(3000);
  check(await p.evaluate(() => window.__marker3) === 1,
    'a second handover in the same session does not reload again');

  await browser.close();
  finish('update');
})().catch(e => { console.error('FATAL', e); process.exit(1); });

// Deploy nudge: the ftb-v207 push landed on main but Vercel never started a build for it; this commit re-triggers the deployment of the same tree.
