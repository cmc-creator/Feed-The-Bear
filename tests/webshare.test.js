// Regression: sharing a website into FTB must open the form with a real
// name, survive a reload (the share is stashed until saved or closed),
// and stay closed once the form is closed on purpose.
const { BASE, check, launch, newPage, finish } = require('./lib');

const vis = p => p.evaluate(() => {
  const mo = document.getElementById('modal-overlay');
  return !!mo && !mo.classList.contains('hidden') && getComputedStyle(mo).display !== 'none';
});

(async () => {
  const browser = await launch();
  const seed = [{ id: 'r1', name: 'Taco Cafe', status: 'visited', tags: [], visits: [], dishes: [] }];
  const site = 'https://www.salvatoresitalian.com/menu';

  // 1. Native-app shape: ?text= carries "Name\nURL" (what Chrome hands over).
  const p = await newPage(browser, { seed });
  await p.route(/overpass|nominatim|open-meteo|googleapis|firebase|gstatic/, r => r.abort());
  await p.goto(`${BASE}/app.html?text=${encodeURIComponent("Salvatore's Italian\n" + site)}`, { waitUntil: 'load' });
  await p.waitForTimeout(1200);
  check(await vis(p), 'website share opens the add form');
  check((await p.inputValue('#form-name')) === "Salvatore's Italian", 'the name comes from the shared text, not "Shared Place"');
  check((await p.inputValue('#form-website')) === site, 'the website is filled in');
  check(await p.evaluate(() => !!localStorage.getItem('ftb_pending_webshare_v1')), 'the share is stashed so a reload cannot lose it');

  // 2. A reload (what the app/update refresh does) brings the share back.
  await p.reload({ waitUntil: 'load' });
  await p.waitForTimeout(1200);
  check(await vis(p), 'after a reload the shared place opens again');
  check((await p.inputValue('#form-name')) === "Salvatore's Italian", 'the re-opened form kept the name');

  // 3. Closing on purpose clears it: no resurrection on the next load.
  await p.click('#modal-cancel-btn');
  await p.waitForTimeout(300);
  check(await p.evaluate(() => !localStorage.getItem('ftb_pending_webshare_v1')), 'closing the form clears the stash');
  await p.reload({ waitUntil: 'load' });
  await p.waitForTimeout(1200);
  check(!(await vis(p)), 'a closed share does not come back');
  await p.close();

  // 4. PWA shape: ?title=&url= still opens with the title.
  const p2 = await newPage(browser, { seed });
  await p2.route(/overpass|nominatim|open-meteo|googleapis|firebase|gstatic/, r => r.abort());
  await p2.goto(`${BASE}/app.html?title=${encodeURIComponent("Luigi's - Pizza & Pasta")}&url=${encodeURIComponent(site)}`, { waitUntil: 'load' });
  await p2.waitForTimeout(1200);
  check(await vis(p2), 'PWA share opens the add form');
  check((await p2.inputValue('#form-name')) === "Luigi's", 'the title is trimmed to the place name as before');
  await p2.close();

  // 5. A resume while the form is already open must not reset it:
  // reopening the form wipes everything typed so far.
  const p3 = await newPage(browser, { seed });
  await p3.route(/overpass|nominatim|open-meteo|googleapis|firebase|gstatic/, r => r.abort());
  await p3.goto(`${BASE}/app.html?text=${encodeURIComponent("Salvatore's Italian\n" + site)}`, { waitUntil: 'load' });
  await p3.waitForTimeout(1200);
  check(await vis(p3), 'a fresh share opens the form again');
  await p3.fill('#form-name', 'Typed By Hand');
  const resumed = await p3.evaluate(() => (typeof resumeWebShare === 'function' ? resumeWebShare() : 'unavailable'));
  check(resumed === true, 'resume while the form is open reports the share handled');
  check((await p3.inputValue('#form-name')) === 'Typed By Hand', 'resume while open does not reset what was typed');
  await p3.close();

  // 6. The update check must never reload while a share is waiting to
  // be saved: fake a newer build live, plant a waiting share after
  // boot, and watch for a reload when the 4s check fires.
  const p4 = await newPage(browser, { seed });
  await p4.route(/overpass|nominatim|open-meteo|googleapis|firebase|gstatic/, r => r.abort());
  await p4.route(/\/sw\.js\?v=/, r => r.fulfill({ status: 200, contentType: 'text/javascript', body: "const CACHE = 'ftb-v999';" }));
  let navs = 0;
  p4.on('framenavigated', f => { if (f === p4.mainFrame()) navs++; });
  await p4.goto(`${BASE}/app.html`, { waitUntil: 'load' });
  await p4.waitForTimeout(1500);
  await p4.evaluate(() => localStorage.setItem('ftb_pending_webshare_v1', JSON.stringify({ title: 'Taco Place', url: 'https://example.com', text: '', at: Date.now() })));
  const navsBeforeCheck = navs;
  await p4.waitForTimeout(5000);
  check(navs === navsBeforeCheck, 'update check does not reload while a share is waiting');
  check(await p4.evaluate(() => !!localStorage.getItem('ftb_pending_webshare_v1')), 'the waiting share survives the update check');
  await p4.close();

  // 7. The real-phone sequence that ate shares in the wild: the share
  // opens the form, then sign-in settling hides every dialog on the
  // screen (clearAccountUI, firebase boot), and the place never comes
  // back. When the account switch finishes, the share must reopen.
  const p5 = await newPage(browser, { seed });
  await p5.route(/overpass|nominatim|open-meteo|googleapis|firebase|gstatic/, r => r.abort());
  await p5.goto(`${BASE}/app.html?text=${encodeURIComponent("Salvatore's Italian\n" + site)}`, { waitUntil: 'load' });
  await p5.waitForTimeout(1200);
  check(await vis(p5), 'share opens the form before sign-in settles');
  await p5.evaluate(() => {
    document.querySelectorAll('[role="dialog"]:not(#auth-overlay)').forEach(el => el.classList.add('hidden'));
  });
  check(!(await vis(p5)), 'sign-in settling hides the share form (the wild bug)');
  const switched = await p5.evaluate(async () => {
    if (typeof switchAccountData !== 'function') return 'unavailable';
    try { await switchAccountData('', () => true); return 'done'; } catch (e) { return 'threw: ' + e.message; }
  });
  check(switched === 'done', 'the account switch completes (' + switched + ')');
  await p5.waitForTimeout(300);
  check(await vis(p5), 'after sign-in settles the share form is back');
  check((await p5.inputValue('#form-name')) === "Salvatore's Italian", 'the restored form kept the shared name');
  await p5.close();

  // 7b. The Cub's social share died one layer deeper on the same cold
  // start: clearAccountUI also calls Cub.resetSession(), whose close
  // deleted the Cub's own share stash, and the switch's completion pass
  // only resumed the website form above. A TikTok share opened the
  // sheet, the reset closed it and ate the stash, and nothing ever came
  // back (Connie, 2026-12-07: "it opened the app and went to the
  // homepage"). The reset must keep the stash, and the completed switch
  // must reopen the sheet.
  const p5b = await newPage(browser, { seed });
  await p5b.route(/overpass|nominatim|open-meteo|googleapis|firebase|gstatic/, r => r.abort());
  // The lookup hangs in flight (the real one takes seconds: TikTok,
  // Gemini, Places) - the race needs it still reading when the reset hits.
  await p5b.route(/\/api\/link-spot/, async r => {
    await new Promise(done => setTimeout(done, 4000));
    await r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ caption: '', guess: { name: 'La Tante DC 10 Restaurant', city: 'Accra', dish: '' }, places: [{ name: 'La Tante DC 10 Restaurant', address: 'Airport Area, Accra, Ghana', lat: 5.6, lng: -0.17, rating: 4.2, website: '', type: 'restaurant' }], error: '' }) });
  });
  await p5b.goto(`${BASE}/app.html?text=${encodeURIComponent('https://www.tiktok.com/t/ZPNnxhyQx/')}`, { waitUntil: 'load' });
  await p5b.waitForTimeout(1200);
  const cubVis = p => p.evaluate(() => {
    const s = document.getElementById('quick-add-overlay');
    return !!s && !s.classList.contains('hidden');
  });
  check(await cubVis(p5b), 'a shared TikTok post opens the Cub sheet');
  check(await p5b.evaluate(() => !!localStorage.getItem('ftb_pending_share_v1')), 'the Cub share is stashed');
  await p5b.evaluate(() => window.Cub.resetSession());
  check(!(await cubVis(p5b)), 'the account reset closes the Cub sheet');
  check(await p5b.evaluate(() => !!localStorage.getItem('ftb_pending_share_v1')), 'the reset no longer eats the Cub share stash');
  const cubSwitched = await p5b.evaluate(async () => {
    if (typeof switchAccountData !== 'function') return 'unavailable';
    try { await switchAccountData('', () => true); return 'done'; } catch (e) { return 'threw: ' + e.message; }
  });
  check(cubSwitched === 'done', 'the account switch completes with a Cub share waiting (' + cubSwitched + ')');
  await p5b.waitForTimeout(300);
  check(await cubVis(p5b), 'after sign-in settles the Cub sheet is back with the shared post');
  await p5b.close();

  // 7c. Connie's Facebook share while signed out (2026-12-17): a social
  // share whose lookup is walled ("Sign in to look places up") falls
  // back to the full form - and that handoff used to delete the only
  // copy of the share (moreDetails closed the sheet, eating the Cub's
  // stash, and nothing stashed the form). Sign-in settling then hid the
  // form for the account switch, the resume pass found nothing, and the
  // post was gone for good. The handoff must move the share into the
  // form's stash, and the finished switch must reopen the form with the
  // shared link still in it.
  const p5c = await newPage(browser, { seed });
  await p5c.route(/overpass|nominatim|open-meteo|googleapis|firebase|gstatic/, r => r.abort());
  await p5c.route(/\/api\/link-spot/, r => r.fulfill({ status: 401, contentType: 'application/json', body: JSON.stringify({ error: 'Sign in to look places up' }) }));
  const fbLink = 'https://www.facebook.com/share/p/abc123/';
  await p5c.goto(`${BASE}/app.html?text=${encodeURIComponent('Great tacos at Tacos Chiwas ' + fbLink)}`, { waitUntil: 'load' });
  await p5c.waitForFunction(() => { const mo = document.getElementById('modal-overlay'); return !!mo && !mo.classList.contains('hidden'); }, null, { timeout: 20000 }).catch(() => {});
  check(await vis(p5c), 'signed-out Facebook share still opens the form');
  // The prefill lands a beat after the form opens (openAddModalPreFilled).
  await p5c.waitForFunction(link => document.getElementById('form-website').value === link, fbLink, { timeout: 5000 }).catch(() => {});
  check((await p5c.inputValue('#form-website')) === fbLink, 'the form kept the shared Facebook link');
  check(await p5c.evaluate(() => !!localStorage.getItem('ftb_pending_webshare_v1')), 'the share survives the Cub-to-form handoff in the form stash');
  check(await p5c.evaluate(() => !localStorage.getItem('ftb_pending_share_v1')), 'the Cub stash handed custody over (no double resume)');
  await p5c.evaluate(() => {
    document.querySelectorAll('[role="dialog"]:not(#auth-overlay)').forEach(el => el.classList.add('hidden'));
  });
  check(!(await vis(p5c)), 'sign-in settling hides the shared form');
  const sw5c = await p5c.evaluate(async () => {
    if (typeof switchAccountData !== 'function') return 'unavailable';
    try { await switchAccountData('', () => true); return 'done'; } catch (e) { return 'threw: ' + e.message; }
  });
  check(sw5c === 'done', 'the account switch completes with the shared form waiting (' + sw5c + ')');
  await p5c.waitForTimeout(300);
  check(await vis(p5c), 'after sign-in settles the shared form is back');
  check((await p5c.inputValue('#form-website')) === fbLink, 'the restored form kept the Facebook link');
  await p5c.close();

  // 7d. The Cub's own stash used to expire after 5 minutes: a share that
  // landed signed out and waited out a slow sign-in (Google sign-in
  // leaves the app and comes back) was silently discarded. It keeps the
  // website share's 30 minutes now.
  const p5d = await newPage(browser, { seed });
  await p5d.route(/overpass|nominatim|open-meteo|googleapis|firebase|gstatic/, r => r.abort());
  await p5d.route(/\/api\/link-spot/, r => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ places: [], guess: {}, error: '' }) }));
  await p5d.goto(`${BASE}/app.html`, { waitUntil: 'load' });
  await p5d.waitForTimeout(1200);
  const resumedOld = await p5d.evaluate(() => {
    localStorage.setItem('ftb_pending_share_v1', JSON.stringify({ text: 'https://www.tiktok.com/t/OLD123/', at: Date.now() - 10 * 60 * 1000 }));
    return window.Cub ? window.Cub.resumeShare() : 'unavailable';
  });
  check(resumedOld === true, 'a share stashed 10 minutes ago (a slow sign-in) still resumes');
  check(await p5d.evaluate(() => !!localStorage.getItem('ftb_pending_share_v1')), 'the resumed share is re-stashed, not dropped');
  await p5d.close();

  // 8. A short-link share carries no name at all: the form opens as
  // "Shared Place", the server follows the link, and the name it finds
  // replaces the placeholder (and is learned by the stash).
  const p6 = await newPage(browser, { seed });
  await p6.route(/overpass|nominatim|open-meteo|googleapis|firebase|gstatic/, r => r.abort());
  await p6.route(/\/api\/resolve-link/, async r => { await new Promise(done => setTimeout(done, 2500)); await r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ name: "Cooper's Hawk", finalUrl: 'https://chwinery.com/' }) }); });
  await p6.goto(`${BASE}/app.html?text=${encodeURIComponent('https://share.google/abc123XYZ')}`, { waitUntil: 'load' });
  // Read the name the moment the form first shows: a fixed sleep raced
  // the (slow, variable) page load and flaked in both directions.
  await p6.waitForFunction(() => { const mo = document.getElementById('modal-overlay'); return !!mo && !mo.classList.contains('hidden'); }, null, { timeout: 9000 }).catch(() => {});
  check(await vis(p6), 'short-link share opens the form');
  check((await p6.inputValue('#form-name')) === 'Shared Place', 'the form starts as "Shared Place" (no name in the link)');
  await p6.waitForFunction(() => document.getElementById('form-name').value === "Cooper's Hawk", null, { timeout: 9000 }).catch(() => {});
  check((await p6.inputValue('#form-name')) === "Cooper's Hawk", 'the resolved name replaces "Shared Place"');
  check(await p6.evaluate(() => (JSON.parse(localStorage.getItem('ftb_pending_webshare_v1') || '{}').title || '') === "Cooper's Hawk"), 'the stash learned the resolved name');
  await p6.close();

  // 9. A bot-check title is not a name, from either direction: the
  // share itself carries "Just a moment..." as its title (the page sat
  // on a Cloudflare challenge when she shared it), and the resolver
  // answers with the same junk. The form must stay "Shared Place" and
  // the stash must learn nothing (Connie, 2026-12-06).
  const p7 = await newPage(browser, { seed });
  await p7.route(/overpass|nominatim|open-meteo|googleapis|firebase|gstatic/, r => r.abort());
  await p7.route(/\/api\/resolve-link/, r => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ name: 'Just a moment...', finalUrl: 'https://example.com/' }) }));
  await p7.goto(`${BASE}/app.html?title=${encodeURIComponent('Just a moment...')}&url=${encodeURIComponent('https://share.google/zzz999')}`, { waitUntil: 'load' });
  await p7.waitForTimeout(7000);
  check(await vis(p7), 'challenge-titled share still opens the form');
  check((await p7.inputValue('#form-name')) === 'Shared Place', 'a bot-check title never becomes the name');
  check(await p7.evaluate(() => (JSON.parse(localStorage.getItem('ftb_pending_webshare_v1') || '{}').title || '') === ''), 'the stash does not learn the junk name');
  await p7.close();

  await browser.close();
  finish('webshare');
})().catch(e => { console.error('FATAL', e); process.exit(1); });
