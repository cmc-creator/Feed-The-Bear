// Import an old "places to try" list from a notes app: pasted text, a list
// shared into the app, and exported files (Google Keep Takeout, plain text).
const fs = require('fs');
const os = require('os');
const path = require('path');
const { BASE, check, launch, newPage, closeAllDialogs, finish } = require('./lib');

const KEEP_PASTE = [
  'Restaurants to try',
  '☐ Tacos Chiwas - get the birria',
  '☐ Pizzeria Bianco',
  '☑ Nobu, 105 Hudson St, New York',
  '• Lou Malnati\'s (deep dish)',
  '1. Franklin Barbecue: go early',
  '- [x] Joe\'s Pizza',
  '☐ pizzeria bianco',
  '',
  'https://maps.app.goo.gl/abc123 Bacanora',
  '☐ The Mission',
].join('\n');

(async () => {
  const browser = await launch();
  const p = await newPage(browser, { seed: [{ id: 'm', name: 'The Mission', cuisine: 'Mexican', status: 'visited', tags: [], visits: [], dishes: [] }] });
  await p.route(/overpass|nominatim|place-info|open-meteo/, r => r.abort());
  await p.goto(`${BASE}/app.html`);
  await p.waitForTimeout(1500);

  // The parser on its own.
  const parsed = await p.evaluate(t => parseImportSource(t), KEEP_PASTE);
  const byName = Object.fromEntries(parsed.map(x => [x.name, x]));
  check(!byName['Restaurants to try'], 'the note title is skipped');
  check(byName['Tacos Chiwas']?.note === 'get the birria', `"name - note" splits (${JSON.stringify(byName['Tacos Chiwas'])})`);
  check(byName['Nobu']?.address === '105 Hudson St, New York' && byName['Nobu'].checked, 'a ticked line with an address keeps both');
  check(byName["Lou Malnati's"]?.note === 'deep dish', 'parentheses become a note');
  check(byName['Franklin Barbecue']?.note === 'go early', 'numbered "name: note" works');
  check(byName["Joe's Pizza"]?.checked === true, 'Markdown [x] counts as ticked');
  check(byName['Bacanora']?.website === 'https://maps.app.goo.gl/abc123', 'a link on the line becomes the website');

  // Paste, preview, untick one, import.
  await p.evaluate(() => showImportBookmarks());
  await p.fill('#import-paste-area', KEEP_PASTE);
  await p.click('#import-parse-btn');
  const rows = await p.$$eval('#import-preview .import-row-name', es => es.map(e => e.textContent));
  check(rows.filter(n => /pizzeria bianco/i.test(n)).length === 1, `duplicates in the list collapse (${rows})`);
  check(await p.locator('#import-preview .import-row.is-dupe').count() === 1, 'a spot you already saved is flagged');
  check(!(await p.locator('#import-preview .import-row.is-dupe input').isChecked()), 'and left unticked');
  await p.locator('#import-preview .import-row', { hasText: 'Franklin Barbecue' }).locator('input').uncheck();
  const label = await p.locator('#import-confirm-btn').innerText();
  check(/Import 6 \(2 to Visited\)/.test(label), `button counts what will happen (${label})`);
  await p.click('#import-confirm-btn');
  await p.waitForTimeout(400);
  const after = await p.evaluate(() => state.restaurants.map(r => ({ n: r.name, s: r.status, note: r.notes })));
  const find = n => after.find(x => x.n === n);
  check(find('Tacos Chiwas')?.s === 'want-to-try' && find('Tacos Chiwas').note === 'get the birria', 'imported to Want to Try with the note');
  check(find('Nobu')?.s === 'visited', 'ticked items go to Visited');
  check(!find('Franklin Barbecue'), 'unticked rows are skipped');
  check(after.filter(x => x.n === 'The Mission').length === 1, 'the existing spot is not duplicated');
  await closeAllDialogs(p);

  // Free plan limit: only what fits is imported.
  const limited = await p.evaluate(() => {
    const before = state.restaurants.length;
    showImportBookmarks(Array.from({ length: 20 }, (_, i) => `Spot number ${i + 1}`).join('\n'));
    confirmImport();
    return { before, after: state.restaurants.length, limit: FREE_RESTAURANT_LIMIT };
  });
  check(limited.after === limited.limit, `free import stops at the limit (${JSON.stringify(limited)})`);
  await closeAllDialogs(p);

  // A list shared in from a notes app opens the import, not Add Restaurant.
  const p2 = await newPage(browser, { seed: [] });
  await p2.route(/overpass|nominatim|place-info|open-meteo/, r => r.abort());
  await p2.goto(`${BASE}/app.html?text=${encodeURIComponent('Places to try\n☐ Tacos Chiwas\n☐ Pizzeria Bianco\n☐ Bacanora')}`);
  await p2.waitForTimeout(1800);
  check(await p2.locator('#import-overlay').isVisible(), 'a shared list opens the import');
  check(await p2.locator('#import-preview .import-row').count() === 3, 'with the places already previewed');
  check(await p2.locator('#modal-overlay').isHidden().catch(() => true), 'and not the Add Restaurant form');

  // The empty list offers the import.
  await closeAllDialogs(p2);
  check(await p2.locator('#empty-import-btn').isVisible(), 'an empty list offers to import from notes');

  // Files: Google Keep Takeout JSON + HTML and a Samsung Notes text file, picked together.
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ftb-notes-'));
  const keepJson = path.join(dir, 'Food list.json');
  fs.writeFileSync(keepJson, JSON.stringify({ title: 'Food list', isTrashed: false, listContent: [
    { text: 'Kai Restaurant', isChecked: false }, { text: 'Binkley\'s', isChecked: true }] }));
  const keepHtml = path.join(dir, 'Brunch.html');
  fs.writeFileSync(keepHtml, '<html><body><div class="note"><div class="title">Brunch</div><div class="content"><ul class="list">'
    + '<li class="listitem"><span class="bullet">&#9744;</span><span class="text">Snooze</span></li>'
    + '<li class="listitem checked"><span class="bullet">&#9745;</span><span class="text">Hash Kitchen</span></li></ul></div></div></body></html>');
  const samsung = path.join(dir, 'Weekend eats.txt');
  fs.writeFileSync(samsung, 'Weekend eats\nCafe Monarch - tasting menu\nSt. Francis\n');
  await p2.evaluate(() => showImportBookmarks());
  const [chooser] = await Promise.all([p2.waitForEvent('filechooser'), p2.click('.import-file-btn')]);
  await chooser.setFiles([keepJson, keepHtml, samsung]);
  await p2.waitForTimeout(800);
  const fileRows = await p2.$$eval('#import-preview .import-row', es => es.map(e => e.innerText.replace(/\s+/g, ' ').trim()));
  const has = n => fileRows.some(r => r.includes(n));
  check(['Kai Restaurant', "Binkley's", 'Snooze', 'Hash Kitchen', 'Cafe Monarch', 'St. Francis'].every(has), `all three files parse (${fileRows.join(' | ')})`);
  check(!has('Weekend eats') && !has('Brunch') && !has('Food list'), 'note titles are skipped');
  check(fileRows.some(r => r.includes("Binkley's") && /Been there/i.test(r)) && fileRows.some(r => r.includes('Hash Kitchen') && /Been there/i.test(r)), 'Keep ticked items are marked Been there');
  fs.rmSync(dir, { recursive: true, force: true });

  // A checklist whose first line is the list's own name (not one of the
  // known title phrases): the name shows as the title, never as a row,
  // and never counts toward import or the free limit. (A fresh page: the
  // pages above end with full free accounts.)
  const p3 = await newPage(browser, { seed: [] });
  await p3.route(/overpass|nominatim|place-info|open-meteo/, r => r.abort());
  await p3.goto(`${BASE}/app.html`);
  await p3.waitForTimeout(1500);
  await closeAllDialogs(p3);
  const titled = await p3.evaluate(t => { const r = parseImportSource(t); return { n: r.length, title: r.title || '' }; }, 'Halifax eats\n☐ The Daily Grind\n☑ Sushi Nami');
  check(titled.n === 2 && titled.title === 'Halifax eats', `a checklist title line becomes the list name (${JSON.stringify(titled)})`);
  await p3.evaluate(() => showImportBookmarks());
  await p3.fill('#import-paste-area', 'Halifax eats\n☐ The Daily Grind\n☑ Sushi Nami');
  await p3.click('#import-parse-btn');
  check((await p3.locator('#import-preview .import-list-name').innerText()).includes('Halifax eats'), 'the preview shows the list name');
  check(await p3.locator('#import-preview .import-row').count() === 2, 'and the title is not a row');
  check(/Import 2/.test(await p3.locator('#import-confirm-btn').innerText()), 'and it is not counted for import');
  await p3.click('#import-confirm-btn');
  const toastOk = await p3.waitForFunction(() => [...document.querySelectorAll('#toast-container .toast-title')].some(t => /Imported 2 places/.test(t.textContent)), null, { timeout: 6000 }).then(() => true).catch(() => false);
  check(toastOk, 'a finished import says how many places landed');
  check(await p3.evaluate(() => state.restaurants.some(r => r.name === 'The Daily Grind')), 'the titled import still lands its places');
  await closeAllDialogs(p3);

  // A plain list - no checkboxes or bullets anywhere - can still start
  // with the list's name: it becomes the title, not a row or a charge
  // against the free limit. A plain list of real places keeps its first
  // entry, and a first line carrying an address stays a place.
  const plain = await p3.evaluate(t => { const r = parseImportSource(t); return { n: r.length, title: r.title || '' }; }, 'Places I want to try\nTacos Chiwas\nBacanora');
  check(plain.n === 2 && plain.title === 'Places I want to try', `a plain list's title line becomes the list name (${JSON.stringify(plain)})`);
  const untitled = await p3.evaluate(t => { const r = parseImportSource(t); return { n: r.length, title: r.title || '' }; }, 'Tacos Chiwas\nBacanora\nPizzeria Bianco');
  check(untitled.n === 3 && !untitled.title, `an untitled plain list keeps its first entry (${JSON.stringify(untitled)})`);
  const addressed = await p3.evaluate(t => { const r = parseImportSource(t); return { n: r.length, title: r.title || '' }; }, 'Tacos Chiwas, 105 Hudson St\nBacanora');
  check(addressed.n === 2 && !addressed.title, 'a first line with an address stays a place');
  await p3.evaluate(() => showImportBookmarks());
  await p3.fill('#import-paste-area', 'Places I want to try\nTacos Chiwas\nBacanora');
  await p3.click('#import-parse-btn');
  check((await p3.locator('#import-preview .import-list-name').innerText()).includes('Places I want to try'), 'the preview shows the plain list name');
  check(await p3.locator('#import-preview .import-row').count() === 2, 'and the plain title is not a row');
  await closeAllDialogs(p3);

  // The confirm button promises only what the free plan will take:
  // with 30 ticked and room for fewer, it counts the ones that fit and
  // the preview says why.
  const room = await p3.evaluate(() => FREE_RESTAURANT_LIMIT - state.restaurants.length);
  await p3.evaluate(() => showImportBookmarks());
  await p3.fill('#import-paste-area', Array.from({ length: 30 }, (_, i) => `Fit Test Spot ${i + 1}`).join('\n'));
  await p3.click('#import-parse-btn');
  const capLabel = await p3.locator('#import-confirm-btn').innerText();
  check(capLabel === `Import ${room} of 30`, `the button counts what fits (${capLabel})`);
  check(new RegExp(`free plan fits ${room}`).test(await p3.locator('#import-preview').innerText()), 'and the preview says why');
  await closeAllDialogs(p3);

  // The install banner never sits on top of an open window (it covered
  // the import's Import button): opening a window hides it, closing the
  // window brings it back.
  await p3.evaluate(() => { window._ftbOpenAt = Date.now() - 10000; localStorage.removeItem('ftb_install_dismissed'); showInstallBanner(); });
  check(await p3.locator('#install-banner').isVisible(), 'the install banner can show');
  await p3.evaluate(() => showImportBookmarks());
  await p3.waitForTimeout(250);
  check(await p3.locator('#install-banner').isHidden(), 'opening a window hides the install banner');
  await p3.evaluate(() => closeImportBookmarks());
  await p3.waitForTimeout(250);
  check(await p3.locator('#install-banner').isVisible(), 'and it returns when the window closes');

  // The deferral covers every sheet, not just modal windows: the
  // add-choice sheet is built on the fly, and the banner used to sit on
  // its "I just ate" button.
  await p3.evaluate(() => openAddChoice());
  await p3.waitForTimeout(250);
  check(await p3.locator('#install-banner').isHidden(), 'opening the add-choice sheet hides the install banner');
  await p3.evaluate(() => closeAddChoice());
  await p3.waitForTimeout(450);
  check(await p3.locator('#install-banner').isVisible(), 'and it returns when the sheet closes');
  await p3.evaluate(() => openMobileHub());
  await p3.waitForTimeout(250);
  check(await p3.locator('#install-banner').isHidden(), 'the mobile hub hides it too');
  await p3.evaluate(() => closeMobileHub());
  await p3.waitForTimeout(250);
  check(await p3.locator('#install-banner').isVisible(), 'and it returns after the hub');
  await p3.evaluate(() => hideInstallBanner());

  check(!p.errors.length && !p2.errors.length && !p3.errors.length, `no page errors ${[...p.errors, ...p2.errors, ...p3.errors].join(' | ')}`);
  await browser.close();
  finish('notesimport');
})();
