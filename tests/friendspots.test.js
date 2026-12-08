// A friend's spots you don't have yet: see them from home or Friends, add one
// or all of them to Want to Try. And an invite opened while signed out waits
// for sign-in, then follows the inviter and shows their spots.
const { BASE, check, launch, newPage, closeAllDialogs, finish } = require('./lib');

const CONNIE = {
  v: 2, id: 'connie12345', u: 'Connie', w: [], ts: Date.now(),
  picks: [
    { n: 'Tacos Chiwas', c: 'Mexican', r: 5, a: 'Phoenix', g: ['Birria quesatacos'] },
    { n: 'Pizzeria Bianco', c: 'Pizza', r: 5, a: 'Phoenix' },
    { n: 'Little Miss BBQ', c: 'BBQ', r: 4, a: 'Phoenix', g: ['Brisket'] },
  ],
};
const ME = [{ id: 'm1', name: 'Tacos Chiwas', cuisine: 'Mexican', status: 'want-to-try', tags: [], dateAdded: '2026-09-05', visits: [] }];

(async () => {
  const browser = await launch();

  // ── Already following Connie: home says what's new, one tap adds it all ──
  const me = await newPage(browser, { seed: ME });
  await me.route(/overpass|nominatim|place-info|open-meteo/, r => r.abort());
  await me.goto(`${BASE}/app.html`);
  await me.waitForTimeout(1500);
  await me.evaluate(c => { saveFriends([{ key: `id:${c.id}`, name: c.u, data: c, savedAt: Date.now() }]); renderFriendsFeedHome(); }, CONNIE);
  const nudge = await me.locator('.ff-new').innerText().catch(() => '');
  check(/Connie has 2 spots you don't have yet/.test(nudge), `home: what Connie has that you don't ("${nudge.trim()}")`);
  await me.click('.ff-new-see');
  await me.waitForTimeout(300);
  check(await me.locator('#guest-profile-overlay').isVisible(), 'See them opens her spots');
  check((await me.locator('#guest-profile-name').innerText()) === "Connie's spots", 'titled with her name');
  check(/On your list/.test(await me.locator('#guest-profile-list').innerText()), 'a spot you already have is marked');
  check(await me.locator('.guest-add').count() === 2, 'the others have an Add button');
  check(/Add all 2/.test(await me.locator('#guest-profile-addall').innerText()), 'and Add all says how many');
  await me.locator('.guest-add').first().click();
  await me.waitForTimeout(200);
  check(await me.evaluate(() => state.restaurants.some(r => r.name === 'Pizzeria Bianco' && r.status === 'want-to-try' && r.tags.includes('From a friend'))), 'Add puts it on Want to Try');
  check(await me.locator('#guest-profile-addall').isHidden(), 'one left: no Add all needed');
  check(await me.locator('.guest-add-been').count() === 1, 'each spot also offers Been there');
  await me.locator('.guest-add-been').first().click();
  await me.waitForTimeout(200);
  check(await me.evaluate(() => state.restaurants.find(r => r.name === 'Little Miss BBQ')?.status === 'visited'), 'Been there saves it to Been There, not Want to Try');
  check(await me.evaluate(() => state.restaurants.find(r => r.name === 'Little Miss BBQ')?.dishes?.some(d => d.name === 'Brisket' && d.verdict === 'want')), 'her go-to order comes along to try');
  await me.click('#guest-profile-close');
  await me.waitForTimeout(200);
  check(await me.locator('.ff-new').count() === 0, 'nothing new left: the nudge goes away');

  // Add all, from the Friends screen.
  await me.evaluate(c => {
    state.restaurants = state.restaurants.filter(r => r.id === 'm1'); saveData();
    openFoodieFriends();
  }, CONNIE);
  await me.waitForTimeout(400);
  check(/2 new spots/.test(await me.locator('.friend-spots').innerText()), 'Friends: the row says how many are new');
  await me.click('.friend-spots');
  await me.waitForTimeout(300);
  await me.click('#guest-profile-addall');
  await me.waitForTimeout(300);
  check(await me.evaluate(() => state.restaurants.length) === 3 && await me.locator('.guest-add').count() === 0, 'Add all adds every spot you were missing');
  await me.click('#guest-profile-close');
  await closeAllDialogs(me);
  await me.context().close();

  // ── Plan a meal from the sheet: a spot you save (or already have) offers
  // the food date planner with that spot picked, and the host picked as
  // your guest when you follow them ──
  const plan = await newPage(browser, { seed: ME });
  await plan.route(/overpass|nominatim|place-info|open-meteo/, r => r.abort());
  await plan.goto(`${BASE}/app.html`);
  await plan.waitForTimeout(1500);
  await plan.evaluate(c => { saveFriends([{ key: `id:${c.id}`, name: c.u, data: c, savedAt: Date.now() }]); openFriendSpots(c); }, CONNIE);
  await plan.waitForTimeout(300);
  check(await plan.locator('#guest-profile-overlay').isVisible(), 'plan: her spots open');
  check(await plan.locator('.guest-plan').count() === 1, 'plan: a spot you already have offers Plan a meal');
  check(await plan.locator('.guest-item', { hasText: 'Tacos Chiwas' }).locator('.guest-plan').count() === 1, 'plan: it sits on the row you already had');
  await plan.locator('.guest-add').first().click();
  await plan.waitForTimeout(300);
  check(await plan.evaluate(() => state.restaurants.some(r => r.name === 'Pizzeria Bianco' && r.status === 'want-to-try')), 'plan: the want saves first');
  check(await plan.locator('.guest-plan').count() === 2, 'plan: the just-saved want offers Plan a meal too');
  const biancoId = await plan.evaluate(() => state.restaurants.find(r => r.name === 'Pizzeria Bianco').id);
  const biancoPlan = plan.locator('.guest-item', { hasText: 'Pizzeria Bianco' }).locator('.guest-plan');
  check((await biancoPlan.getAttribute('data-id')) === biancoId, 'plan: the button carries your saved spot id');
  check((await biancoPlan.innerText()) === 'Plan a meal', 'plan: the button says Plan a meal');
  await biancoPlan.click();
  await plan.waitForTimeout(300);
  check(await plan.locator('#guest-profile-overlay').isHidden(), 'plan: the sheet closes behind the planner');
  check(await plan.locator('#foodie-plan-overlay').isVisible(), 'plan: the food date planner opens');
  check((await plan.locator('.fp-spot').inputValue()) === biancoId, 'plan: the planner has your just-saved spot picked');
  check((await plan.locator('.fp-friend').inputValue()) === 'id:connie12345', 'plan: the host is picked as your guest, since you follow her');
  check(/Connie, want to go to Pizzeria Bianco together\?/.test(await plan.locator('.fp-text').innerText()), 'plan: the invitation names her and the spot');
  await plan.click('.fp-close');
  await plan.waitForTimeout(200);
  check(await plan.locator('#foodie-plan-overlay').count() === 0, 'plan: the planner closes clean');
  await plan.context().close();

  // ── Same flow from a cave Want to Try link when the host is NOT your
  // friend yet: the plan still opens, spot picked, guest left open ──
  const CAVE = {
    v: 2, id: 'connie12345', u: 'Connie', picks: [], w: [], ts: Date.now(),
    wants: [{ n: 'Santo Agave', c: 'Mexican', a: 'Peoria, AZ' }],
  };
  const cave = await newPage(browser, { seed: [] });
  await cave.route(/overpass|nominatim|place-info|open-meteo/, r => r.abort());
  await cave.goto(`${BASE}/app.html`);
  await cave.waitForTimeout(1500);
  await cave.evaluate(c => openFriendSpots(c), CAVE);
  await cave.waitForTimeout(300);
  check(/Wants to try/.test(await cave.locator('#guest-profile-list').innerText()), 'cave plan: her want is labeled a want');
  check(await cave.locator('.guest-plan').count() === 0, 'cave plan: nothing to plan before you save it');
  await cave.locator('.guest-add').first().click();
  await cave.waitForTimeout(300);
  check(await cave.evaluate(() => state.restaurants.some(r => r.name === 'Santo Agave' && r.status === 'want-to-try' && r.notes === 'Connie wants to try it.')), 'cave plan: the want saves with the want note');
  const agavePlan = cave.locator('.guest-item', { hasText: 'Santo Agave' }).locator('.guest-plan');
  check(await agavePlan.count() === 1, 'cave plan: the saved want offers Plan a meal');
  const agaveId = await cave.evaluate(() => state.restaurants.find(r => r.name === 'Santo Agave').id);
  await agavePlan.click();
  await cave.waitForTimeout(300);
  check(await cave.locator('#foodie-plan-overlay').isVisible(), 'cave plan: the planner opens for a host who is not your friend');
  check((await cave.locator('.fp-spot').inputValue()) === agaveId, 'cave plan: the planner has the cave want picked');
  check((await cave.locator('.fp-friend').inputValue()) === '', 'cave plan: no friend is invented - the guest picker stays open');
  await cave.click('.fp-close');
  await cave.context().close();

  // ── Signed out: the invite waits for sign-in ──
  const g = await newPage(browser);
  await g.route(/overpass|nominatim|place-info|open-meteo/, r => r.abort());
  await g.addInitScript(() => { try { localStorage.setItem('ftb_test_auth_gate', '1'); } catch {} });
  const hash = await g.evaluate(c => '#profile=' + btoa(unescape(encodeURIComponent(JSON.stringify(c)))), CONNIE);
  await g.goto(`${BASE}/app.html?accept=1${hash}`);
  await g.waitForTimeout(2500);
  check(await g.locator('#guest-profile-overlay').isHidden(), 'signed out: the spots wait behind sign-in');
  const sub = await g.locator('#auth-overlay .auth-sub').innerText().catch(() => '');
  check(/Connie invited you!.*follow Connie/.test(sub), `the sign-in sheet says who invited them ("${sub}")`);
  // Signing in (simulated): the app picks the invite back up.
  await g.evaluate(() => { localStorage.removeItem('ftb_test_auth_gate'); window._ftbUid = 'newFriendUid1234'; closeAuthModal(); resumePendingInvite(); });
  await g.waitForTimeout(300);
  check(await g.evaluate(() => getFriends().some(f => f.name === 'Connie')), 'after sign-in they follow Connie');
  check((await g.locator('#guest-profile-name').innerText()) === 'Connie invited you 🐻' && await g.locator('.guest-add').count() === 3, 'and see all her spots to add');
  check(await g.evaluate(() => !localStorage.getItem('ftb_pending_invite_v1')), 'the invite is used up');

  await browser.close();
  finish('friendspots');
})();
