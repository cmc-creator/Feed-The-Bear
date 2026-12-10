// ftb-v249 shared lists: places ride the shared doc now. The
// snapshot/merge round-trip is exercised directly (Firestore
// is unreachable from the sandbox), plus the owner stop-sharing
// affordance in the manage modal.
const { BASE, check, launch, newPage, asGrizzly, finish } = require('./lib');

const spot = (id, name, cuisine, extra) => ({ id, name, cuisine, tags: [], dishes: [], ...extra });

(async () => {
  const browser = await launch();
  asGrizzly();
  const meta = {
    sharedBy: 'Owner', sharedByUid: 'owner1', createdBy: 'owner1',
    collaborators: [{ uid: 'owner1', name: 'Owner', role: 'owner' }],
    inviteCode: 'BEARTEST1', updatedAt: '2026-12-01T00:00:00.000Z',
  };
  const T = d => Date.parse(d);
  const p = await newPage(browser, {
    seed: [
      spot('s1', 'Pho Real', 'Vietnamese', { status: 'want-to-try', myRating: 0, visits: [], collectionId: 'cshare', updatedAt: T('2026-12-05T00:00:00Z') }),
      spot('s2', 'Sushi Den', 'Japanese', { status: 'visited', myRating: 4, dateVisited: '2026-12-04', visits: [{ date: '2026-12-04', dishes: [] }], collectionId: 'cshare', updatedAt: T('2026-12-05T00:00:00Z') }),
      spot('s3', 'Private Spot', 'Diner', { status: 'want-to-try', myRating: 0, visits: [] }),
    ],
    settings: {
      collections: [{ id: 'cshare', name: 'Date Night', emoji: '🌙', restaurantIds: ['s1', 's2'] }],
      sharedLists: { cshare: meta },
    },
  });
  await p.goto(`${BASE}/app.html`);
  await p.waitForTimeout(1500);

  const snap = await p.evaluate(() => window.ftbSharedPlacesSnapshot('cshare'));
  check(snap.length === 2, `snapshot: only the list places ride along (${snap.length})`);
  check(snap.every(x => x.spid), `snapshot: carries a stable shared id (${JSON.stringify(snap).slice(0, 120)})`);

  // A collaborator's edit arrives: s1 marked visited, a new
  // place added, and a stale copy of s2 that must NOT win.
  const merged = await p.evaluate((snapshot) => {
    const T = d => Date.parse(d);
    const incoming = snapshot.map(x => ({ ...x }));
    incoming[0] = { ...incoming[0], status: 'visited', dateVisited: '2026-12-09', myRating: 5, updatedAt: T('2026-12-09T00:00:00Z') };
    incoming[1] = { ...incoming[1], myRating: 1, updatedAt: T('2026-12-02T00:00:00Z') };
    incoming.push({ spid: 's9', name: 'New Joint', cuisine: 'Thai', status: 'want-to-try', myRating: 0, updatedAt: T('2026-12-09T00:00:00Z') });
    window.ftbApplySharedPlaces('cshare', incoming, T('2026-12-09T00:00:00Z'));
    return state.restaurants.map(r => ({ id: r.id, name: r.name, status: r.status, myRating: r.myRating }));
  }, snap);
  const s1 = merged.find(r => r.id === 's1');
  check(s1.status === 'visited' && s1.myRating === 5, `merge: collaborator visit lands (${JSON.stringify(s1)})`);
  const s2 = merged.find(r => r.id === 's2');
  check(s2.myRating === 4, `merge: newer local rating beats the stale copy (${s2.myRating})`);
  check(merged.some(r => r.name === 'New Joint'), 'merge: the new place joins the diary');
  const inList = await p.evaluate(() => state.restaurants.filter(r => r.collectionId === 'cshare').length);
  check(inList === 3, `merge: the list itself gains the new place (${inList})`);

  // Manage modal: the owner sees Stop sharing. The Grizzly
  // fixture keeps a uid; point it at the list's owner.
  await p.evaluate(() => { window._ftbUid = 'owner1'; window.openSharedManageModal('cshare'); });
  await p.waitForSelector('#shared-manage-overlay:not(.hidden)', { timeout: 5000 });
  const stopLabel = await p.$eval('#shared-manage-stop-btn', el => el.textContent);
  check(/Stop sharing/i.test(stopLabel), `manage: owner button says Stop sharing (${stopLabel})`);

  await browser.close();
  finish('sharedplaces');
})().catch(e => { console.error(e); process.exit(1); });
