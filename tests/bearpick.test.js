// ftb-v249 Bear Picks Tonight: a daily home card from places
// been to AND liked, stable all day; a want-to-try surface is
// labeled a want, never a recommendation.
const { BASE, check, launch, newPage, finish } = require('./lib');

const spot = (id, name, cuisine, extra) => ({ id, name, cuisine, tags: [], dishes: [], ...extra });

(async () => {
  const browser = await launch();
  const p = await newPage(browser, {
    seed: [
      spot('b1', 'Pho Real', 'Vietnamese', { status: 'visited', myRating: 5, dateVisited: '2026-11-02', visits: [{ date: '2026-11-02', dishes: [] }] }),
      spot('b2', 'Meh Diner', 'Diner', { status: 'visited', myRating: 2, dateVisited: '2026-10-01', visits: [{ date: '2026-10-01', dishes: [] }] }),
      spot('b3', 'Someday Sushi', 'Japanese', { status: 'want-to-try', myRating: 0, googleRating: 4.9, visits: [] }),
    ],
  });
  await p.goto(`${BASE}/app.html`);
  await p.waitForSelector('#bear-pick-tonight:not(.hidden)', { timeout: 8000 });

  const kind = await p.$eval('#bear-pick-kind', el => el.textContent);
  check(/Been there, loved it/i.test(kind), `pick: labeled a pick from a place you loved (${kind})`);
  const name1 = await p.$eval('.bear-pick-name', el => el.textContent);
  check(name1.includes('Pho Real'), `pick: the 5-star visited place, not the 2-star or the want (${name1})`);

  await p.reload();
  await p.waitForSelector('#bear-pick-tonight:not(.hidden)', { timeout: 8000 });
  const name2 = await p.$eval('.bear-pick-name', el => el.textContent);
  check(name2 === name1 && name2.includes('Pho Real'), `pick: stable across reloads on the same day (${name2})`);
  await p.close();

  const p2 = await newPage(browser, {
    seed: [spot('w1', 'Someday Sushi', 'Japanese', { status: 'want-to-try', myRating: 0, googleRating: 4.9, visits: [] })],
  });
  await p2.goto(`${BASE}/app.html`);
  await p2.waitForSelector('#bear-pick-tonight:not(.hidden)', { timeout: 8000 });
  const wkind = await p2.$eval('#bear-pick-kind', el => el.textContent);
  check(/want/i.test(wkind), `want-only: labeled a want (${wkind})`);
  const wbody = await p2.$eval('#bear-pick-body', el => el.textContent);
  check(/Want to Try list/i.test(wbody), `want-only: body says it is on the Want to Try list (${wbody.slice(0, 80)})`);
  await p2.close();

  const p3 = await newPage(browser, { seed: [] });
  await p3.goto(`${BASE}/app.html`);
  await p3.waitForTimeout(1500);
  const hidden = await p3.$eval('#bear-pick-tonight', el => el.classList.contains('hidden'));
  check(hidden === true, 'no diary yet: the card stays hidden');

  await browser.close();
  finish('bearpick');
})().catch(e => { console.error(e); process.exit(1); });
