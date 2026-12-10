// ftb-v251 Take Them Here: a one-place recommendation card
// for a friend - your pick, your rating, and the dish to
// order. A recommendation means been there and loved it, so
// the card only exists for places you visited and rated 4 or
// 5. The dish is your Order This Again flag (v250) when one
// is set, ahead of the plain go-to dish. Sharing goes outside
// the app with the card image, download as the fallback.
const { BASE, check, launch, newPage, finish } = require('./lib');

const spot = (id, name, extra) => ({ id, name, cuisine: 'Diner', tags: [], dishes: [], visits: [], ...extra });

(async () => {
  const browser = await launch();
  const p = await newPage(browser, {
    seed: [
      spot('t1', 'Birria Heaven', { status: 'visited', myRating: 5, address: '1 Main St, Phoenix, AZ',
        visits: [{ date: '2026-11-01', rating: 5 }],
        dishes: [
          { id: 'td1', name: 'Plain Consome', verdict: 'ok', rating: 3 },
          { id: 'td2', name: 'Birria Tacos', verdict: 'ok', rating: 4, orderAgain: true },
          { id: 'td3', name: 'Goat Soup', verdict: 'again', rating: 5 },
        ] }),
      spot('t2', 'No Dish Gem', { status: 'visited', myRating: 4, address: '2 Main St, Phoenix, AZ',
        visits: [{ date: '2026-11-01', rating: 4 }], dishes: [] }),
      spot('t3', 'Only Fine', { status: 'visited', myRating: 3, address: '3 Main St, Phoenix, AZ',
        visits: [{ date: '2026-11-01', rating: 3 }], dishes: [] }),
      spot('t4', 'Someday Place', { status: 'want-to-try', myRating: 0, address: '4 Main St, Phoenix, AZ', dishes: [] }),
    ],
  });
  await p.goto(`${BASE}/app.html`);
  await p.waitForTimeout(1200);

  const picks = await p.evaluate(() => {
    const byId = id => state.restaurants.find(r => r.id === id);
    const a = takeThemHerePick(byId('t1'));
    const b = takeThemHerePick(byId('t2'));
    return {
      a: a && { rating: a.rating, dish: a.dish },
      b: b && { rating: b.rating, dish: b.dish },
      c: takeThemHerePick(byId('t3')),
      d: takeThemHerePick(byId('t4')),
    };
  });
  check(picks.a && picks.a.rating === 5 && picks.a.dish === 'Birria Tacos', `pick: the Order This Again dish leads (${JSON.stringify(picks.a)})`);
  check(picks.b && picks.b.rating === 4 && picks.b.dish === '', 'pick: a loved place with no dish still makes a card');
  check(picks.c === null, 'gate: visited but only 3 stars is not a recommendation');
  check(picks.d === null, 'gate: a want is never a recommendation, however good it looks');

  // Sharing sends the card image and the pick text outside the app.
  const shared = await p.evaluate(async () => {
    const r = state.restaurants.find(x => x.id === 't1');
    window.__tth = null;
    navigator.canShare = () => true;
    navigator.share = async data => { window.__tth = { text: data.text, files: (data.files || []).length, type: data.files?.[0]?.type || '' }; };
    await shareTakeThemHere(r);
    return window.__tth;
  });
  check(shared && shared.files === 1 && shared.type === 'image/png', `share: the card image goes out (${JSON.stringify(shared)})`);
  check(shared && /Take them here: Birria Heaven/.test(shared.text) && /Order the Birria Tacos/.test(shared.text),
    'share: the text carries the pick and the dish');

  // The detail sheet carries the button.
  await p.evaluate(() => openDetailModal('t1'));
  await p.waitForSelector('#detail-overlay:not(.hidden)', { timeout: 8000 });
  check(await p.$eval('#detail-takethem-btn', el => el.textContent).then(t => /Take Them Here/.test(t)), 'sheet: the Take Them Here button is on the place sheet');

  await browser.close();
  finish('takethem');
})().catch(e => { console.error(e); process.exit(1); });
