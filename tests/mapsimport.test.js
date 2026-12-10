// ftb-v249 import round two: Takeout CSV upload, Maps list link
// (server stubbed - the sandbox cannot reach Google), and the
// photo-import fallback when the OCR library cannot load.
const { BASE, check, launch, newPage, finish } = require('./lib');

(async () => {
  const browser = await launch();
  const p = await newPage(browser, { seed: [] });
  await p.goto(`${BASE}/app.html`);
  await p.waitForTimeout(1200);

  const csv = [
    'Title,Note,URL,Tags,Comment',
    '"Pho Real, LLC",great pho,https://maps.google.com/?cid=1,,',
    'Sushi Den,,https://maps.google.com/?cid=2,,birthday spot',
    '"Taco, Truck",,https://maps.google.com/?cid=3,,',
  ].join('\r\n');

  await p.evaluate(() => window.showImportBookmarks());
  await p.waitForSelector('#import-overlay:not(.hidden)');
  await p.setInputFiles('#import-notes-file', {
    name: 'Saved Places.csv', mimeType: 'text/csv', buffer: Buffer.from(csv),
  });
  await p.waitForFunction(() => document.querySelectorAll('#import-preview .import-row').length === 3, null, { timeout: 5000 });
  check(true, 'CSV: three entries land in the preview');
  const names = await p.$$eval('#import-preview .import-row-name', els => els.map(e => e.textContent));
  check(names.some(n => n.includes('Pho Real, LLC')) && names.some(n => n.includes('Taco, Truck')), `CSV: quoted commas survive in names (${names.join(' | ')})`);
  const note = await p.$eval('#import-preview .import-row .import-row-addr', el => el.textContent);
  check(note.includes('great pho'), `CSV: note column is read (${note})`);
  await p.click('#import-close-btn');

  // Maps list link: stub the server route with a payload shaped
  // exactly like api/maps-list.js returns.
  await p.route('**/api/maps-list**', route => route.fulfill({
    status: 200, contentType: 'application/json',
    body: JSON.stringify({ title: 'Date Night Spots', names: [{ name: 'Nobu', address: '105 Hudson St, New York, NY' }, { name: 'Katz Deli', address: '' }] }),
  }));
  await p.evaluate(() => window.showImportBookmarks());
  await p.fill('#import-link-input', 'https://maps.app.goo.gl/abc123');
  await p.click('#import-link-btn');
  await p.waitForFunction(() => document.querySelector('#import-link-status')?.textContent.includes('Found 2 places'), null, { timeout: 5000 });
  check(true, 'Maps link: status reports the places found');
  const linkNames = await p.$$eval('#import-preview .import-row-name', els => els.map(e => e.textContent));
  check(linkNames.includes('Nobu') && linkNames.includes('Katz Deli'), `Maps link: names land in the same preview (${linkNames.join(' | ')})`);
  const title = await p.$eval('#import-preview .import-list-name', el => el.textContent);
  check(title.includes('Date Night Spots'), `Maps link: the list title becomes the import title (${title})`);

  // A blocked list says so plainly, in the window.
  await p.unroute('**/api/maps-list**');
  await p.route('**/api/maps-list**', route => route.fulfill({
    status: 200, contentType: 'application/json',
    body: JSON.stringify({ blocked: true, reason: 'Apple will not show that list to the reader. Copy the place names from the list and paste them as text instead - one per line works.' }),
  }));
  await p.fill('#import-link-input', 'https://maps.apple.com/?auid=123');
  await p.click('#import-link-btn');
  await p.waitForFunction(() => document.querySelector('#import-link-status')?.textContent.includes('Apple will not show'), null, { timeout: 5000 });
  check(true, 'Blocked list: plain message in the window');

  // Photo import with the OCR CDN unreachable: honest fallback.
  const clean = await p.evaluate(() => window.ftbCleanOcrText('## Taco Town ##\n| x |\nNobu\n'));
  check(clean.includes('Taco Town') && clean.includes('Nobu') && !clean.includes('|'), `OCR text cleaning keeps real lines, drops glyph noise (${clean})`);
  await p.setInputFiles('#import-photo-file', {
    name: 'list.png', mimeType: 'image/png',
    buffer: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64'),
  });
  await p.waitForFunction(() => /not available right now|No readable list/.test(document.querySelector('#import-photo-status')?.textContent || ''), null, { timeout: 20000 });
  check(true, 'Photo import: fallback message when OCR cannot run');

  await browser.close();
  finish('mapsimport');
})().catch(e => { console.error(e); process.exit(1); });
