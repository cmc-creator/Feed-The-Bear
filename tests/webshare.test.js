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

  await browser.close();
  finish('webshare');
})().catch(e => { console.error('FATAL', e); process.exit(1); });
