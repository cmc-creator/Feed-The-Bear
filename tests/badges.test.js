// ftb-v249 visit badges: milestones and a week streak derived
// from existing visit history (retroactive by construction),
// shown with the cave points on the home cave card.
const { BASE, check, launch, newPage, asGrizzly, finish } = require('./lib');

const iso = d => d.toISOString().slice(0, 10);
const daysAgo = n => { const d = new Date(); d.setDate(d.getDate() - n); return iso(d); };
const spot = (id, name, cuisine, extra) => ({ id, name, cuisine, tags: [], dishes: [], ...extra });

(async () => {
  const browser = await launch();
  asGrizzly();
  // 11 visits total: a run across this week, last week and the
  // week before (a 3-week streak), plus a dateVisited-only place
  // that counts once, not twice.
  const visits = [0, 1, 8, 9, 15, 16, 40].map(n => ({ date: daysAgo(n), dishes: [] }));
  const p = await newPage(browser, {
    seed: [
      spot('v1', 'Pho Real', 'Vietnamese', { status: 'visited', myRating: 5, dateVisited: daysAgo(0), visits }),
      spot('v2', 'Sushi Den', 'Japanese', { status: 'visited', myRating: 4, dateVisited: daysAgo(30), visits: [{ date: daysAgo(30), dishes: [] }] }),
      spot('v3', 'Old Faithful', 'Diner', { status: 'visited', myRating: 4, dateVisited: daysAgo(60) }),
      spot('v4', 'Pair', 'Thai', { status: 'visited', myRating: 4, dateVisited: daysAgo(2), visits: [{ date: daysAgo(2), dishes: [] }, { date: daysAgo(3), dishes: [] }] }),
    ],
  });
  await p.goto(`${BASE}/app.html`);
  await p.waitForTimeout(1500);

  const info = await p.evaluate(() => window.visitBadgeInfo());
  check(info.total === 11, `total: every logged visit counts, dateVisited not doubled (${info.total})`);
  check(info.earned.includes(1) && info.earned.includes(10) && info.next === 25, `milestones: 1 and 10 earned, 25 next (${JSON.stringify(info)})`);
  check(info.toNext === 14, `toNext: visits left to the next badge (${info.toNext})`);
  check(info.weekStreak >= 3, `streak: at least 3 straight weeks with a visit (${info.weekStreak})`);

  await p.evaluate(() => window.renderMyCaveHome());
  const chips = await p.$eval('#my-cave-home-badges', el => el.textContent);
  check(/10 visits/.test(chips) && /week visit streak/.test(chips), `card: badges render beside the points (${chips.slice(0, 140)})`);
  await p.close();

  const p2 = await newPage(browser, { seed: [] });
  await p2.goto(`${BASE}/app.html`);
  await p2.waitForTimeout(1200);
  const none = await p2.evaluate(() => window.visitBadgeInfo());
  check(none.total === 0 && none.earned.length === 0 && none.weekStreak === 0, `fresh diary: no badges, no streak (${JSON.stringify(none)})`);
  check(none.next === 1, `fresh diary: next milestone is the first visit (${none.next})`);

  await browser.close();
  finish('badges');
})().catch(e => { console.error(e); process.exit(1); });
