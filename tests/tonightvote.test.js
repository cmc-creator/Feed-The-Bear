// ftb-v251 Tonight Vote: the shared list decides dinner.
// Members vote on the list's places for tonight, one movable
// vote each, and anyone can call it - most votes wins, ties go
// to the place voted for first. The tally logic is exercised
// directly (Firestore is unreachable from the sandbox, so the
// two-account live sync is not proven here); the vote itself
// rides the shared doc through the same sanitize path the
// places use.
const { BASE, check, launch, newPage, asGrizzly, finish } = require('./lib');

const spot = (id, name, extra) => ({ id, name, cuisine: 'Diner', tags: [], dishes: [], visits: [], ...extra });

(async () => {
  const browser = await launch();
  asGrizzly();
  const p = await newPage(browser, {
    seed: [
      spot('v1', 'Pho Real', { status: 'visited', myRating: 5, collectionId: 'cvote' }),
      spot('v2', 'Sushi Den', { status: 'want-to-try', myRating: 0, collectionId: 'cvote' }),
      spot('v3', 'Taco Truck', { status: 'visited', myRating: 4, collectionId: 'cvote' }),
      spot('v9', 'Not On The List', { status: 'visited', myRating: 5 }),
    ],
    settings: {
      collections: [{ id: 'cvote', name: 'Friday Crew', color: '#E8B15A' }],
      sharedLists: {
        cvote: { token: 'tok1', cloudId: 'cvote-tok1', ownerName: 'Owner', collaborators: [], activity: [], createdBy: 'owner1', updatedAt: Date.now() },
      },
    },
  });
  await p.goto(`${BASE}/app.html`);
  await p.waitForTimeout(1500);

  check(await p.evaluate(() => tonightVoteOf('cvote')) === null, 'fresh: no vote exists before anyone votes');

  // Three members vote: two for Pho Real, one for Sushi Den.
  const tally1 = await p.evaluate(() => {
    localStorage.setItem('ftb_collab_id_v1', 'member-a');
    castTonightVote('cvote', 'v1');
    localStorage.setItem('ftb_collab_id_v1', 'member-b');
    castTonightVote('cvote', 'v1');
    localStorage.setItem('ftb_collab_id_v1', 'member-c');
    castTonightVote('cvote', 'v2');
    return tonightVoteTally('cvote').map(t => ({ name: t.name, count: t.count, voters: t.voters.length }));
  });
  check(tally1.length === 2 && tally1[0].name === 'Pho Real' && tally1[0].count === 2, `tally: Pho Real leads 2-1 (${JSON.stringify(tally1)})`);
  check(tally1[1].name === 'Sushi Den' && tally1[1].count === 1, 'tally: Sushi Den has its one vote');

  // A vote for a place that is not on the list does not count.
  check(await p.evaluate(() => { localStorage.setItem('ftb_collab_id_v1', 'member-d'); return castTonightVote('cvote', 'v9'); }) === false,
    'guard: a place off the list cannot be voted for');

  // Moving a vote moves the tally - member-c switches to Taco Truck.
  const tally2 = await p.evaluate(() => {
    localStorage.setItem('ftb_collab_id_v1', 'member-c');
    castTonightVote('cvote', 'v3');
    return tonightVoteTally('cvote').map(t => ({ name: t.name, count: t.count }));
  });
  check(tally2.find(t => t.name === 'Sushi Den') === undefined && tally2.find(t => t.name === 'Taco Truck')?.count === 1,
    `move: the vote moved, Sushi Den is back to zero (${JSON.stringify(tally2)})`);

  // The manage modal shows the vote with counts and a want labeled a want.
  await p.evaluate(() => openSharedManageModal('cvote'));
  await p.waitForSelector('#shared-manage-overlay:not(.hidden)', { timeout: 5000 });
  const voteText = await p.$eval('#shared-manage-vote', el => el.textContent);
  check(/Pho Real/.test(voteText) && /2 votes/.test(voteText), 'modal: the vote rows show the counts');
  check(/Want to Try - a want/.test(voteText), 'modal: a want on the list is labeled a want, not a pick');

  // Calling it names the winner and locks the vote.
  const called = await p.evaluate(() => {
    const w = callTonightVote('cvote');
    const v = tonightVoteOf('cvote');
    return { winner: w && w.name, closed: !!v.closedAt, winnerName: v.winnerName };
  });
  check(called.winner === 'Pho Real' && called.closed && called.winnerName === 'Pho Real', `call: Pho Real wins and the vote closes (${JSON.stringify(called)})`);
  check(await p.evaluate(() => { localStorage.setItem('ftb_collab_id_v1', 'member-e'); return castTonightVote('cvote', 'v3'); }) === false,
    'call: no votes land after the call');

  // A fresh round can start, empty.
  const round2 = await p.evaluate(() => {
    const v = startTonightVote('cvote', true);
    return { round: v.round, votes: Object.keys(v.votes).length, closed: v.closedAt };
  });
  check(round2.round === 2 && round2.votes === 0 && round2.closed === 0, `reset: a new round starts empty (${JSON.stringify(round2)})`);

  // Yesterday's vote is not tonight's: the date rules it out.
  const stale = await p.evaluate(() => {
    const d = new Date(); d.setDate(d.getDate() - 1);
    const y = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    state.settings.sharedLists.cvote.tonightVote = { date: y, round: 1, votes: { 'member-a': { name: 'A', spid: 'v1', ts: 1 } }, closedAt: 0, winnerSpid: '', winnerName: '' };
    return tonightVoteOf('cvote');
  });
  check(stale === null, 'stale: yesterday\'s vote never carries into tonight');

  // Sanitizing drops junk but keeps a real vote.
  const clean = await p.evaluate(() => sanitizeTonightVote({
    date: 'not-a-date', votes: {},
  }));
  check(clean === null, 'sanitize: a vote with no real date is dropped');

  await browser.close();
  finish('tonightvote');
})().catch(e => { console.error(e); process.exit(1); });
