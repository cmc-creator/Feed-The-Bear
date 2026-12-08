// The cave page's owner add actions land in the app (v233):
// api/creator.js links the owner to /app.html?action=add&list=been,
// ?action=add&list=want and ?action=make, and handleLaunchActions
// opens the right form with the right list picked. Plain
// ?action=add keeps its old behavior (the form, default list).
const { BASE, check, launch, newPage, finish } = require('./lib');

(async () => {
  const browser = await launch();

  const open = async (qs) => {
    const p = await newPage(browser, { seed: [] });
    await p.route(/overpass|nominatim|open-meteo|place-info|wikimedia/, r => r.abort());
    await p.goto(`${BASE}/app.html${qs}`);
    await p.waitForTimeout(2600);
    return p;
  };
  const formState = p => p.evaluate(() => ({
    modalOpen: !document.getElementById('modal-overlay')?.classList.contains('hidden'),
    status: document.querySelector('input[name="form-status"]:checked')?.value || '',
    dateShown: !document.getElementById('form-date-visited-group')?.classList.contains('hidden'),
    makeOpen: !document.getElementById('make-form-overlay')?.classList.contains('hidden'),
    queryGone: !/action=/.test(location.search),
  }));

  let p = await open('?action=add&list=been');
  let s = await formState(p);
  check(s.modalOpen && s.status === 'visited' && s.dateShown, `from Where I Ate: the Add form opens with Been There picked and the date showing (${JSON.stringify(s)})`);
  check(s.queryGone, 'the intent is consumed (no action left in the address)');
  await p.close();

  p = await open('?action=add&list=want');
  s = await formState(p);
  check(s.modalOpen && s.status === 'want-to-try' && !s.dateShown, `from Want to Try: the Add form opens with Want to Try picked (${JSON.stringify(s)})`);
  await p.close();

  p = await open('?action=make');
  s = await formState(p);
  check(s.makeOpen && !s.modalOpen, `from What I Cooked: the makes form opens, not the restaurant form (${JSON.stringify(s)})`);
  await p.close();

  p = await open('?action=add');
  s = await formState(p);
  check(s.modalOpen && s.status === 'want-to-try', `a plain add link still opens the form on its default list (${JSON.stringify(s)})`);
  await p.close();

  await browser.close();
  finish('cave-add-intents');
})();
