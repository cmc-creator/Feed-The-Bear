// Free trial, invite links and Manage subscription in the app (the server
// side is covered by trial.test.js; here /api is faked with page routes).
const { BASE, check, launch, newPage, finish, asGrizzly } = require('./lib');
asGrizzly(); // uses Grizzly-only features

(async () => {
  const browser = await launch();
  const p = await newPage(browser, { seed: [{ id: 'r1', name: 'The Mission', cuisine: 'Mexican', status: 'visited', tags: [], visits: [] }] });
  await p.route(/wikimedia|overpass|nominatim/, r => r.abort());
  let offer = { trial: true, days: 14 };
  let checkoutBody = null;
  let rewards = { grizzlyUntil: null, invites: 0 };
  await p.route('**/api/create-checkout**', async r => {
    if (r.request().method() === 'GET') return r.fulfill({ json: offer });
    checkoutBody = JSON.parse(r.request().postData());
    return r.fulfill({ json: { url: `${BASE}/app.html?checkout=stub` } });
  });
  await p.route('**/api/verify-session', r => {
    const { action } = JSON.parse(r.request().postData() || '{}');
    return r.fulfill(action === 'portal' ? { json: { url: `${BASE}/app.html?billing=stub` } } : { json: rewards });
  });

  // ── Opening a friend's invite link ──
  await p.goto(`${BASE}/app.html?ref=inviterABC123`);
  await p.waitForTimeout(2500);
  check(await p.evaluate(() => localStorage.getItem('ftb_ref_v1')) === 'inviterABC123', 'the invite is remembered');
  check(!/ref=/.test(p.url()), 'the address bar is cleaned up');
  check(/A friend invited you/.test(await p.locator('body').innerText()), 'they are told about the 14 free days');

  // Signed out: the standard 14-day trial is offered, invited or not.
  await p.evaluate(() => { document.querySelectorAll('.toast').forEach(t => t.remove()); openUpgradeModal(); });
  await p.waitForTimeout(300);
  check((await p.locator('#upgrade-cta-btn').innerText()) === 'Start my 14-day free trial', 'an invited friend sees the standard 14-day free trial');
  // The modal opens on Monthly (the cheapest first step); Yearly is one tap away.
  check(/Free for 14 days, then \$4\.99 a month/.test(await p.locator('#upgrade-footer').innerText()), 'the footer opens on the monthly price');
  await p.click('#upgrade-yearly-btn');
  check(/Free for 14 days, then \$53\.89 a year/.test(await p.locator('#upgrade-footer').innerText()), 'the footer says when billing starts');
  await p.evaluate(() => closeUpgradeModal());

  // ── Signed in ──
  await p.evaluate(() => {
    const u = { uid: 'me000000001', email: 'me@example.com', providerData: [{ providerId: 'password' }], getIdToken: async () => 'tok' };
    _auth = { currentUser: u };
    window._ftbUid = u.uid;
    localStorage.removeItem('ftb_ref_v1');
    updateAuthUI(u);
  });
  await p.evaluate(() => openUpgradeModal());
  await p.waitForTimeout(500);
  check((await p.locator('#upgrade-cta-btn').innerText()) === 'Start my 14-day free trial' && /14 days free/i.test(await p.locator('#upgrade-plan-badge').innerText()), 'a new member is offered 14 days free');
  await p.click('#upgrade-monthly-btn');
  check(/then \$4\.99 a month/.test(await p.locator('#upgrade-footer').innerText()), 'switching to monthly updates the price after the trial');
  await p.evaluate(() => closeUpgradeModal());
  offer = { trial: false, days: 0 };
  await p.evaluate(() => openUpgradeModal());
  await p.waitForTimeout(500);
  check((await p.locator('#upgrade-cta-btn').innerText()) === 'Upgrade to Grizzly' && /Cancel anytime/.test(await p.locator('#upgrade-footer').innerText()), 'someone who had a trial sees the normal price');
  await p.evaluate(() => { localStorage.setItem('ftb_ref_v1', 'inviterABC123'); });
  await p.click('#upgrade-cta-btn');
  await p.waitForTimeout(1200);
  check(checkoutBody?.ref === 'inviterABC123' && checkoutBody?.uid === 'me000000001', 'checkout carries the invite');

  // Back from checkout, the browser restores this page from its cache
  // with the button still frozen on "Opening secure checkout..."; the
  // pageshow hands it back so the upgrade can be retried or closed.
  await p.waitForFunction(() => typeof openUpgradeModal === 'function', null, { timeout: 15000 }).catch(() => {});
  await p.evaluate(() => openUpgradeModal());
  await p.waitForTimeout(300);
  const resetBtn = await p.evaluate(() => {
    const btn = document.getElementById('upgrade-cta-btn');
    btn.disabled = true;
    btn.textContent = 'Opening secure checkout...';
    window.dispatchEvent(new Event('pageshow'));
    return { disabled: btn.disabled, label: btn.textContent, want: _upgradeLabel() };
  });
  check(!resetBtn.disabled && resetBtn.label === resetBtn.want, `the restored page resets the checkout button (${JSON.stringify(resetBtn)})`);
  await p.evaluate(() => closeUpgradeModal());

  // A checkout that cannot start says so and hands the button back:
  // the session call answering with no checkout URL used to leave the
  // button sitting on "Opening secure checkout..." in silence (and a
  // missing URL navigated to a dead page).
  await p.route('**/api/create-checkout**', async r => {
    if (r.request().method() === 'GET') return r.fulfill({ json: offer });
    return r.fulfill({ status: 500, json: {} });
  });
  // The successful checkout above navigated the page, which dropped
  // the stubbed sign-in - put it back before driving this click.
  await p.evaluate(() => {
    const u = { uid: 'me000000001', email: 'me@example.com', providerData: [{ providerId: 'password' }], getIdToken: async () => 'tok' };
    _auth = { currentUser: u };
    window._ftbUid = u.uid;
  });
  await p.evaluate(() => openUpgradeModal());
  await p.waitForTimeout(300);
  await p.click('#upgrade-cta-btn');
  const failedToast = await p.waitForFunction(() => [...document.querySelectorAll('#toast-container .toast-title')].some(t => /Checkout failed/.test(t.textContent)), null, { timeout: 6000 }).then(() => true).catch(() => false);
  check(failedToast, 'a failed checkout start shows an error');
  const failedBtn = await p.evaluate(() => { const b = document.getElementById('upgrade-cta-btn'); return { disabled: b.disabled, label: b.textContent, want: _upgradeLabel() }; });
  check(!failedBtn.disabled && failedBtn.label === failedBtn.want, `and the button is handed back (${JSON.stringify(failedBtn)})`);
  check(p.url().startsWith(`${BASE}/app.html`), 'and the page never navigated away');
  await p.evaluate(() => closeUpgradeModal());

  // ── Inviting friends ──
  await p.goto(`${BASE}/app.html`);
  await p.waitForTimeout(2000);
  const sharing = p.evaluate(async () => {
    const u = { uid: 'me000000001', email: 'me@example.com', providerData: [{ providerId: 'password' }], getIdToken: async () => 'tok' };
    _auth = { currentUser: u };
    localStorage.setItem('ftb_user_v1', JSON.stringify({ name: 'Connie' }));
    let got = null;
    Object.defineProperty(navigator, 'share', { configurable: true, writable: true, value: async d => { got = d; } });
    await shareInvite();
    return got;
  });
  await p.click('#invite-who .invite-who-skip');
  const shared = await sharing;
  // One link: the free-month code plus your profile so they can follow you.
  check(/invite\.html\?ref=me000000001(&i=[a-z0-9]{16,32})?#profile=/.test(shared?.url || '') && /14 days of Grizzly free/.test(shared?.text || ''), `the invite shares your personal link (${shared?.url})`);

  // A free month from invites shows on the account.
  rewards = { grizzlyUntil: new Date(Date.now() + 20 * 864e5).toISOString(), invites: 2 };
  await p.evaluate(async () => {
    window._ftbPlan = 'grizzly';
    window._ftbUid = 'me000000001';
    await _checkInviteRewards();
    openAccountModal();
  });
  await p.waitForTimeout(300);
  check((await p.locator('#account-plan-badge').innerText()) === 'Grizzly - free month', 'a free month shows on the plan badge');
  check(/2 friends joined so far\. Free Grizzly until/.test(await p.locator('#account-invite-state').innerText()), 'the invite row counts friends who joined');
  check(await p.locator('#account-billing-row').isHidden(), 'no bill to manage on a free month');

  // A paying member can manage or cancel.
  rewards = { grizzlyUntil: null, invites: 2 };
  await p.evaluate(async () => { await _checkInviteRewards(); });
  check(await p.locator('#account-billing-row').isVisible(), 'a paying member sees Manage subscription');
  await p.click('#account-billing-row');
  await p.waitForURL(/billing=stub/, { timeout: 5000 }).catch(() => {});
  check(/billing=stub/.test(p.url()), 'it opens Stripe to change or cancel');
  check(p.errors.length === 0, `no page errors (${p.errors.slice(0, 2).join(' | ')})`);

  await browser.close();
  finish('invite');
})();
