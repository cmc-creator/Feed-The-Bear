// An account is required, and the free plan is small: signed out, the sign-in
// sheet covers the app, but its close button lets a visitor look around first
// (it asks again on the next visit); a free account gets 25 spots, and
// Friends, Dinner Vote, Bear Swipe and Today's Pick pitch Grizzly instead of opening.
const { BASE, check, launch, newPage, closeAllDialogs, finish } = require('./lib');

const SEED = [
  { id: 'r1', name: 'The Mission', cuisine: 'Mexican', status: 'visited', myRating: 5, tags: [], dateAdded: '2026-09-01', visits: [] },
  { id: 'r2', name: 'Pizzeria Bianco', cuisine: 'Pizza', status: 'want-to-try', tags: [], dateAdded: '2026-09-02', visits: [] },
  { id: 'r3', name: 'Tacos Chiwas', cuisine: 'Mexican', status: 'want-to-try', tags: [], dateAdded: '2026-09-03', visits: [] },
];

async function upgradeTitle (p) {
  await p.waitForSelector('#upgrade-overlay:not(.hidden)', { timeout: 3000 }).catch(() => {});
  return (await p.locator('#upgrade-title').innerText().catch(() => '')).trim();
}

(async () => {
  const browser = await launch();

  // ── Signed out: the sign-in sheet stays up ──
  let p = await newPage(browser, { seed: SEED });
  await p.addInitScript(() => localStorage.setItem('ftb_test_auth_gate', '1'));
  await p.goto(`${BASE}/app.html`);
  await p.waitForSelector('#auth-overlay.auth-required:not(.hidden)', { timeout: 15000 }).catch(() => {});
  const auth = p.locator('#auth-overlay');
  check(await auth.isVisible() && await auth.evaluate(el => el.classList.contains('auth-required')), 'signed out, the sign-in sheet covers the app');
  check(await p.locator('#auth-close-btn').isVisible(), 'it has a close button');
  check(/Create/.test(await p.locator('#auth-title').innerText()), 'it starts on creating an account');
  check(/spots on this phone come with you/.test(await p.locator('#auth-overlay .auth-sub').innerText()), 'someone with spots on the phone is told they come along');
  await p.locator('#auth-close-btn').click();
  check(await auth.isHidden(), 'the close button dismisses it without creating a profile');
  await p.evaluate(() => openAuthModal());
  check(await auth.isVisible(), 'and it can be opened again to sign up');
  await p.keyboard.press('Escape');
  await p.waitForTimeout(200);
  check(await auth.isHidden(), 'Escape dismisses it too');
  await p.evaluate(() => openAuthModal());
  check(await auth.isVisible(), 'and it opens again after Escape');
  check(await p.locator('.auth-tab[data-auth-mode="signup"]').evaluate(e => e.classList.contains('active')), 'the Create account tab is highlighted');
  await p.locator('.auth-tab[data-auth-mode="signin"]').click();
  check(await p.locator('#auth-title').innerText() === 'Welcome back' && await p.locator('#auth-submit-btn').innerText() === 'Sign In', 'the Sign in tab switches to signing in');
  check(await p.locator('#auth-forgot-btn').isVisible(), 'signing in offers Forgot password');
  await p.locator('.auth-tab[data-auth-mode="signup"]').click();
  check(await p.locator('#auth-forgot-btn').isHidden(), 'creating an account hides Forgot password');

  // Typing an existing account under Create account says so, right there:
  // no silent switch to Sign in and no surprise sign-in with that password.
  await p.evaluate(() => {
    window._calls = [];
    window.fbSignUpEmail = async () => { window._calls.push('up'); const e = new Error('in use'); e.code = 'auth/email-already-in-use'; throw e; };
    window.fbSignInEmail = async () => { window._calls.push('in'); };
  });
  await p.fill('#auth-email', 'me@example.com');
  await p.fill('#auth-password', 'password123');
  await p.locator('#auth-submit-btn').click();
  await p.waitForTimeout(300);
  check(await p.evaluate(() => window._calls.join(',')) === 'up', 'an existing email under Create account is not signed in behind the scenes');
  check(await auth.evaluate(el => el.dataset.mode) === 'signup', 'and the sheet stays on Create account');
  check(/already has an account/.test(await p.locator('#auth-error').innerText()), 'with a plain message saying the account exists');
  await p.locator('.auth-error-btn').click();
  check(await auth.evaluate(el => el.dataset.mode) === 'signin', 'its Sign in button takes them to Sign in');

  // A failed sign-in says exactly why, inside the sheet, with the fix.
  let why = 'none';
  await p.route('**/api/signin-help', r => r.fulfill({ json: { status: why } }));
  await p.evaluate(() => {
    window.fbSignInEmail = async () => { const e = new Error('bad'); e.code = 'auth/invalid-credential'; throw e; };
    window._sentReset = '';
    _auth.sendPasswordResetEmail = async email => { window._sentReset = email; };
  });
  const tryIn = async () => {
    // The stubbed sign-in above succeeded, and a successful sign-in closes
    // the sheet (it is dismissible in required mode too, ftb-v240) - reopen
    // it before driving the failed-sign-in flows below.
    if (await auth.isHidden()) await p.evaluate(() => openAuthModal());
    await p.locator('.auth-tab[data-auth-mode="signin"]').click(); await p.fill('#auth-email', 'me@example.com'); await p.fill('#auth-password', 'password123'); await p.locator('#auth-submit-btn').click(); await p.waitForTimeout(400);
  };
  await tryIn();
  check(await p.locator('#auth-error').isVisible() && /no account for me@example.com/.test(await p.locator('#auth-error').innerText()), 'no account: says so in the sheet');
  await p.locator('.auth-error-btn').click();
  check(await auth.evaluate(el => el.dataset.mode) === 'signup', 'and its button switches to Create account');
  why = 'google';
  await tryIn();
  check(/signs in with Google/.test(await p.locator('#auth-error').innerText()) && /Continue with Google/.test(await p.locator('.auth-error-btn').innerText()), 'a Google account: says to use Google, with the button');
  why = 'password';
  await tryIn();
  check(/Wrong password for me@example.com/.test(await p.locator('#auth-error').innerText()), 'wrong password: says so');
  await p.locator('.auth-error-btn').click();
  await p.waitForTimeout(200);
  check(await p.evaluate(() => window._sentReset) === 'me@example.com' && /Sent! Check me@example.com/.test(await p.locator('#auth-error').innerText()), 'and Reset my password sends the email and says so');
  check(await p.evaluate(() => getComputedStyle(document.getElementById('toast-container')).zIndex) > await p.evaluate(() => getComputedStyle(document.getElementById('auth-overlay')).zIndex), 'messages show above the sign-in sheet');
  await p.close();

  // The sheet fits a small phone, with no sideways scrolling.
  p = await newPage(browser, { seed: SEED, viewport: { width: 320, height: 640 } });
  await p.addInitScript(() => localStorage.setItem('ftb_test_auth_gate', '1'));
  await p.goto(`${BASE}/app.html`);
  await p.waitForSelector('#auth-overlay.auth-required:not(.hidden)', { timeout: 15000 }).catch(() => {});
  const fit = await p.evaluate(() => { const r = document.querySelector('#auth-overlay .auth-card').getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth && document.documentElement.scrollWidth <= innerWidth; });
  check(fit, 'the sign-in sheet fits a 320px-wide phone');
  await p.close();

  // ── Signed in on this phone before: opens on Sign in with the email filled ──
  p = await newPage(browser, { seed: SEED });
  await p.addInitScript(() => { localStorage.setItem('ftb_test_auth_gate', '1'); localStorage.setItem('ftb_last_account_v1', 'me@example.com'); });
  await p.goto(`${BASE}/app.html`);
  await p.waitForSelector('#auth-overlay.auth-required:not(.hidden)', { timeout: 15000 }).catch(() => {});
  check(await p.locator('#auth-title').innerText() === 'Welcome back', 'a returning phone opens on Sign in');
  check(await p.inputValue('#auth-email') === 'me@example.com', 'with their email already filled in');
  check(/Welcome back/.test(await p.locator('#auth-overlay .auth-sub').innerText()), 'and says welcome back');
  await p.close();

  // ── Free account: 25 spots and the Grizzly-only features ──
  p = await newPage(browser, { seed: SEED });
  await p.goto(`${BASE}/app.html`);
  await p.waitForTimeout(2000);
  await p.evaluate(() => { window._ftbUid = 'freeUser000001'; window._ftbPlan = 'free'; renderAll(); });
  check(await p.evaluate(() => FREE_RESTAURANT_LIMIT) === 25, 'a free account holds 25 spots');

  for (const [label, run, title] of [
    ['Dinner Vote', () => runToolAction('rooms'), 'End the "where should we eat" debate'],
    ['Swipe to Decide', () => runToolAction('swipe'), 'Find out what you are craving'],
  ]) {
    await closeAllDialogs(p);
    await p.evaluate(run);
    check(await upgradeTitle(p) === title, `${label} pitches Grizzly for a free account`);
    check(await p.locator('#friends-overlay, #dinner-rooms-overlay, #swipe-overlay').evaluateAll(els => els.every(e => e.classList.contains('hidden'))), `${label} does not open`);
  }
  await closeAllDialogs(p);
  await p.evaluate(() => runToolAction('friends'));
  check(await p.locator('#friends-overlay').isVisible(), 'a free account can open Friends (to find the one friend it can follow)');
  // Inviting is free for everyone: it asks who it's for, no upgrade wall.
  await closeAllDialogs(p);
  await p.evaluate(() => { saveUserProfile({ ...(loadUserProfile() || {}), name: 'Connie' }); inviteFriend(); });
  await p.waitForTimeout(300);
  check(await p.locator('#invite-who').isVisible() && !(await p.locator('#upgrade-overlay:not(.hidden)').count()), 'a free account can invite friends');
  await p.evaluate(() => document.getElementById('invite-who')?.remove());

  await closeAllDialogs(p);
  check(!!(await p.evaluate(() => followFriend({ id: 'abc', u: 'Sam', picks: [], w: [] }))) && await p.evaluate(() => getFriends().length) === 1, 'a free account can follow one friend');
  check(await p.evaluate(() => followFriend({ id: 'def', u: 'Alex', picks: [], w: [] })) === null && await p.evaluate(() => getFriends().length) === 1, 'but not a second');
  await p.evaluate(() => unfollowFriend('id:abc'));

  await closeAllDialogs(p);
  const shown = await p.evaluate(() => showLocalDailyPick());
  if (shown) {
    check(/unlock it with Grizzly/.test(await p.locator('#ai-rec-text').innerText()) && !/Tacos Chiwas|Pizzeria Bianco|The Mission/.test(await p.locator('#ai-rec-text').innerText()), "Today's Pick is locked and doesn't give the pick away");
    await p.evaluate(() => document.getElementById('ai-rec-banner').click());
    check(await upgradeTitle(p) === "Today's Pick, every meal", "tapping Today's Pick pitches Grizzly");
  }

  await p.evaluate(() => openMobileHub());
  await p.waitForTimeout(300);
  check(await p.locator('.hub-tile[data-tool="friends"] .hub-lock, .hub-card[data-tool="friends"] .hub-lock').count() === 0, 'Friends has no lock in the hub (free accounts follow one friend)');
  check(await p.locator('.hub-tile[data-tool="rooms"] .hub-lock, .hub-card[data-tool="rooms"] .hub-lock').count() > 0, 'Dinner Vote still carries a GRIZZLY badge');
  await p.evaluate(() => closeMobileHub());

  // ── Grizzly: everything opens ──
  await closeAllDialogs(p);
  await p.evaluate(() => { window._ftbPlan = 'grizzly'; renderAll(); });
  await p.evaluate(() => runToolAction('friends'));
  check(await p.locator('#friends-overlay').isVisible(), 'Friends opens for Grizzly');
  await closeAllDialogs(p);
  await p.evaluate(() => runToolAction('rooms'));
  check(await p.locator('#dinner-rooms-overlay').isVisible(), 'Dinner Vote opens for Grizzly');
  await closeAllDialogs(p);
  if (await p.evaluate(() => showLocalDailyPick())) {
    check(/Tacos Chiwas|Pizzeria Bianco|The Mission/.test(await p.locator('#ai-rec-text').innerText()), "Grizzly sees Today's Pick");
  }

  check(!p.errors.length, `no page errors (${p.errors.slice(0, 3).join(' | ')})`);
  await browser.close();
  finish('signin');
})();
