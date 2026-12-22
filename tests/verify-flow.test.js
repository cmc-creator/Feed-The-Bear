// A new signup can use the diary right away and verifies in the background:
// the verify screen is a reminder (not a wall), cloud sync stays gated until
// verified, the joined email fires only after confirmation, and a server skip
// over the free limit shows the Grizzly upsell instead of failing silently.
const { BASE, check, launch, newPage, finish } = require('./lib');

const spot = (id, name) => ({ id, name, status: 'visited', tags: [], dishes: [], visits: [], updatedAt: 1 });

(async () => {
  const browser = await launch();
  const p = await newPage(browser, { seed: [spot('guest', 'Guest spot')] });
  await p.route('https://www.gstatic.com/firebasejs/**', r => r.fulfill({ contentType: 'text/javascript', body: '' }));
  await p.route(/overpass|nominatim|open-meteo/, r => r.abort());
  const saveSpotsCalls = [];
  const pushCalls = [];
  let saveSpotsReply = { saved: 1, skipped: 0, removed: 0, limit: 25, plan: 'free' };
  let placeInfoGate = false;
  await p.route('**/api/**', r => {
    const url = r.request().url();
    if (url.includes('/api/save-spots')) {
      saveSpotsCalls.push(1);
      return r.fulfill({ json: saveSpotsReply });
    }
    if (url.includes('/api/place-info') && placeInfoGate) {
      return r.fulfill({ status: 403, json: { error: 'Verify your email to look places up. Check your inbox for the link.' } });
    }
    if (url.includes('/api/push')) {
      try { pushCalls.push(JSON.parse(r.request().postData() || '{}').action); } catch { pushCalls.push('?'); }
      return r.fulfill({ json: { ok: true } });
    }
    return r.fulfill({ json: { plan: 'free', following: [], followers: [] } });
  });
  await p.route('**/api/delete-account', r => r.fulfill({ json: { deleted: true } }));
  await p.addInitScript(() => {
    window.__cloud = {};
    window.__loadError = false;
    window.__deferLoad = false;
    window.__verifyNow = false;
    window.__makeUser = (uid, email, opts = {}) => {
      const created = opts.created || new Date().toISOString();
      const user = {
        uid, email,
        emailVerified: !!opts.verified,
        metadata: { creationTime: created, lastSignInTime: created },
        providerData: [],
        getIdToken: async () => 'test-token',
        sendEmailVerification: async () => {},
        reload: async () => { if (window.__verifyNow) user.emailVerified = true; },
      };
      return user;
    };
    const auth = {
      currentUser: null,
      setPersistence: async () => {},
      onAuthStateChanged (fn) { window.__observer = fn; queueMicrotask(() => fn(null)); return () => {}; },
      async signOut () { this.currentUser = null; window.__observer(null); },
      async createUserWithEmailAndPassword (email, password) {
        window.__accounts = window.__accounts || {};
        if (window.__accounts[email]) throw Object.assign(new Error('The email address is already in use by another account.'), { code: 'auth/email-already-in-use' });
        const user = window.__makeUser('uid-' + email, email, {});
        window.__accounts[email] = user;
        auth.currentUser = user;
        window.__testUser = user;
        // Live, the listener's own verify screen lands only after its
        // account-switch work settles, so the sign-up moment belongs to
        // the submit handler. __observerDelay holds the listener back so
        // the test can see which of the two presents the verify screen.
        const delay = window.__observerDelay || 0;
        if (delay) setTimeout(() => window.__observer(user), delay); else window.__observer(user);
        return { user };
      },
      async signInWithEmailAndPassword (email, password) {
        const user = (window.__accounts || {})[email];
        if (!user) throw Object.assign(new Error('There is no user record corresponding to this identifier.'), { code: 'auth/user-not-found' });
        auth.currentUser = user;
        window.__testUser = user;
        window.__observer(user);
        return { user };
      },
    };
    const db = {
      doc: path => ({
        get: async () => ({ exists: !!window.__cloud[path]?.profile, data: () => window.__cloud[path]?.profile || {} }),
        set: async () => {},
      }),
      collection: path => ({
        get: async () => ({ docs: (window.__cloud[path] || []).map(data => ({ data: () => data })) }),
      }),
      batch: () => {
        const paths = [];
        return { set: doc => paths.push(doc), delete: doc => paths.push(doc), commit: async () => window.__writes.push(paths) };
      },
    };
    window.firebase = {
      initializeApp () {},
      auth: Object.assign(() => auth, { GoogleAuthProvider: class {}, Auth: { Persistence: { LOCAL: 'local' } } }),
      firestore: () => db,
    };
    window.__signIn = (uid, opts = {}) => {
      const created = opts.created || '2026-11-10T22:00:00Z'; // after the verification cutoff
      const user = window.__makeUser(uid, `${uid}@example.test`, { ...opts, created });
      auth.currentUser = user;
      window.__testUser = user;
      window.__observer(user);
      return window._sessionTaskForTest();
    };
  });
  await p.goto(`${BASE}/app.html`);
  await p.waitForFunction(() => typeof window.__observer === 'function' && window._ftbAuthReady === true);
  await p.evaluate(() => { window._sessionTaskForTest = () => _sessionTask; });

  // ── 1. New unverified signup: reminder shows, diary still loads ──
  await p.evaluate(() => window.__signIn('newbie1'));
  await p.waitForFunction(() => !document.getElementById('auth-verify').classList.contains('hidden'));
  check(await p.evaluate(() => state.restaurants.some(r => r.id === 'guest')), 'unverified signup still gets the diary (guest spot adopted)');
  check(await p.evaluate(() => !!document.getElementById('auth-verify-later')), 'verify screen offers Continue to my diary');

  // ── 2. Dismiss to the diary ──
  await p.evaluate(() => document.getElementById('auth-verify-later').click());
  await p.waitForFunction(() => document.getElementById('auth-overlay').classList.contains('hidden'));
  check(true, 'Continue to my diary closes the verify screen');

  // ── 2b. A reload does not bring the reminder back ──
  await p.reload();
  await p.waitForFunction(() => typeof window.__observer === 'function' && window._ftbAuthReady === true);
  await p.evaluate(() => { window._sessionTaskForTest = () => _sessionTask; });
  await p.evaluate(() => window.__signIn('newbie1'));
  await p.waitForTimeout(600);
  check(await p.evaluate(() => document.getElementById('auth-verify').classList.contains('hidden') && document.getElementById('auth-overlay').dataset.mode !== 'verify'), 'verify reminder stays dismissed after a reload');
  check(await p.evaluate(() => window._ftbVerifyDismissed === true), 'and the dismissal is remembered for the session');

  // ── 2c. The X closes the verify screen too ──
  await p.evaluate(async () => { await fbSignOut(); });
  await p.evaluate(() => window.__signIn('newbie1'));
  await p.waitForFunction(() => !document.getElementById('auth-verify').classList.contains('hidden'));
  await p.locator('#auth-close-btn').click();
  await p.waitForFunction(() => document.getElementById('auth-overlay').classList.contains('hidden'));
  check(true, 'the X closes the verify screen');
  check(await p.evaluate(() => sessionStorage.getItem('ftb_verify_dismissed_v1') === 'newbie1'), 'and that close counts as dismissing the reminder');

  // ── 2d. Escape closes the verify screen too ──
  await p.evaluate(async () => { await fbSignOut(); });
  await p.evaluate(() => window.__signIn('newbie1'));
  await p.waitForFunction(() => !document.getElementById('auth-verify').classList.contains('hidden'));
  await p.keyboard.press('Escape');
  await p.waitForFunction(() => document.getElementById('auth-overlay').classList.contains('hidden'));
  check(true, 'Escape closes the verify screen');

  // ── 2e. A backdrop tap closes the verify screen too ──
  await p.evaluate(async () => { await fbSignOut(); });
  await p.evaluate(() => window.__signIn('newbie1'));
  await p.waitForFunction(() => !document.getElementById('auth-verify').classList.contains('hidden'));
  await p.mouse.click(5, 5);
  await p.waitForFunction(() => document.getElementById('auth-overlay').classList.contains('hidden'));
  check(true, 'a backdrop tap closes the verify screen');

  // ── 2f. A place lookup that hits the gate explains itself, once ──
  placeInfoGate = true;
  await p.evaluate(() => { window.__resent = false; window.__testUser.sendEmailVerification = async () => { window.__resent = true; }; });
  await p.evaluate(() => apiGet('/api/place-info?mode=search&q=Testaurant'));
  await p.waitForFunction(() => document.querySelector('#toast-container')?.innerText.includes('Verify your email to unlock place lookups'), null, { timeout: 10000 });
  check(true, 'a gated lookup shows one plain note about verifying');
  check(await p.evaluate(() => document.querySelector('.cub-say-act')?.textContent === 'Resend the email'), 'with a Resend the email button');
  await p.locator('.cub-say-act').click();
  await p.waitForFunction(() => window.__resent === true);
  check(true, 'and the button resends the verification email');
  placeInfoGate = false;

  // ── 2g. Sign-up through the real form: the verify screen is the outcome ──
  // Regression pin for the silent sign-up: the submit handler showed the
  // verify screen and its own finally block then reset the sheet to the
  // sign-up form, so a brand-new member got "Signing you in..." and then
  // the untouched form back - no screen, no word. The listener is held
  // back here, so whatever is on the sheet is what the submit itself left.
  await p.evaluate(async () => { await fbSignOut(); });
  await p.evaluate(() => { window.__observerDelay = 2500; openAuthModal(); _setAuthMode('signup'); });
  await p.fill('#auth-email', 'brandnew@example.test');
  await p.fill('#auth-password', 'password123');
  await p.click('#auth-submit-btn');
  await p.waitForFunction(() => document.getElementById('auth-overlay').dataset.mode === 'verify' && !document.getElementById('auth-verify').classList.contains('hidden'), null, { timeout: 1500 });
  check(true, 'sign-up through the form lands on the verify screen, not back on the form');
  check(await p.evaluate(() => document.getElementById('auth-verify-email').textContent === 'brandnew@example.test'), 'and the verify screen names the new account');
  check(await p.evaluate(() => document.getElementById('auth-submit-btn').textContent === 'Create Profile'), 'and the submit button is not left sitting on Signing you in...');
  await p.waitForTimeout(3200); // the held-back listener lands and settles
  check(await p.evaluate(() => document.getElementById('auth-overlay').dataset.mode === 'verify' && !document.getElementById('auth-verify').classList.contains('hidden')), 'and the verify screen is still up once the listener settles');
  await p.evaluate(() => { window.__observerDelay = 0; });
  await p.evaluate(() => document.getElementById('auth-verify-later').click());
  await p.waitForFunction(() => document.getElementById('auth-overlay').classList.contains('hidden'));
  check(true, 'Continue to my diary opens the diary from the sign-up verify screen');

  // ── 2h. The same email again through the form: a plain word, in place ──
  await p.evaluate(async () => { await fbSignOut(); });
  await p.evaluate(() => { openAuthModal(); _setAuthMode('signup'); });
  await p.fill('#auth-email', 'brandnew@example.test');
  await p.fill('#auth-password', 'password123');
  await p.click('#auth-submit-btn');
  await p.waitForFunction(() => document.getElementById('auth-error').textContent.includes('already has an account'), null, { timeout: 5000 });
  check(true, 'signing up again with the same email says so in place');
  check(await p.evaluate(() => document.getElementById('auth-overlay').dataset.mode === 'signup'), 'and the sheet stays on Create account (no silent flip)');
  // Leave the new (still unverified) account signed in for the sync checks.
  await p.evaluate(async () => { await firebase.auth().signInWithEmailAndPassword('brandnew@example.test', 'password123'); });

  // ── 3. Save a spot locally: no cloud sync while unverified ──
  await p.waitForFunction(() => typeof photosReadyForSync === 'function' && photosReadyForSync());
  await p.evaluate(async () => {
    state.restaurants.push({ id: 'local1', name: 'Local spot', status: 'visited', tags: [], dishes: [], visits: [], updatedAt: 1 });
    await fbSaveRestaurants(window._ftbUid, state.restaurants);
  });
  check(saveSpotsCalls.length === 0, 'unverified account does not call save-spots (cloud sync gated)');
  check(await p.evaluate(() => state.restaurants.some(r => r.id === 'local1')), 'spot is saved locally while unverified');

  // ── 4. Sign out and back in: reminder shows again ──
  await p.evaluate(async () => { await fbSignOut(); });
  await p.evaluate(() => window.__signIn('newbie1'));
  await p.waitForFunction(() => !document.getElementById('auth-verify').classList.contains('hidden'));
  check(true, 'verify reminder shows again on the next sign-in');

  // ── 5. Verify: joined email fires, local spots sync ──
  await p.evaluate(() => { window.__verifyNow = true; });
  await p.evaluate(() => document.getElementById('auth-verify-check').click());
  await p.waitForFunction(() => document.getElementById('auth-overlay').classList.contains('hidden'));
  await p.waitForFunction(() => window.__testUser.emailVerified === true);
  await p.waitForTimeout(500); // joined email is fire-and-forget
  check(pushCalls.includes('joined'), 'joined email fires once the inbox is confirmed');
  await p.evaluate(async () => { await fbSaveRestaurants(window._ftbUid, state.restaurants); });
  check(saveSpotsCalls.length >= 1, 'verified account syncs local spots to the cloud');

  // ── 6. Server skip over the free limit: toast + upsell, once ──
  saveSpotsReply = { saved: 0, skipped: 2, removed: 0, limit: 25, plan: 'free' };
  await p.evaluate(async () => {
    for (let i = 0; i < 26; i++) state.restaurants.push({ id: 'x' + i, name: 'Spot ' + i, status: 'visited', tags: [], dishes: [], visits: [], updatedAt: 1 });
    await fbSaveRestaurants(window._ftbUid, state.restaurants);
  });
  // The toast queues behind any toast already showing, so wait for it.
  await p.waitForFunction(() => document.body.innerText.includes('Cub limit reached'), null, { timeout: 8000 });
  check(true, 'server skip shows the Cub limit reached toast');
  check(await p.evaluate(() => !document.getElementById('upgrade-overlay').classList.contains('hidden')), 'server skip opens the Grizzly upsell');
  await p.evaluate(() => closeUpgradeModal());
  await p.evaluate(async () => { await fbSaveRestaurants(window._ftbUid, state.restaurants); });
  check(await p.evaluate(() => document.getElementById('upgrade-overlay').classList.contains('hidden')), 'upsell does not reopen on every background sync');

  await browser.close();
  finish('verify-flow');
})();
