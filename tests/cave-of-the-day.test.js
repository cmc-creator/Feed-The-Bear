// Cave of the Day (v233): a daily ROTATION through every public
// cave, friends first - Connie's pick, replacing the old
// most-votes-wins rule.
// - The day number picks the slot (dayNumber % poolSize): the same
//   cave all day, a different one tomorrow, every cave gets a turn
//   before any cave repeats.
// - Friends first: with ?for=<handle>, the caves of the people that
//   viewer follows lead THEIR rotation; the answer is private
//   (never shared-cached), the anonymous answer stays public.
// - Votes no longer pick the winner. The response still carries the
//   featured cave's recent vote count (last 24h; an owner's own
//   vote never counts; a vote with no timestamp counts as recent).
// - Private pages are never in the pool.
// - No public caves at all: Connie's own cave fills the slot with
//   her REAL theme, cave name and points - no hardcoded look.
const path = require('path');
const Module = require('module');
const { check, finish } = require('./lib');

const DAY = 24 * 60 * 60 * 1000;
// A fixed UTC midnight whose day number is a multiple of the pool
// size (4), so the rotation's day 0 is deterministic here.
const D0 = 20456 * DAY;

// ── Server, with a fake Firebase ──
const docs = {
  'handles/feedthebear32': { uid: 'connieUid', id: 'connieshare01', public: true, u: 'Connie' },
  'handles/sam_eats': { uid: 'samUid', id: 'samshare0001', public: true, u: 'Sam' },
  'handles/wanda_eats': { uid: 'wandaUid', id: 'wandashare01', public: true, u: 'Wanda' },
  'handles/amy_eats': { uid: 'amyUid', id: 'amyshare0001', public: true, u: 'Amy' },
  'handles/priv_eats': { uid: 'privUid', id: 'privshare001', public: false, u: 'Priv' },
  // Connie's live publish carries the cozy default (a stale publish);
  // her saved profile carries her real Christmas cave, its name, and
  // her real points - the same rescue the cave page does.
  'profiles/connieshare01': { uid: 'connieUid', u: 'Connie', profile: { cave: { t: 'cozy', d: ['lights', 'plant'] }, pts: 100 } },
  'users/connieUid/meta/profile': { cave: { theme: 'christmas', decor: [], furniture: [], name: "Connie's Christmas Den" }, pts: 600, friends: [] },
  'profiles/samshare0001': { uid: 'samUid', u: 'Sam', profile: { cave: { t: 'beach', d: [] }, pts: 20 } },
  'users/samUid/meta/profile': { cave: { theme: 'beach', decor: [], furniture: [] }, pts: 20, friends: [] },
  // Wanda's live publish says forest, her saved profile says winter:
  // the cave page shows the saved one (it is the source of truth),
  // so this card must agree with her page, not with the publish.
  'profiles/wandashare01': { uid: 'wandaUid', u: 'Wanda', profile: { cave: { t: 'forest', d: [] }, pts: 5 } },
  'users/wandaUid/meta/profile': { cave: { theme: 'winter', decor: [], furniture: [] }, pts: 5, friends: [] },
  'profiles/amyshare0001': { uid: 'amyUid', u: 'Amy', profile: { cave: { t: 'neon', d: [] }, pts: 3 } },
  // Amy follows Wanda (by share id, the way the app stores friends).
  'users/amyUid/meta/profile': { cave: { theme: 'neon', decor: [], furniture: [] }, pts: 3, friends: [{ key: 'wanda_eats', name: 'Wanda', data: { id: 'wandashare01', u: 'Wanda' }, savedAt: 1 }] },
  'users/privUid/meta/profile': { cave: { theme: 'forest', decor: [], furniture: [] }, pts: 0, friends: [] },
  'caveVotes/samshare0001/votes/v1': {},
  'caveVotes/samshare0001/votes/v2': {},
  'caveVotes/samshare0001/votes/v3': {},
  'caveVotes/wandashare01/votes/v1': {},
};
const ref = p => ({ get: async () => ({ exists: !!docs[p], data: () => docs[p] }) });
const collection = prefix => ({
  get: async () => {
    const list = Object.keys(docs).filter(k => k.startsWith(prefix + '/'))
      .map(k => ({ id: k.slice(prefix.length + 1), data: () => docs[k] }));
    return { size: list.length, docs: list };
  },
});
const fake = { apps: [1], firestore: () => ({ doc: ref, collection }) };
const orig = Module._load;
Module._load = function (req, ...rest) { return req === 'firebase-admin' ? fake : orig.call(this, req, ...rest); };
const api = require(path.join(__dirname, '..', 'api', 'cave-of-the-day.js'));
Module._load = orig;

const call = (method, query = {}) => new Promise(resolve => {
  let status = 200;
  const headers = {};
  const res = { headers, setHeader (k, v) { headers[k] = v; }, status (c) { status = c; return this; }, json (d) { resolve({ status, headers, ...d }); return this; } };
  api({ method, query, headers: {} }, res);
});

// The handler reads Date.now() at request time; pin it per call.
const realNow = Date.now;
const at = async (ms, query) => { Date.now = () => ms; try { return await call('GET', query); } finally { Date.now = realNow; } };

(async () => {
  // Sam's votes, relative to HIS day in the rotation (day 3, asked
  // at D0 + 2 days): two inside the last 24 hours, one stale.
  docs['caveVotes/samshare0001/votes/v1'] = { at: new Date(D0 + 2 * DAY - 60 * 60 * 1000).toISOString() };
  docs['caveVotes/samshare0001/votes/v2'] = { at: new Date(D0 + 2 * DAY - 2 * 60 * 60 * 1000).toISOString() };
  docs['caveVotes/samshare0001/votes/v3'] = { at: new Date(D0 + 2 * DAY - 3 * DAY).toISOString() };
  docs['caveVotes/wandashare01/votes/v1'] = { at: new Date(D0 - 30 * 60 * 1000).toISOString() };

  // ── The rotation: same cave all day, cycles the whole pool ──
  // Pool order (handle order): amy_eats, feedthebear32, sam_eats, wanda_eats.
  const picks = [];
  for (let i = 0; i < 4; i++) picks.push((await at(D0 + i * DAY)).handle);
  check(new Set(picks).size === 4 && picks.join() === 'amy_eats,feedthebear32,sam_eats,wanda_eats',
    `four days feature four different caves, the whole pool in order (${picks.join(', ')})`);
  check((await at(D0 + 12 * 60 * 60 * 1000)).handle === 'amy_eats', 'the same cave shows all day (midday matches morning)');
  check((await at(D0 + 4 * DAY)).handle === 'amy_eats', 'the cycle restarts only after every cave had its turn');
  let privSeen = false;
  for (let i = 0; i < 8; i++) if ((await at(D0 + i * DAY)).handle === 'priv_eats') privSeen = true;
  check(!privSeen, 'a private cave is never featured, across two full cycles');

  // ── The featured cave's details ride along ──
  const connie = await at(D0 + DAY);
  check(connie.status === 200 && connie.handle === 'feedthebear32' && connie.name === 'Connie', 'day 2 is Connie');
  check(connie.theme === 'christmas' && connie.themeLabel === 'Christmas Cave' && connie.scene === 'scene-christmas-bear-3d.jpg',
    `her real theme wins over the stale cozy publish - never a hardcoded look (${connie.theme})`);
  check(connie.caveName === "Connie's Christmas Den", `her cave's own name rides along (${connie.caveName})`);
  check(connie.points === 600 && connie.url === '/@feedthebear32', 'her real points and url ride along');
  const sam = await at(D0 + 2 * DAY);
  check(sam.handle === 'sam_eats' && sam.theme === 'beach' && sam.votes === 2,
    `votes are reported, not decisive: Sam shows his 2 recent votes, the stale one ignored (${sam.handle}, ${sam.votes})`);
  check(/public/.test(connie.headers['Cache-Control'] || ''), 'the shared rotation answer is publicly cached');

  // ── Friends first: Amy's rotation leads with Wanda ──
  const amy = await at(D0, { for: 'amy_eats' });
  check(amy.handle === 'wanda_eats', `Amy's Cave of the Day is her friend Wanda's, not the global pick (${amy.handle})`);
  check(amy.theme === 'winter', `and it wears Wanda's saved theme, like her cave page does - not her stale forest publish (${amy.theme})`);
  check((await at(D0)).handle === 'amy_eats', 'the same day, the anonymous pick is unchanged');
  check(/private/.test(amy.headers['Cache-Control'] || ''), 'a per-viewer answer is never shared-cached');
  const amyCycle = [];
  for (let i = 0; i < 4; i++) amyCycle.push((await at(D0 + i * DAY, { for: 'amy_eats' })).handle);
  check(new Set(amyCycle).size === 4, `Amy still gets the whole pool across her cycle, friends first (${amyCycle.join(', ')})`);
  const stranger = await at(D0, { for: 'no_such_handle' });
  check(stranger.handle === 'amy_eats', 'an unknown viewer handle just gets the shared rotation');

  // ── No public caves: Connie fills the slot with her real cave ──
  for (const k of Object.keys(docs)) if (k.startsWith('handles/')) docs[k] = { ...docs[k], public: false };
  const fb = await call('GET');
  check(fb.status === 200 && fb.fallback === true && fb.handle === 'feedthebear32', 'the fallback is Connie\'s cave');
  check(fb.theme === 'christmas' && fb.themeLabel === 'Christmas Cave' && fb.caveName === "Connie's Christmas Den" && fb.points === 600,
    `the fallback carries her REAL theme, cave name and points - the old hardcoded forest label is gone (${fb.theme})`);
  delete docs['handles/feedthebear32'];
  const bare = await call('GET');
  check(bare.status === 200 && bare.fallback === true && bare.theme === 'cozy',
    'with even her handle doc gone, the last resort is the app\'s own cozy starter, still not forest');

  const post = await call('POST');
  check(post.status === 405, 'POST is refused');

  finish('cave-of-the-day');
})().catch(e => { console.error(e); process.exit(1); });
