// The note on a spot saved from a friend must say what the friend actually
// did: "recommended" only when they have been there and liked it (4+ stars
// or a dish they would get again). A place they only saved or crave is a
// want. And notes stamped by older builds get re-derived from the friend's
// current data, so a false recommendation never sits on a card for months
// (Connie's Manuel's card, 2026-12-06: "Jeremy hasn't been there so he
// can't recommend it").
const { BASE, check, launch, newPage, finish } = require('./lib');

const JEREMY = {
  v: 2, id: 'jeremy12345', u: 'Jeremy', ts: Date.now(),
  picks: [{ n: 'Tacos Chiwas', c: 'Mexican', r: 5, a: 'Phoenix', g: ['Birria quesatacos'] }],
  w: [{ d: 'Queso', at: 'Maunels Mexican' }],
};

(async () => {
  const browser = await launch();
  const page = await newPage(browser, { seed: [] });
  await page.route(/overpass|nominatim|place-info|open-meteo/, r => r.abort());
  await page.goto(`${BASE}/app.html`);
  await page.waitForTimeout(1500);

  // ── The stamp itself, one shape at a time ──
  const stamps = await page.evaluate(() => {
    const who = { name: 'Jeremy' };
    const out = {};
    const cases = {
      saveOnly: { k: 'save', n: 'Saved Only Spot', who },
      visitLow: { k: 'visit', n: 'Visit Low Spot', r: 3, who },
      visitHigh: { k: 'visit', n: 'Visit High Spot', r: 5, who },
      lovedDish: { k: 'dish', n: 'Dish Spot', d: 'Birria quesatacos', who },
      pickLow: { k: 'pick', n: 'Pick Low Spot', r: 2, g: [], who },
      noEvidence: { k: '', n: 'Mystery Spot', who },
    };
    for (const [key, x] of Object.entries(cases)) {
      const r = saveFromFriend(x, { quiet: true });
      out[key] = r ? r.notes : null;
    }
    return out;
  });
  check(stamps.saveOnly === 'Jeremy wants to try it.', `a place he only saved is a want ("${stamps.saveOnly}")`);
  check(stamps.visitLow === 'Jeremy ate there.', `a 3-star visit is not a recommendation ("${stamps.visitLow}")`);
  check(stamps.visitHigh === 'Jeremy recommended it.', `a 5-star visit is a recommendation ("${stamps.visitHigh}")`);
  check(stamps.lovedDish === 'Jeremy recommended it.', `a dish he would get again is a recommendation ("${stamps.lovedDish}")`);
  check(stamps.pickLow === 'Jeremy ate there.', `a 2-star pick is not a recommendation ("${stamps.pickLow}")`);
  check(stamps.noEvidence === 'Jeremy shared it.', `no evidence earns only a neutral note ("${stamps.noEvidence}")`);

  // ── The repair: stale notes re-derived from his current data ──
  const repaired = await page.evaluate(jeremy => {
    saveFriends([{ key: `id:${jeremy.id}`, name: jeremy.u, data: jeremy, savedAt: Date.now() }]);
    const mk = (name, notes) => ({ id: 'x' + Math.random().toString(36).slice(2, 8), name, cuisine: '', status: 'want-to-try', tags: ['From a friend'], notes, dateAdded: '2026-09-05', visits: [] });
    state.restaurants.push(mk('Maunels Mexican', 'Jeremy recommended it.'));
    state.restaurants.push(mk('Ghost Place', 'Jeremy recommended it.'));
    state.restaurants.push(mk('Tacos Chiwas', 'Jeremy ate there.'));
    state.restaurants.push(mk('Patio Place', 'Great patio, go at sunset'));
    repairFriendNotes();
    const byName = n => state.restaurants.find(r => r.name === n)?.notes;
    return { manuels: byName('Maunels Mexican'), ghost: byName('Ghost Place'), tacos: byName('Tacos Chiwas'), patio: byName('Patio Place') };
  }, JEREMY);
  check(repaired.manuels === 'Jeremy wants to try it.', `he only craves a dish there: the false recommendation becomes a want ("${repaired.manuels}")`);
  check(repaired.ghost === 'Jeremy shared it.', `no record of the place at all: the claim is downgraded ("${repaired.ghost}")`);
  check(repaired.tacos === 'Jeremy recommended it.', `his data proves a 5-star visit: corrected up to a recommendation ("${repaired.tacos}")`);
  check(repaired.patio === 'Great patio, go at sunset', 'a note a person wrote is never touched');

  // ── Everywhere else a friend's place is framed ──
  const framing = await page.evaluate(() => {
    const low = { v: 2, id: 'low1234567', u: 'Low', ts: Date.now(), picks: [{ n: 'Meh Place', c: 'Deli', r: 2, a: 'Phoenix' }], w: [] };
    const high = { v: 2, id: 'high123456', u: 'High', ts: Date.now(), picks: [{ n: 'Meh Place', c: 'Deli', r: 5, a: 'Phoenix' }], w: [] };
    saveFriends([
      { key: `id:${low.id}`, name: low.u, data: low, savedAt: Date.now() },
      { key: `id:${high.id}`, name: high.u, data: high, savedAt: Date.now() },
    ]);
    const tips = friendTipsHtml({ name: 'Meh Place' });
    openFriendSpots(low);
    const guest = document.getElementById('guest-profile-list').innerHTML;
    return { tips, guest };
  });
  check(/High/.test(framing.tips) && /loves it here/.test(framing.tips), 'a 5-star friend can be said to love it here');
  check(!/Low/.test(framing.tips), `a 2-star visit makes no claim at all in Friends say`);
  check(!/🥇|🥈|🥉/.test(framing.guest), 'no medal frames a 2-star pick as a top recommendation');

  await browser.close();
  finish('friendnotes');
})().catch(e => { console.error(e); process.exit(1); });
