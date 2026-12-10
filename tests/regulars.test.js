// ftb-v250 Regulars rotation: mark a place as a regular and the
// home screen gently surfaces it once you have not been back in
// three weeks. Recent regulars, unmarked places and want-to-try
// places never surface - a want is not a regular.
const { BASE, check, launch, newPage, finish } = require('./lib');

const dstr = offset => {
  const d = new Date();
  d.setDate(d.getDate() + offset);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
const spot = (id, name, extra) => ({ id, name, cuisine: 'Diner', tags: [], dishes: [], ...extra });

(async () => {
  const browser = await launch();
  const p = await newPage(browser, {
    seed: [
      spot('rg1', 'Old Faithful Diner', { status: 'visited', myRating: 4, regular: true, dateVisited: dstr(-30), visits: [{ date: dstr(-30), rating: 4 }] }),
      spot('rg2', 'Fresh Regular', { status: 'visited', myRating: 5, regular: true, dateVisited: dstr(-5), visits: [{ date: dstr(-5), rating: 5 }] }),
      spot('rg3', 'Forgotten But Unmarked', { status: 'visited', myRating: 3, dateVisited: dstr(-40), visits: [{ date: dstr(-40), rating: 3 }] }),
      spot('rg4', 'Someday Regular', { status: 'want-to-try', myRating: 0, regular: true, visits: [] }),
    ],
  });
  await p.goto(`${BASE}/app.html`);
  await p.waitForSelector('#regulars-home:not(.hidden)', { timeout: 8000 });

  const body = await p.$eval('#regulars-body', el => el.textContent);
  check(/Old Faithful Diner/.test(body), 'regulars: the stale regular surfaces');
  check(/last visit \d+ days ago/.test(body), `regulars: it says how long it has been (${body.replace(/\s+/g, ' ').trim()})`);
  check(!/Fresh Regular/.test(body), 'regulars: a regular visited this week stays quiet');
  check(!/Forgotten But Unmarked/.test(body), 'regulars: an unmarked place never surfaces, however stale');
  check(!/Someday Regular/.test(body), 'regulars: a want-to-try place is not a regular');

  const stale = await p.evaluate(() => staleRegulars().map(x => x.r.name));
  check(stale.join('|') === 'Old Faithful Diner', `regulars: staleRegulars agrees (${stale.join(', ')})`);

  // Marking from the place's own sheet: rg3 joins the rotation.
  await p.evaluate(() => openDetailModal('rg3'));
  await p.waitForFunction(() => document.getElementById('detail-regular-btn'), { timeout: 8000 });
  const label0 = await p.$eval('#detail-regular-btn', el => el.textContent);
  check(/Make it a regular/.test(label0), `regulars: the sheet offers the mark (${label0.trim()})`);
  await p.click('#detail-regular-btn');
  const nowStale = await p.evaluate(() => staleRegulars().map(x => x.r.name));
  check(nowStale.includes('Forgotten But Unmarked'), 'regulars: marking a stale place adds it to the rotation');
  const label1 = await p.evaluate(() => document.getElementById('detail-regular-btn')?.textContent || '');
  check(/Regular spot/.test(label1), `regulars: the sheet shows the mark once set (${label1.trim()})`);

  // Unmarking takes it back out.
  await p.evaluate(() => toggleRegular('rg3'));
  const after = await p.evaluate(() => staleRegulars().map(x => x.r.name));
  check(!after.includes('Forgotten But Unmarked'), 'regulars: unmarking removes it again');

  // Tapping the card row opens the place (close the sheet from the steps above first).
  await p.evaluate(() => closeDetailModal());
  await p.waitForFunction(() => document.getElementById('detail-overlay').classList.contains('hidden'), { timeout: 8000 });
  await p.click('#regulars-body [data-regular="rg1"]');
  await p.waitForFunction(() => window.state?.detailId === 'rg1' || document.querySelector('#detail-modal:not(.hidden)') !== null, { timeout: 8000 }).catch(() => {});
  const detailName = await p.evaluate(() => document.getElementById('detail-name')?.textContent || document.querySelector('.detail-title')?.textContent || '');
  check(/Old Faithful/.test(detailName) || await p.evaluate(() => state.detailId === 'rg1'), 'regulars: tapping the row opens the place');

  await browser.close();
  finish('regulars');
})().catch(e => { console.error(e); process.exit(1); });
