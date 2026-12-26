/* ════════════════════════════════════════════════════════════
   Feed The Bear - Foodie Friends: your shareable profile, following friends, their live
   activity and the friends feed.
   Moved out of app.js as-is. Loads right after app.js (classic scripts
   share one global scope, and the app starts on DOMContentLoaded, after
   every script has run), so names here and in app.js work both ways.
   ════════════════════════════════════════════════════════════ */

'use strict';

/* ------------------------------------------------------------
   PHASE 7 • PUBLIC FOODIE PROFILE + QR CODE
   ------------------------------------------------------------ */

// The shareable profile: your top spots with what to order and what to skip,
// plus your Crave List, all inside the link (no account or server needed).
// Map tags ("steak_house", "regional", "mexican;pizza") read like a person wrote them.
function niceCuisine (raw) {
  const first = String(raw ?? '').split(';')[0].replace(/[_-]+/g, ' ').replace(/\s+/g, ' ').trim().toLowerCase();
  if (!first || ['regional', 'restaurant', 'food', 'fast food', 'local', 'yes', 'other'].includes(first)) return '';
  const fixed = { 'steak house': 'steakhouse', 'coffee shop': 'coffee', 'ice cream': 'ice cream', 'bubble tea': 'bubble tea' }[first] || first;
  return fixed.replace(/\b\w/g, c => c.toUpperCase()).slice(0, 40);
}

function buildProfileData () {
  const dishNames = (r, verdict, n) => dishesOf(r).filter(d => d.verdict === verdict).slice(0, n).map(d => String(d.name).slice(0, 40));
  const picks = [...state.restaurants]
    .filter(isAvailableSpot)
    // Only places you've actually been to: a Want to Try spot — even one you
    // gave stars in the detail view — is not a recommendation.
    .filter(r => r.status === 'visited' && (r.myRating > 0 || dishesOf(r).some(d => d.verdict === 'again')))
    .sort((a, b) => (b.myRating || 0) - (a.myRating || 0))
    .slice(0, 15)
    .map(r => {
      const pick = { n: r.name, c: niceCuisine(r.cuisine), r: r.myRating || 0, a: (r.address || '').slice(0, 60) };
      // Data-URL photos are far too big for a link, and cutting one breaks it.
      const photo = safeUrl(r.photo || '');
      if (/^https?:/i.test(photo) && photo.length <= 300) pick.p = photo;
      const get = dishNames(r, 'again', 3);
      const skip = dishNames(r, 'skip', 2);
      if (get.length) pick.g = get;
      if (skip.length) pick.s = skip;
      return pick;
    });
  const craves = [];
  state.restaurants.filter(isAvailableSpot).forEach(r => dishesOf(r).forEach(d => {
    if (d.verdict === 'want' && craves.length < 10) craves.push({ d: String(d.name).slice(0, 40), at: String(r.name).slice(0, 60) });
  }));
  return { v: 2, id: getProfileShareId(), u: shownName().slice(0, 30), picks, w: craves, cave: caveShort(getCave()), rooms: caveOwnedRooms(), pts: cavePoints().total, ts: Date.now() };
}

/* ── Bear Cave: your personal page, decorated ────────────────
   The cave IS your existing public page (feed-the-bear.com/@you):
   a theme + a few decorations that make it yours. Stored in your
   profile (local + cloud), published with the live profile, and
   rendered by api/creator.js on your page. Skipping setup leaves the
   cozy default, so the page always looks good. */
/* 3D cave scenes: each base theme is now one photorealistic 3D-rendered
   furnished cave picture (assets/caves/scene-<theme>-3d.jpg) — the whole
   room, walls, furniture and all, in a single image. That is the fix for
   the collage problem: pasting rectangular decor/furniture photos on top
   of a background photo never looked like a real room, so when a theme
   has a 3D scene (scene: true) the cave shows JUST that one image,
   full-bleed, and the user's placed decor/furniture are NOT pasted on
   top of it. Owned decor/furniture are still listed in setup and the
   shop, and they still show on the non-3D themes (the colour-graded
   shop themes), which have no 3D scene of their own. */
const CAVE_THEMES = {
  cozy:   { label: 'Cozy Cave',   emoji: '🧸', photo: 'scene-cozy-3d.jpg',   scene: true },
  forest: { label: 'Forest Cave', emoji: '🐻', photo: 'scene-forest-3d.jpg', scene: true },
  neon:   { label: 'Neon Cave',   emoji: '⚡', photo: 'scene-neon-3d.jpg',   scene: true },
  pastel: { label: 'Pastel Cave', emoji: '🌸', photo: 'scene-pastel-3d.jpg', scene: true },
  witchy: { label: 'Witchy Cave', emoji: '🔮', photo: 'scene-witchy-3d.jpg', scene: true },
  elf:    { label: 'Elf Cave',    emoji: '🧚', photo: 'scene-elf-3d.jpg',    scene: true },
  cute:   { label: 'Cute Cave',   emoji: '💖', photo: 'scene-cute-3d.jpg',   scene: true },
  mancave:{ label: 'Man Cave',    emoji: '🛋️', photo: 'scene-mancave-3d.jpg', scene: true },
  beach:  { label: 'Beach Cave',  emoji: '🏖️', photo: 'scene-beach-3d.jpg',  scene: true },
  winter: { label: 'Winter Cave', emoji: '❄️', photo: 'scene-winter-3d.jpg', scene: true },
  cosmic: { label: 'Cosmic Cave', emoji: '🌌', photo: 'scene-cosmic-3d.jpg', scene: true },
  jungle: { label: 'Jungle Cave', emoji: '🌿', photo: 'scene-jungle-3d.jpg', scene: true },
  den:    { label: 'Bear Den',    emoji: '🐾', photo: 'scene-den-3d.jpg',    scene: true },
  grotto: { label: 'Grotto',      emoji: '💧', photo: 'scene-grotto-3d.jpg', scene: true },
  lookout:{ label: 'Mountain Lookout', emoji: '⛰️', photo: 'scene-lookout-3d.jpg', scene: true },
  arch:   { label: 'Stone Arch',  emoji: '🪨', photo: 'scene-arch-3d.jpg',   scene: true },
};
// True when the theme is a single 3D scene image — nothing gets pasted on it.
function caveHas3dScene (id) { return !!(caveThemeInfo(id) || {}).scene; }
const CAVE_DECOR = {
  lights:   { label: 'Fairy lights',    emoji: '✨', points: 0, photo: 'decor-lights.jpg' },
  rug:      { label: 'Rug',             emoji: '🧶', points: 0, photo: 'decor-rug.jpg' },
  posters:  { label: 'Posters',         emoji: '🖼️', points: 0, photo: 'decor-posters.jpg' },
  plant:    { label: 'Plant',           emoji: '🪴', points: 0, photo: 'decor-plant.jpg' },
  trophy:   { label: 'Trophy shelf',    emoji: '🏆', points: 0, photo: 'decor-trophy.jpg' },
  candle:   { label: 'Candles',         emoji: '🕯️', points: 0, photo: 'decor-candle.jpg' },
  fireplace:{ label: 'Stone fireplace', emoji: '🔥', points: 50, photo: 'decor-fireplace.jpg' },
  shelf:    { label: 'Cookbook shelf',  emoji: '📚', points: 100, photo: 'decor-shelf.jpg' },
  barcart:  { label: 'Bar cart',        emoji: '🍷', points: 250, photo: 'decor-barcart.jpg' },
};
const CAVE_MAX_DECOR = 4;
const CAVE_MAX_FURNITURE = 3;
const DEFAULT_CAVE = { theme: 'cozy', decor: ['lights', 'plant'], furniture: [] };

// Cave points: earned by using the app, and they unlock new cave decor.
// Derived from what you've actually done, so it can never double-count
// and a fresh install credits everything you already did.
// - total: activity points (spots, dishes, visits, lists).
// - bonus: daily check-in bonuses (stored in the profile, caveBonus).
// - fun: small awards for the playful parts — food-fight wins, daily
//   challenges, gifts, votes, invites, sharing your cave (stored in
//   the profile, caveFun; see awardCaveFun).
// - lifetime: total + bonus + fun, never below the stored high-water
//   mark, so deleting a spot never takes an unlock away.
// - spent: points used in the Cave Shop (stored in the profile).
// - balance: what you can spend right now. Since 2026-12-01 (Connie's
//   call) it follows what you currently have (total + bonus + fun -
//   spent), so deleting a spot takes that spot's points back out of
//   the spendable balance. Lifetime above keeps the high-water mark,
//   so unlocks and the "earned all time" count never go down.
const CAVE_POINTS = { spot: 10, dish: 5, visit: 5, list: 10 };
function cavePoints () {
  const spots = (state.restaurants || []).filter(isAvailableSpot);
  let dishes = 0, visits = 0;
  spots.forEach(r => {
    dishes += dishesOf(r).filter(d => (Number(d.rating) || 0) > 0 || d.verdict === 'again' || d.verdict === 'skip').length;
    visits += (r.visits || []).length;
  });
  const lists = Object.values(state.settings?.sharedLists || {})
    .filter(m => !m.createdBy || m.createdBy === window._ftbUid).length;
  const total = spots.length * CAVE_POINTS.spot + dishes * CAVE_POINTS.dish
    + visits * CAVE_POINTS.visit + lists * CAVE_POINTS.list;
  const profile = (typeof loadUserProfile === 'function' && loadUserProfile()) || {};
  const bonus = Math.max(0, Math.floor(Number(profile.caveBonus) || 0));
  const fun = Math.max(0, Math.floor(Number(profile.caveFun) || 0));
  const spent = Math.max(0, Math.floor(Number(profile.caveSpent) || 0));
  const storedLifetime = Math.max(0, Math.floor(Number(profile.caveLifetime) || 0));
  const lifetime = Math.max(total + bonus + fun, storedLifetime);
  return { total, spots: spots.length, dishes, visits, lists, bonus, fun, spent, lifetime, balance: Math.max(0, total + bonus + fun - spent) };
}
/* ── Visit badges ───────────────────────────────────────────
   Milestones and a streak on top of cave points, derived from
   the visit history you already have - so they land retroactively
   the first time this runs. A "visit" is one entry in a place's
   visits log, or its dateVisited when the log is empty (the two
   are the same event in the add flow, so a place whose log opens
   with its dateVisited is not counted twice). The streak counts
   consecutive weeks with at least one visit; the current week
   gets a grace pass - no visit yet this week does not break a
   streak that ran through last week. */
const BADGE_MILESTONES = [1, 10, 25, 50, 100];
function visitBadgeInfo () {
  const dates = [];
  let total = 0;
  (state.restaurants || []).forEach(r => {
  const vs = Array.isArray(r.visits) ? r.visits : [];
  total += vs.length;
  vs.forEach(v => { if (v?.date) dates.push(String(v.date).slice(0, 10)); });
  if (r.dateVisited && !vs.some(v => String(v?.date || '').slice(0, 10) === String(r.dateVisited).slice(0, 10))) {
    total += 1;
    dates.push(String(r.dateVisited).slice(0, 10));
  }
  });
  const earned = BADGE_MILESTONES.filter(m => total >= m);
  const next = BADGE_MILESTONES.find(m => total < m) || null;
  // Week streak: bucket visit days by their Monday, walk back.
  const mondayOf = dstr => {
  const d = new Date(`${dstr}T12:00:00`);
  if (isNaN(d)) return null;
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
  return d.toISOString().slice(0, 10);
  };
  const weeks = new Set(dates.map(mondayOf).filter(Boolean));
  let streak = 0;
  if (weeks.size) {
  const cursor = new Date(`${mondayOf(new Date().toISOString().slice(0, 10))}T12:00:00`);
  if (!weeks.has(cursor.toISOString().slice(0, 10))) cursor.setDate(cursor.getDate() - 7); // grace: this week is still open
  while (weeks.has(cursor.toISOString().slice(0, 10))) { streak++; cursor.setDate(cursor.getDate() - 7); }
  }
  return { total, earned, next, toNext: next ? next - total : 0, weekStreak: streak };
}
window.visitBadgeInfo = visitBadgeInfo;

function renderVisitBadges () {
  const el = document.getElementById('my-cave-home-badges');
  if (!el) return;
  const info = visitBadgeInfo();
  const chips = info.earned.map(m => `<span class="cave-badge-chip">🏅 ${m} visit${m === 1 ? '' : 's'}</span>`);
  if (info.weekStreak >= 2) chips.push(`<span class="cave-badge-chip streak">🔥 ${info.weekStreak}-week visit streak</span>`);
  if (info.next) chips.push(`<span class="cave-badge-chip next">${info.toNext} to ${info.next} visits</span>`);
  el.innerHTML = chips.join('');
  el.classList.toggle('hidden', !chips.length);
}
window.renderVisitBadges = renderVisitBadges;

// Fun points: small awards for the playful parts of the app — food-fight
// wins (+5), a food-fight score of 50+ (+10), finishing the daily
// challenge (+10), giving a gift (+5), loving a cave (+2), a friend
// joining from your invite (+50), sharing your cave (+10). They count
// toward lifetime (and therefore the Fireplace / Shelf / Bar Cart
// unlocks) exactly like activity points. Each award is guarded by a
// per-day key in the profile (caveFunDays), so nothing here can be
// farmed in a loop. Server-side awards (invite joins, gifts received)
// write the same caveFun field.
const CAVE_FUN_AWARDS = { fightWin: 5, fight50: 10, challenge: 10, giftGiven: 5, giftReceived: 5, vote: 2, inviteJoin: 50, caveShare: 10 };
function awardCaveFun (amount, key) {
  if (!window._ftbUid) return { ok: false, reason: 'signedout' };
  const profile = (typeof loadUserProfile === 'function' && loadUserProfile()) || null;
  if (!profile) return { ok: false, reason: 'noprofile' };
  const pts = cavePoints();
  const today = new Date().toDateString();
  const days = { ...((profile.caveFunDays && typeof profile.caveFunDays === 'object') ? profile.caveFunDays : {}) };
  if (key && days[key] === today) return { ok: false, reason: 'done' };
  if (key) days[key] = today;
  const fun = pts.fun + amount;
  if (typeof saveUserProfile === 'function') {
    saveUserProfile({ ...profile, caveFun: fun, caveFunDays: days,
      caveLifetime: Math.max(pts.total + pts.bonus + fun, pts.lifetime) });
  }
  return { ok: true, fun };
}
// Unlocks are sticky: once a tier is earned it stays unlocked even if the
// points total later drops (a deleted spot never takes your fireplace away).
function caveUnlockedIds () {
  const profile = (typeof loadUserProfile === 'function' && loadUserProfile()) || {};
  const unlocked = new Set(Array.isArray(profile.caveUnlocked) ? profile.caveUnlocked : []);
  const lifetime = cavePoints().lifetime;
  Object.entries(CAVE_DECOR).forEach(([id, d]) => { if ((d.points || 0) <= lifetime) unlocked.add(id); });
  return unlocked;
}
function refreshCaveUnlocks () {
  const profile = (typeof loadUserProfile === 'function' && loadUserProfile()) || null;
  if (!profile) return [];
  const have = new Set(Array.isArray(profile.caveUnlocked) ? profile.caveUnlocked : []);
  const fresh = [...caveUnlockedIds()].filter(id => !have.has(id) && (CAVE_DECOR[id]?.points || 0) > 0);
  if (fresh.length && typeof saveUserProfile === 'function') {
    saveUserProfile({ ...profile, caveUnlocked: [...have, ...fresh] });
  }
  return fresh;
}
function nextCaveUnlock () {
  const lifetime = cavePoints().lifetime;
  const locked = Object.entries(CAVE_DECOR)
    .filter(([, d]) => (d.points || 0) > lifetime)
    .sort((a, b) => (a[1].points || 0) - (b[1].points || 0));
  if (!locked.length) return null;
  const [id, d] = locked[0];
  return { id, label: d.label, emoji: d.emoji, points: d.points };
}

// Accepts the full form {theme, decor, furniture} or the short link form
// {t, d, f}. Shop themes and decor are valid too (the shop catalogs are
// checked alongside the free ones).
function normalizeCave (raw) {
  const src = raw && typeof raw === 'object' ? raw : {};
  const theme = caveThemeInfo(src.theme || src.t) ? (src.theme || src.t) : DEFAULT_CAVE.theme;
  const list = Array.isArray(src.decor) ? src.decor : (Array.isArray(src.d) ? src.d : null);
  const decor = list === null ? [...DEFAULT_CAVE.decor]
    : [...new Set(list.map(x => String(x)).filter(id => caveDecorInfo(id)))].slice(0, CAVE_MAX_DECOR);
  const flist = Array.isArray(src.furniture) ? src.furniture : (Array.isArray(src.f) ? src.f : []);
  const furniture = [...new Set(flist.map(x => String(x)).filter(id => caveFurnitureInfo(id)))].slice(0, CAVE_MAX_FURNITURE);
  const out = { theme, decor, furniture };
  // A cave can carry its own name (short form `n`). Kept only when
  // set, so a nameless cave reads back exactly as it always has.
  const nm = String(src.name ?? src.n ?? '').replace(/\s+/g, ' ').trim().slice(0, 40);
  if (nm) out.name = nm;
  return out;
}
function getCave () {
  const profile = (typeof loadUserProfile === 'function' && loadUserProfile()) || {};
  return normalizeCave(profile.cave);
}
// The starter name every cave gets: "{first name}'s Cave" from the
// name friends see, or "My Cave" while there is no name to build
// from. A cave is never nameless: the display name composes this
// whenever the owner has not picked their own, and the first save
// stores it (saveCave), so a new signup's cave is named from the
// start and an existing user's cave gains the name the same way.
function defaultCaveName () {
  const first = String((typeof shownName === 'function' && shownName()) || '').trim().split(/\s+/)[0] || '';
  return first && first.toLowerCase() !== 'foodie' ? `${first}'s Cave` : 'My Cave';
}
function caveDisplayName (cave) {
  const c = cave || getCave();
  return (c.name || '').trim() || defaultCaveName();
}
function caveShort (cave) {
  const c = normalizeCave(cave);
  const out = { t: c.theme, d: c.decor, f: c.furniture };
  if (c.name) out.n = c.name;
  return out;
}
// A friend's cave: a profile link carries it at the top level, the live
// doc nests it under profile (both come from buildProfileData).
function caveOf (data) {
  return normalizeCave(data?.cave || data?.profile?.cave);
}
function saveCave (cave) {
  const next = normalizeCave(cave);
  // The first save names the cave: the starter name is stored with
  // it, so the cave page and the home card have a real name to show
  // (the owner can rename it in setup any time).
  if (!next.name) next.name = defaultCaveName();
  // A shop theme you do not own can never be saved, even from a crafted
  // link — it falls back to the cozy default. (Grizzly shop themes count
  // as owned while the account is Grizzly.)
  if (caveIsShopTheme(next.theme) && !caveShopOwns('theme', next.theme)) next.theme = DEFAULT_CAVE.theme;
  // A locked decoration can never be saved, even from a crafted link.
  // Shop decorations need a purchase (or Grizzly) instead of a points tier.
  const unlocked = caveUnlockedIds();
  next.decor = next.decor.filter(id => caveIsShopDecor(id) ? caveShopOwns('decor', id) : unlocked.has(id));
  // Furniture can only be placed when it is owned (or Grizzly, while Grizzly).
  next.furniture = (next.furniture || []).filter(id => caveShopOwns('furniture', id));
  const profile = (typeof loadUserProfile === 'function' && loadUserProfile()) || { name: 'Foodie', avatar: DEFAULT_AVATAR, joinDate: new Date().toISOString() };
  if (typeof saveUserProfile === 'function') saveUserProfile({ ...profile, cave: next, caveLifetime: cavePoints().lifetime });
  // Friends see the new look: the live profile republishes (it dedupes itself).
  if (state.settings.shareLive && typeof fbPublishFriendProfile === 'function') fbPublishFriendProfile();
  if (typeof renderMyCaveHome === 'function') renderMyCaveHome();
  if (typeof renderHomeHero === 'function') renderHomeHero();
  return next;
}

/* ── Cave Shop: spend the points you earn on new caves and decor ─
   Sims / Dreamlight Valley style: the shop sells looks, not power.
   Points items are bought with the balance (lifetime - spent). Grizzly
   items are never sold for points — they are a Grizzly perk, unlocked
   automatically while the account is Grizzly, and the button opens the
   usual Grizzly upgrade pitch (Stripe web checkout, never an in-app
   purchase). Purchases live in the profile (caveOwnedThemes /
   caveOwnedDecor) so they follow you to every device and the public
   cave page can render them. Shop themes reuse the real cave photos
   with a colour grade (photo + tint), so no new theme files are needed;
   shop decor tiles are crops of the same real photos. */
const CAVE_SHOP_THEMES = {
  // price in points; grizzly items cost no points and need Grizzly.
  midnight: { label: 'Midnight Den',       emoji: '🌙', photo: 'theme-forest.jpg', tint: 'rgba(15,15,50,.45)',  filter: 'hue-rotate(200deg) brightness(.7) saturate(1.2)',  price: 200, rarity: 'Rare',      grizzly: false },
  golden:   { label: 'Golden Hour Cave',   emoji: '🌅', photo: 'theme-arch.jpg',   tint: 'rgba(255,170,60,.30)', filter: 'sepia(.6) saturate(1.6) brightness(1.05)',      price: 150, rarity: 'Common',    grizzly: false },
  misty:    { label: 'Misty Hollow',       emoji: '🌫️', photo: 'theme-grotto.jpg', tint: 'rgba(200,220,220,.30)', filter: 'grayscale(.4) brightness(1.1) contrast(.9)',     price: 250, rarity: 'Rare',      grizzly: false },
  ember:    { label: 'Ember Grotto',       emoji: '🔥', photo: 'theme-den.jpg',    tint: 'rgba(255,90,20,.30)',  filter: 'sepia(.5) saturate(2) hue-rotate(-15deg) brightness(.95)', price: 400, rarity: 'Epic',  grizzly: false },
  aurora:   { label: 'Aurora Cave',        emoji: '🌌', photo: 'theme-cosmic.jpg', tint: 'rgba(80,255,170,.22)', filter: 'hue-rotate(90deg) saturate(1.6) brightness(1.05)', price: 0,   rarity: 'Epic',      grizzly: true },
  royal:    { label: 'Royal Bear Suite',   emoji: '👑', photo: 'theme-cozy.jpg',   tint: 'rgba(255,215,120,.30)', filter: 'sepia(.45) saturate(1.8) brightness(1.08)',     price: 0,   rarity: 'Legendary', grizzly: true },
  // Seasonal caves: limited-time 3D scenes, bought with points (500) so
  // anyone can earn them. They only appear in the shop inside their
  // window and can only be bought inside it; owners keep them forever
  // after the window closes. Halloween ends Nov 15, 2026 (urgency);
  // Christmas runs Dec 1–31, 2026.
  halloween: { label: 'Halloween Cave', emoji: '🎃', photo: 'scene-halloween-3d.jpg', scene: true, price: 500, rarity: 'Epic', grizzly: false, seasonal: true, availableUntil: '2026-11-15' },
  christmas: { label: 'Christmas Cave', emoji: '🎄', photo: 'scene-christmas-bear-3d.jpg', scene: true, price: 500, rarity: 'Epic', grizzly: false, seasonal: true, availableFrom: '2026-12-01', availableUntil: '2026-12-31' },
};
const CAVE_SHOP_DECOR = {
  lantern:    { label: 'Lantern glow',      emoji: '🏮', photo: 'decor-lantern.jpg',    price: 50,  rarity: 'Common',    grizzly: false },
  honeypot:   { label: 'Honey pot',         emoji: '🍯', photo: 'decor-honeypot.jpg',   price: 75,  rarity: 'Common',    grizzly: false },
  picnic:     { label: 'Picnic basket',     emoji: '🧺', photo: 'decor-picnic.jpg',     price: 80,  rarity: 'Common',    grizzly: false },
  mushroom:   { label: 'Mushroom patch',    emoji: '🍄', photo: 'decor-mushroom.jpg',   price: 100, rarity: 'Rare',      grizzly: false },
  campfire:   { label: 'Campfire',          emoji: '🔥', photo: 'decor-campfire.jpg',   price: 125, rarity: 'Rare',      grizzly: false },
  crystal:    { label: 'Crystal cluster',   emoji: '💎', photo: 'decor-crystal.jpg',    price: 150, rarity: 'Rare',      grizzly: false },
  chandelier: { label: 'Crystal chandelier', emoji: '✨', photo: 'decor-chandelier.jpg', price: 0,   rarity: 'Epic',      grizzly: true },
  throne:     { label: 'Bear throne',       emoji: '🪑', photo: 'decor-throne.jpg',     price: 0,   rarity: 'Legendary', grizzly: true },
  // Luxury decorations: the aspirational stuff, bought with LOTS of
  // points (never Grizzly) so a bear who has saved up can show it off.
  // They place like any other decor on the graded themes, and never
  // paste on top of a 3D scene — the one-image rule still holds.
  christmastree:{ label: 'Christmas Tree',     emoji: '🎄', photo: 'decor-christmastree.jpg',    price: 250,  rarity: 'Rare',      grizzly: false, seasonal: true },
  gifts:        { label: 'Wrapped Gifts',      emoji: '🎁', photo: 'decor-gifts.jpg',            price: 150,  rarity: 'Common',    grizzly: false, seasonal: true },
  snowman:      { label: 'Snowman',            emoji: '☃️', photo: 'decor-snowman.jpg',          price: 200,  rarity: 'Rare',      grizzly: false, seasonal: true },
  goldenbear:   { label: 'Golden Bear Statue', emoji: '🐻', photo: 'decor-lux-goldenbear.jpg',   price: 800,  rarity: 'Legendary', grizzly: false, luxury: true },
  marblehearth: { label: 'Marble Hearth',      emoji: '🏛️', photo: 'decor-lux-marblehearth.jpg', price: 1000, rarity: 'Legendary', grizzly: false, luxury: true },
  candelabra:   { label: 'Golden Candelabra',   emoji: '🕯️', photo: 'decor-lux-candelabra.jpg',   price: 750,  rarity: 'Epic',      grizzly: false, luxury: true },
  jeweledrug:   { label: 'Jeweled Rug',         emoji: '🧶', photo: 'decor-lux-jeweledrug.jpg',   price: 700,  rarity: 'Epic',      grizzly: false, luxury: true },
};
/* Furniture for the cave: real photos of furniture, bought with points
   like decor and placed in the scene. The bed is the Grizzly piece.
   Photos are CC-licensed (Openverse) and live in assets/caves/. */
const CAVE_SHOP_FURNITURE = {
  couch:  { label: 'Couch',  photo: 'furn-couch.jpg',  price: 200, rarity: 'Rare',      grizzly: false },
  table:  { label: 'Table',  photo: 'furn-table.jpg',  price: 150, rarity: 'Common',    grizzly: false },
  lamp:   { label: 'Lamp',   photo: 'furn-lamp.jpg',   price: 100, rarity: 'Common',    grizzly: false },
  sink:   { label: 'Sink',   photo: 'furn-sink.jpg',   price: 175, rarity: 'Rare',      grizzly: false },
  fridge: { label: 'Fridge', photo: 'furn-fridge.jpg', price: 300, rarity: 'Epic',      grizzly: false },
  bed:    { label: 'Bed',    photo: 'furn-bed.jpg',    price: 0,   rarity: 'Legendary', grizzly: true },
};
/* Add-on rooms for the cave: each one is a whole extra room, a single
   photorealistic 3D scene (assets/caves/scene-room-*-3d.jpg) — the same
   one-image rule as the themes, so nothing is ever pasted on top of a
   room scene. All points-priced so anyone can earn them. Owned rooms
   live in the profile (caveRooms) and show as tabs on the cave — the
   living room (your theme) plus every room you own. */
const CAVE_SHOP_ROOMS = {
  kitchen:  { label: 'Kitchen',   photo: 'scene-room-kitchen-3d.jpg',  price: 300, rarity: 'Rare', grizzly: false },
  bedroom:  { label: 'Bedroom',   photo: 'scene-room-bedroom-3d.jpg',  price: 400, rarity: 'Epic', grizzly: false },
  pantry:   { label: 'Pantry',    photo: 'scene-room-pantry-3d.jpg',   price: 250, rarity: 'Rare', grizzly: false },
  games:    { label: 'Game Room', photo: 'scene-room-games-3d.jpg',    price: 350, rarity: 'Epic', grizzly: false },
  bath:     { label: 'Bathroom',  photo: 'scene-room-bath-3d.jpg',     price: 300, rarity: 'Rare', grizzly: false },
  library:  { label: 'Library',   photo: 'scene-room-library-3d.jpg',  price: 450, rarity: 'Epic', grizzly: false },
  // Luxury rooms: whole extra rooms for bears who have banked a lot of
  // points. Same one-image 3D scenes, same room tabs, same caveRooms
  // storage — only the price is aspirational. Never Grizzly.
  royal:       { label: 'Royal Suite',  photo: 'scene-room-royal-3d.jpg',       price: 1500, rarity: 'Legendary', grizzly: false, luxury: true },
  spa:         { label: 'Spa Retreat',  photo: 'scene-room-spa-3d.jpg',         price: 1200, rarity: 'Epic',      grizzly: false, luxury: true },
  wine:        { label: 'Wine Cellar',  photo: 'scene-room-wine-3d.jpg',        price: 1000, rarity: 'Epic',      grizzly: false, luxury: true },
  observatory: { label: 'Observatory',  photo: 'scene-room-observatory-3d.jpg', price: 2000, rarity: 'Legendary', grizzly: false, luxury: true },
};
function caveRoomInfo (id) { return CAVE_SHOP_ROOMS[id] || null; }
function caveIsShopRoom (id) { return !!CAVE_SHOP_ROOMS[id]; }
// Owned rooms, in catalog order, from the profile (caveRooms).
function caveOwnedRooms () {
  const profile = (typeof loadUserProfile === 'function' && loadUserProfile()) || {};
  const owned = Array.isArray(profile.caveRooms) ? profile.caveRooms : [];
  return Object.keys(CAVE_SHOP_ROOMS).filter(id => owned.includes(id));
}
function caveThemeInfo (id) { return CAVE_THEMES[id] || CAVE_SHOP_THEMES[id] || null; }
function caveDecorInfo (id) { return CAVE_DECOR[id] || CAVE_SHOP_DECOR[id] || null; }
function caveFurnitureInfo (id) { return CAVE_SHOP_FURNITURE[id] || null; }
function caveIsShopTheme (id) { return !!CAVE_SHOP_THEMES[id]; }
function caveIsShopDecor (id) { return !!CAVE_SHOP_DECOR[id]; }
function caveIsShopFurniture (id) { return !!CAVE_SHOP_FURNITURE[id]; }
// Grizzly members own every Grizzly shop item automatically, for as long
// as they are Grizzly. Points items are owned only once bought.
function caveShopOwns (kind, id) {
  const catalog = kind === 'theme' ? CAVE_SHOP_THEMES : kind === 'decor' ? CAVE_SHOP_DECOR : kind === 'room' ? CAVE_SHOP_ROOMS : CAVE_SHOP_FURNITURE;
  const item = catalog[id];
  if (!item) return false;
  if (item.grizzly) return typeof hasGrizzly === 'function' && hasGrizzly();
  const profile = (typeof loadUserProfile === 'function' && loadUserProfile()) || {};
  const key = kind === 'theme' ? 'caveOwnedThemes' : kind === 'decor' ? 'caveOwnedDecor' : kind === 'room' ? 'caveRooms' : 'caveOwnedFurniture';
  return Array.isArray(profile[key]) && profile[key].includes(id);
}
// Seasonal window: a seasonal item is buyable only inside its dates
// (YYYY-MM-DD, local day). Non-seasonal items are always available.
// `now` is injectable so tests can freeze the date.
function caveSeasonalAvailable (item, now) {
  if (!item || !item.seasonal) return true;
  const d = now instanceof Date ? now : new Date(now || Date.now());
  const day = d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  if (item.availableFrom && day < item.availableFrom) return false;
  if (item.availableUntil && day > item.availableUntil) return false;
  return true;
}
// Short human window for the shop badge, e.g. "Until Nov 15" / "Dec 1 – Dec 31".
function caveSeasonalWindowLabel (item) {
  if (!item || !item.seasonal) return '';
  const fmt = s => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d).toLocaleDateString('en-US', { month: 'short', day: 'numeric' }); };
  if (item.availableFrom && item.availableUntil) return `${fmt(item.availableFrom)} – ${fmt(item.availableUntil)}`;
  if (item.availableUntil) return `Until ${fmt(item.availableUntil)}`;
  if (item.availableFrom) return `From ${fmt(item.availableFrom)}`;
  return 'Limited time';
}
// Buy a points item: validates the item, ownership, and the balance, then
// deducts the price from the spendable balance (lifetime - spent) and
// records the purchase. Returns {ok} or {ok:false, reason}. Spending
// never touches lifetime, so the Fireplace / Shelf / Bar Cart unlocks
// (based on lifetime) can never be lost by buying things.
function buyCaveShopItem (kind, id, now) {
  const catalog = kind === 'theme' ? CAVE_SHOP_THEMES : kind === 'decor' ? CAVE_SHOP_DECOR : kind === 'room' ? CAVE_SHOP_ROOMS : CAVE_SHOP_FURNITURE;
  const item = catalog[id];
  if (!item) return { ok: false, reason: 'unknown' };
  if (item.grizzly) return { ok: false, reason: 'grizzly' };
  // A seasonal cave can only be bought inside its window — after it
  // closes (or before it opens) the sale is gone, even from a crafted call.
  if (!caveSeasonalAvailable(item, now)) return { ok: false, reason: 'seasonal' };
  if (caveShopOwns(kind, id)) return { ok: false, reason: 'owned' };
  const pts = cavePoints();
  if (pts.balance < item.price) return { ok: false, reason: 'points', need: item.price - pts.balance };
  const profile = (typeof loadUserProfile === 'function' && loadUserProfile()) || { name: 'Foodie', avatar: DEFAULT_AVATAR, joinDate: new Date().toISOString() };
  const key = kind === 'theme' ? 'caveOwnedThemes' : kind === 'decor' ? 'caveOwnedDecor' : kind === 'room' ? 'caveRooms' : 'caveOwnedFurniture';
  const owned = [...new Set([...(Array.isArray(profile[key]) ? profile[key] : []), id])];
  if (typeof saveUserProfile === 'function') {
    saveUserProfile({ ...profile, caveSpent: (Number(profile.caveSpent) || 0) + item.price, caveLifetime: pts.lifetime, [key]: owned });
  }
  return { ok: true };
}
// Equip a shop item you own: a theme becomes the cave theme, a decoration
// joins the cave (up to 4), furniture joins the cave (up to 3). Returns
// false when it is not owned or when the cave is already full.
function equipCaveShopItem (kind, id) {
  if (!caveShopOwns(kind, id)) return false;
  const cave = getCave();
  if (kind === 'theme') { saveCave({ ...cave, theme: id }); return true; }
  if (kind === 'furniture') {
    if (cave.furniture.includes(id)) return true;
    if (cave.furniture.length >= CAVE_MAX_FURNITURE) return false;
    saveCave({ ...cave, furniture: [...cave.furniture, id].slice(0, CAVE_MAX_FURNITURE) });
    return true;
  }
  if (cave.decor.includes(id)) return true;
  if (cave.decor.length >= CAVE_MAX_DECOR) return false;
  saveCave({ ...cave, decor: [...cave.decor, id].slice(0, CAVE_MAX_DECOR) });
  return true;
}

/* ── Cave gifts: a visitor on your public cave page can leave you one
   gift a day — a food for your pantry or a small decor piece. The gift
   is recorded on your profile by api/cave-gift.js (caveGifts, newest
   first, capped at 20). Food lands in your pantry straight away; a
   decor gift waits here until you tap "Add to my cave". Nothing costs
   anything and there is no messaging — just the gift. */
function caveGifts () {
  const profile = (typeof loadUserProfile === 'function' && loadUserProfile()) || {};
  return (Array.isArray(profile.caveGifts) ? profile.caveGifts : []).filter(g => g && g.kind && g.id);
}
function caveUnseenGifts () { return caveGifts().filter(g => !g.seen); }
function markCaveGiftsSeen () {
  const profile = (typeof loadUserProfile === 'function' && loadUserProfile()) || null;
  if (!profile || !caveUnseenGifts().length) return;
  const gifts = caveGifts().map(g => ({ ...g, seen: true }));
  if (typeof saveUserProfile === 'function') saveUserProfile({ ...profile, caveGifts: gifts });
}
function markCaveGiftSeen (index) {
  const profile = (typeof loadUserProfile === 'function' && loadUserProfile()) || null;
  if (!profile) return;
  const gifts = caveGifts();
  if (!gifts[index]) return;
  gifts[index] = { ...gifts[index], seen: true, claimed: true };
  if (typeof saveUserProfile === 'function') saveUserProfile({ ...profile, caveGifts: gifts });
}
// Claim a gifted decor piece: it joins your cave if a slot is free.
// A gifted piece becomes yours (recorded as owned first, so saveCave's
// shop-ownership check keeps it). Food gifts are already in the pantry;
// claiming just marks them seen.
function claimCaveGift (index) {
  const gifts = caveGifts();
  const gift = gifts[index];
  if (!gift) return false;
  if (gift.kind === 'decor') {
    const cave = getCave();
    if (cave.decor.includes(gift.id)) { markCaveGiftSeen(index); return true; }
    if (cave.decor.length >= CAVE_MAX_DECOR) return false;
    const profile = (typeof loadUserProfile === 'function' && loadUserProfile()) || {};
    if (caveIsShopDecor(gift.id) && !caveShopOwns('decor', gift.id)) {
      const owned = [...new Set([...(Array.isArray(profile.caveOwnedDecor) ? profile.caveOwnedDecor : []), gift.id])];
      if (typeof saveUserProfile === 'function') saveUserProfile({ ...profile, caveOwnedDecor: owned });
    }
    saveCave({ ...cave, decor: [...cave.decor, gift.id] });
  }
  markCaveGiftSeen(index);
  return true;
}

/* ── Pantry: buy food with points, throw it in food fights ──
   Each food costs 5 points and adds one to the pantry. The pantry lives
   in the profile (pantry: {foodId: count}) and syncs with the cloud save.
   Throwing a food you own in the pantry uses one up; when the pantry is
   empty for that food (or you never bought any), the food fight works
   exactly as it does today — nothing is ever locked behind the pantry. */
const PANTRY_PRICE = 5;
const CAVE_PANTRY = {
  pie:       { label: 'Pie',       photo: 'assets/food/pie.jpg' },
  taco:      { label: 'Taco',      photo: 'assets/food/tacos.jpg' },
  spaghetti: { label: 'Spaghetti', photo: 'assets/food/pasta.jpg' },
  donut:     { label: 'Donut',     photo: 'assets/food/donut.jpg' },
  pizza:     { label: 'Pizza',     photo: 'assets/food/pizza.jpg' },
  cake:      { label: 'Cake',      photo: 'assets/food/cheesecake.jpg' },
  burger:    { label: 'Burger',    photo: 'assets/food/burger.jpg' },
  hotdog:    { label: 'Hot Dog',   photo: 'assets/food/hotdog.jpg' },
  sushi:     { label: 'Sushi',     photo: 'assets/food/sushi.jpg' },
  ramen:     { label: 'Ramen',     photo: 'assets/food/ramen.jpg' },
  icecream:  { label: 'Ice Cream', photo: 'assets/food/gelato.jpg' },
  cupcake:   { label: 'Cupcake',   photo: 'assets/food/cupcake.jpg' },
  cookie:    { label: 'Cookie',    photo: 'assets/food/cookie.jpg' },
  popcorn:   { label: 'Popcorn',   photo: 'assets/food/popcorn.jpg' },
  fries:     { label: 'Fries',     photo: 'assets/food/fries.jpg' },
  sandwich:  { label: 'Sandwich',  photo: 'assets/food/grilled_cheese.jpg' },
  burrito:   { label: 'Burrito',   photo: 'assets/food/burrito.jpg' },
  pancake:   { label: 'Pancake',   photo: 'assets/food/pancakes.jpg' },
  waffle:    { label: 'Waffle',    photo: 'assets/food/waffles.jpg' },
  cheese:    { label: 'Cheese',    photo: 'assets/food/mac_and_cheese.jpg' },
  egg:       { label: 'Egg',       photo: 'assets/food/omelette.jpg' },
  bacon:     { label: 'Bacon',     photo: 'assets/food/bacon.jpg' },
  corn:      { label: 'Corn',      photo: 'assets/food/corn.jpg' },
  apple:     { label: 'Apple',     photo: 'assets/food/apple.jpg' },
  pretzel:   { label: 'Pretzel',   photo: 'assets/food/pretzel.jpg' },
};
function pantryCount (id) {
  const profile = (typeof loadUserProfile === 'function' && loadUserProfile()) || {};
  return Math.max(0, Math.floor(Number((profile.pantry || {})[id]) || 0));
}
function buyPantryItem (id) {
  const item = CAVE_PANTRY[id];
  if (!item) return { ok: false, reason: 'unknown' };
  const pts = cavePoints();
  if (pts.balance < PANTRY_PRICE) return { ok: false, reason: 'points', need: PANTRY_PRICE - pts.balance };
  const profile = (typeof loadUserProfile === 'function' && loadUserProfile()) || { name: 'Foodie', avatar: DEFAULT_AVATAR, joinDate: new Date().toISOString() };
  const pantry = { ...(profile.pantry || {}) };
  pantry[id] = Math.floor(Number(pantry[id]) || 0) + 1;
  if (typeof saveUserProfile === 'function') {
    saveUserProfile({ ...profile, pantry, caveSpent: (Number(profile.caveSpent) || 0) + PANTRY_PRICE, caveLifetime: pts.lifetime });
  }
  return { ok: true, count: pantry[id] };
}
// Use one pantry food for a throw. Returns true when stock was used;
// false when the pantry is empty for that food (the throw still goes
// ahead exactly as it does today).
function usePantryFood (id) {
  if (pantryCount(id) <= 0) return false;
  const profile = (typeof loadUserProfile === 'function' && loadUserProfile()) || null;
  if (!profile) return false;
  const pantry = { ...(profile.pantry || {}) };
  pantry[id] = Math.max(0, Math.floor(Number(pantry[id]) || 0) - 1);
  if (typeof saveUserProfile === 'function') saveUserProfile({ ...profile, pantry });
  return true;
}

/* ── Mystery Box: the recurring points sink ──
   Every other shop item is a one-time purchase, so a bear who owns
   everything has nothing left to want and no reason to keep earning.
   The Mystery Box costs 100 points and hands over one random decor
   piece you don't own yet (points decor and luxury decor only — never
   a Grizzly piece). When you own every decor piece there is nothing
   left to win, so the box says so instead of taking your points. */
const MYSTERY_BOX_PRICE = 100;
function mysteryBoxPool () {
  const profile = (typeof loadUserProfile === 'function' && loadUserProfile()) || {};
  const owned = new Set(Array.isArray(profile.caveOwnedDecor) ? profile.caveOwnedDecor : []);
  return Object.entries(CAVE_SHOP_DECOR).filter(([id, d]) => !d.grizzly && !owned.has(id));
}
function buyMysteryBox () {
  const pool = mysteryBoxPool();
  if (!pool.length) return { ok: false, reason: 'allowned' };
  const pts = cavePoints();
  if (pts.balance < MYSTERY_BOX_PRICE) return { ok: false, reason: 'points', need: MYSTERY_BOX_PRICE - pts.balance };
  const [id, item] = pool[Math.floor(Math.random() * pool.length)];
  const profile = (typeof loadUserProfile === 'function' && loadUserProfile()) || { name: 'Foodie', avatar: DEFAULT_AVATAR, joinDate: new Date().toISOString() };
  const owned = [...new Set([...(Array.isArray(profile.caveOwnedDecor) ? profile.caveOwnedDecor : []), id])];
  if (typeof saveUserProfile === 'function') {
    saveUserProfile({ ...profile, caveSpent: (Number(profile.caveSpent) || 0) + MYSTERY_BOX_PRICE, caveLifetime: pts.lifetime, caveOwnedDecor: owned });
  }
  return { ok: true, id, label: item.label };
}
// Daily check-in streak: coming back every day pays more, and every
// 7th day also drops a bonus decor piece you don't own yet (base points
// decor only — never a Grizzly piece). Missing a day resets the streak
// to day 1; there is no punishment beyond the reset. The streak lives
// in the profile (caveStreak / caveStreakDate) so it follows the
// account, and the rewards are daily bonuses, so they count toward
// lifetime exactly like the old flat +5.
const CAVE_STREAK_REWARDS = [5, 5, 10, 10, 15, 15, 25];
function caveStreakInfo () {
  const profile = (typeof loadUserProfile === 'function' && loadUserProfile()) || {};
  return { streak: Math.max(0, Math.floor(Number(profile.caveStreak) || 0)), date: String(profile.caveStreakDate || '') };
}
function grantDailyBonus () {
  if (!window._ftbUid) return false;
  const profile = (typeof loadUserProfile === 'function' && loadUserProfile()) || null;
  if (!profile) return false;
  const today = new Date().toDateString();
  if (profile.caveBonusDate === today) return false;
  const yesterday = new Date(Date.now() - 86400000).toDateString();
  const streak = profile.caveStreakDate === yesterday ? Math.max(0, Math.floor(Number(profile.caveStreak) || 0)) + 1 : 1;
  const reward = CAVE_STREAK_REWARDS[Math.min(streak, 7) - 1];
  const pts = cavePoints();
  const next = { ...profile, caveBonus: (Number(profile.caveBonus) || 0) + reward, caveBonusDate: today,
    caveStreak: streak, caveStreakDate: today,
    caveLifetime: Math.max(pts.total + pts.bonus + pts.fun + reward, pts.lifetime) };
  // Day 7 (and every 7th day after): a bonus decor piece you don't own
  // yet. If you own them all, it's just the points.
  let bonusDecor = null;
  if (streak % 7 === 0) {
    const owned = new Set(Array.isArray(profile.caveOwnedDecor) ? profile.caveOwnedDecor : []);
    const pool = Object.entries(CAVE_SHOP_DECOR).filter(([id, d]) => !d.grizzly && !d.luxury && !owned.has(id));
    if (pool.length) {
      bonusDecor = pool[Math.floor(Math.random() * pool.length)];
      next.caveOwnedDecor = [...new Set([...(Array.isArray(profile.caveOwnedDecor) ? profile.caveOwnedDecor : []), bonusDecor[0]])];
    }
  }
  if (typeof saveUserProfile === 'function') saveUserProfile(next);
  // The points and streak land silently now: a toast on every open was
  // the first popup of the daily pile-up (Connie, 2026-12-07). The cave
  // still shows the streak and the balance.
  return true;
}
// A reward notice the server left on your profile (e.g. a friend joined
// from your invite: +50 cave points). Show it once, then clear it so it
// never repeats.
function drainCaveRewardNotice () {
  const profile = (typeof loadUserProfile === 'function' && loadUserProfile()) || null;
  if (!profile || !profile.caveRewardNotice) return;
  // One unbidden surface per session: if the slot is already used, the
  // notice stays on the profile and shows in a later session instead.
  if (typeof window !== 'undefined' && window.claimCalmSlot && !window.claimCalmSlot()) return;
  const text = String(profile.caveRewardNotice.text || '');
  if (typeof saveUserProfile === 'function') saveUserProfile({ ...profile, caveRewardNotice: null });
  if (text && typeof showToast === 'function') showToast('A friend joined!', text, 'success');
}

// The name friends see: the one you typed, else your Google first name.
// "Foodie" is only the placeholder, and showed every friend as "Foodie".
function shownName () {
  const profile = (typeof loadUserProfile === 'function' && loadUserProfile()) || {};
  const typed = String(profile.name || '').trim();
  if (typed && typed.toLowerCase() !== 'foodie') return typed;
  let google = '';
  try { google = String(firebase.auth().currentUser?.displayName || '').trim().split(/\s+/)[0]; } catch { /* signed out */ }
  return google || typed;
}

function getProfileShareId () {
  if (!state.settings.profileShareId) {
    state.settings.profileShareId = uid();
    try { localStorage.setItem(SETTINGS_KEY, JSON.stringify(state.settings)); } catch { /* storage full */ }
  }
  return state.settings.profileShareId;
}

function profileHasContent (data) {
  return !!(data?.picks?.length || data?.w?.length || data?.wants?.length);
}

function encodeProfileLink (data) {
  const encoded = btoa(unescape(encodeURIComponent(JSON.stringify(data))));
  return window.location.href.split('?')[0].split('#')[0] + '#profile=' + encodeURIComponent(encoded);
}

/* ── Friends' feed: what the people you follow ate lately ──
   After you share your link, your latest activity is published (signed-in
   only) so followers see it live. Friends' data is untrusted: re-shaped,
   clipped and escaped like profile links. */
const FRIENDS_LIVE_EVERY = 30 * 60 * 1000;
let _friendsLiveAt = 0;

function buildRecentActivity () {
  const items = [];
  const day = v => String(v || '').slice(0, 10);
  (state.restaurants || []).forEach(r => {
    const base = { n: String(r.name || '').slice(0, 60), c: String(r.cuisine || '').slice(0, 40), a: String(r.address || '').slice(0, 60) };
    if (!base.n) return;
    const visits = Array.isArray(r.visits) ? r.visits : [];
    visits.forEach(v => { if (v.date) items.push({ ...base, k: 'visit', r: Math.round(Number(v.rating) || 0), at: day(v.date) }); });
    if (!visits.length && r.dateVisited) items.push({ ...base, k: 'visit', r: r.myRating || 0, at: day(r.dateVisited) });
    dishesOf(r).forEach(d => {
      if (d.verdict === 'again' && d.date) items.push({ ...base, k: 'dish', d: String(d.name).slice(0, 40), at: day(d.date) });
    });
    if (r.status === 'want-to-try' && r.dateAdded) items.push({ ...base, k: 'save', at: day(r.dateAdded) });
  });
  return items.filter(i => /^\d{4}-\d{2}-\d{2}$/.test(i.at)).sort((a, b) => b.at.localeCompare(a.at)).slice(0, 15);
}

// Your Want to Try list, published with the live profile so your cave
// page can show it (api/creator.js). A want is a place you have NOT been
// to: it is labeled a want everywhere it appears and never joins the
// picks, which are recommendations only (been there, and liked it).
// Same shape and clipping as a pick, minus the rating and orders.
function buildProfileWants () {
  return [...(state.restaurants || [])]
    .filter(isAvailableSpot)
    .filter(r => r.status === 'want-to-try')
    .slice(0, 40)
    .map(r => {
      const want = { n: r.name, c: niceCuisine(r.cuisine), a: (r.address || '').slice(0, 60) };
      // Data-URL photos are far too big to publish, and cutting one breaks it.
      const photo = safeUrl(r.photo || '');
      if (/^https?:/i.test(photo) && photo.length <= 300) want.p = photo;
      return want;
    })
    .filter(w => w.n);
}

// What friends who follow your link can see, or null while you're not sharing.
function buildLiveProfile () {
  if (!state.settings.shareLive || !state.settings.profileShareId) return null;
  const { ts, ...profile } = buildProfileData();
  const me = (typeof loadUserProfile === 'function' && loadUserProfile()) || {};
  return { id: profile.id, u: profile.u, av: normalizeAvatar(me.avatar), profile: { ...profile, wants: buildProfileWants() }, recent: buildRecentActivity() };
}

function startSharingLive () {
  if (state.settings.shareLive) return;
  state.settings.shareLive = true;
  getProfileShareId();
  try { localStorage.setItem(SETTINGS_KEY, JSON.stringify(state.settings)); } catch { /* storage full */ }
  if (typeof fbPublishFriendProfile === 'function') fbPublishFriendProfile();
  renderFriendsLiveNote();
}

function stopSharingLive () {
  state.settings.shareLive = false;
  try { localStorage.setItem(SETTINGS_KEY, JSON.stringify(state.settings)); } catch { /* storage full */ }
  if (typeof fbUnpublishFriendProfile === 'function') fbUnpublishFriendProfile(state.settings.profileShareId);
  renderFriendsLiveNote();
  showToast('Sharing paused', "Friends keep what they already have, but won't see new visits.", 'info');
}

function renderFriendsLiveNote () {
  const el = document.getElementById('friends-live-note');
  if (!el) return;
  if (!state.settings.shareLive) { el.innerHTML = ''; return; }
  el.innerHTML = window._ftbUid
    ? 'Friends with your link see your latest visits. <button type="button" class="auth-link-btn" id="friends-stop-live">Stop sharing</button>'
    : 'Sign in so friends see your new visits as they happen. <button type="button" class="auth-link-btn" id="friends-live-signin">Sign in</button>';
  el.querySelector('#friends-stop-live')?.addEventListener('click', stopSharingLive);
  el.querySelector('#friends-live-signin')?.addEventListener('click', () => { closeFoodieFriends(); setTimeout(() => openAuthModal(), 150); });
}

// Friends see your name on the invite, so ask for one the first time.
function ensureInviteName () {
  const profile = (typeof loadUserProfile === 'function' && loadUserProfile()) || {};
  // "Foodie" is the placeholder every new profile starts with, not a real name.
  const current = String(profile.name || '').trim();
  if (current && current.toLowerCase() !== 'foodie') return true;
  const known = shownName();
  if (known && known.toLowerCase() !== 'foodie') { saveUserProfile({ ...profile, name: known }); return true; }
  const name = String(window.prompt('What name should your friends see on your invite?') || '').trim().slice(0, 30);
  if (!name) return false;
  saveUserProfile({ ...profile, name });
  return true;
}

// The one invite link: your picks to follow (or just your name, before you've
// rated anything), plus your free-month invite code when you're signed in.
// It goes through invite.html, whose link preview says "You're invited".
// Just enough to follow you (your share id and name): short enough for a QR
// code a phone camera reads easily. Your picks arrive live once they follow.
function buildFollowLink (ref = window._ftbUid || '') {
  const profile = (typeof loadUserProfile === 'function' && loadUserProfile()) || {};
  const data = { v: 2, id: getProfileShareId(), u: String(profile.name || '').slice(0, 30), picks: [], w: [], ts: Date.now() };
  const link = encodeProfileLink(data).replace(/\/app\.html#profile=/, '/invite.html#profile=');
  return ref && /^[A-Za-z0-9]{10,64}$/.test(ref) ? link.replace('#profile=', `?ref=${ref}#profile=`) : link;
}

// Bundled with the app (app.html loads qrcode.min.js before friends.js), so
// the QR codes render offline with no CDN. This path is only the fallback
// lazy-load if that script tag is ever missing.
const QR_SCRIPT_URL = 'qrcode.min.js';
async function ensureQrCode () {
  if (window.QRCode) return true;
  if (typeof window.ftbLoadScript !== 'function') return false;
  try {
    await window.ftbLoadScript(QR_SCRIPT_URL);
    return !!window.QRCode;
  } catch {
    return false;
  }
}
window.ensureQrCode = ensureQrCode;

// Draws `text` as a QR code on `canvas` (qrcodejs renders into a div first).
function drawQr (canvas, text) {
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  if (!window.QRCode) return false;
  try {
    const tmp = document.createElement('div');
    new QRCode(tmp, { text, width: canvas.width, height: canvas.height, colorDark: '#1b130b', colorLight: '#ffffff', correctLevel: QRCode.CorrectLevel.M });
    const img = tmp.querySelector('img');
    const paint = src => { const i = new Image(); i.onload = () => ctx.drawImage(i, 0, 0, canvas.width, canvas.height); i.src = src; };
    const qrCanvas = tmp.querySelector('canvas');
    if (qrCanvas) ctx.drawImage(qrCanvas, 0, 0, canvas.width, canvas.height);
    else if (img?.src) paint(img.src);
    else setTimeout(() => { const later = tmp.querySelector('img'); if (later?.src) paint(later.src); }, 200);
    return true;
  } catch { return false; }
}

// Friends: a QR code a friend scans with their camera to follow you.
// Free for everyone, like inviting: more people on Feed The Bear.
async function showFollowQr () {
  if (!ensureInviteName()) return;
  startSharingLive();
  const box = document.getElementById('friends-qr');
  if (!box) return;
  box.classList.remove('hidden');
  const note = box.querySelector('.friends-qr-note');
  if (!window.QRCode && note) note.textContent = 'Loading QR code…';
  await ensureQrCode();
  const ok = drawQr(document.getElementById('friends-qr-canvas'), buildFollowLink());
  if (note) {
    note.textContent = ok
      ? "Point a friend's phone camera at this. They follow you (and get 14 days of Grizzly free)."
      : "The QR code couldn't load. Use Invite a friend to send your link instead.";
  }
  trackProductEvent('friend_qr_shown');
}

function buildInviteLink (ref = window._ftbUid || '') {
  const link = encodeProfileLink(buildProfileData()).replace(/\/app\.html#profile=/, '/invite.html#profile=');
  return ref && /^[A-Za-z0-9]{10,64}$/.test(ref) ? link.replace('#profile=', `?ref=${ref}#profile=`) : link;
}

// Invites you've sent (newest first). Each has its own random code, so the
// server can say when it was opened and who joined. The name you gave it
// ("Mom", from your contacts or typed) is sent with the invite so it shows
// on any phone you sign in on; only you ever see your invites list.
const INVITES_SENT_KEY = 'ftb_invites_sent_v1';
function getSentInvites () {
  try {
    const list = JSON.parse(localStorage.getItem(INVITES_SENT_KEY) || '[]');
    if (!Array.isArray(list)) return [];
    // Older entries were just the date.
    return list.map(e => (typeof e === 'string' ? { at: e, code: '', name: '' } : e))
      .filter(e => e && typeof e.at === 'string')
      .map(e => ({ at: e.at, code: /^[a-z0-9]{16,32}$/.test(e.code || '') ? e.code : '', name: String(e.name || '').slice(0, 40), via: e.via === 'sms' ? 'sms' : 'share' }));
  } catch { return []; }
}
function noteInviteSent (entry = {}) {
  const item = { at: new Date().toISOString(), code: entry.code || '', name: entry.name || '', via: entry.via === 'sms' ? 'sms' : 'share' };
  try { localStorage.setItem(INVITES_SENT_KEY, JSON.stringify([item, ...getSentInvites()].slice(0, 50))); } catch { /* private mode */ }
  if (!document.getElementById('friends-overlay')?.classList.contains('hidden')) renderFriendsList();
}
function fmtInviteDate (iso) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return 'Sent';
  const days = Math.floor((Date.now() - d.getTime()) / 86400000);
  if (days < 1) return 'Today';
  if (days === 1) return 'Yesterday';
  if (days < 7) return `${days} days ago`;
  return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}
function newInviteCode () {
  const abc = 'abcdefghijklmnopqrstuvwxyz0123456789';
  const bytes = new Uint8Array(20);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, b => abc[b % abc.length]).join('');
}

// Picking someone from the phone's contacts: just their name, no permission
// prompt. The Android app uses the system picker (ContactPickerPlugin.java);
// Chrome on Android has navigator.contacts. Elsewhere you type the name.
function contactPicker () {
  const native = window.Capacitor?.isNativePlatform?.() ? window.Capacitor.Plugins?.ContactPicker : null;
  if (native) return async () => String((await native.pick())?.name || '');
  if (navigator.contacts?.select && 'ContactsManager' in window) {
    return async () => String((await navigator.contacts.select(['name'], { multiple: false }))?.[0]?.name?.[0] || '');
  }
  return null;
}

// "Who's this invite for?" Resolves to { name, phone, via } ('share' or
// 'sms'), or null if closed. A skipped name resolves with name ''.
function askInviteRecipient (onSend) {
  return new Promise((resolve, reject) => {
    document.getElementById('invite-who')?.remove();
    const pick = contactPicker();
    const el = document.createElement('div');
    el.id = 'invite-who';
    el.className = 'modal-overlay invite-who';
    el.setAttribute('role', 'dialog');
    el.setAttribute('aria-modal', 'true');
    el.setAttribute('aria-labelledby', 'invite-who-title');
    el.innerHTML = `<form class="invite-who-card">
      <button type="button" class="invite-who-close icon-btn" aria-label="Close">✕</button>
      <h3 id="invite-who-title">Who's this invite for?</h3>
      <p class="invite-who-hint">So you can see when they open it and join. Only you see this name.</p>
      ${pick ? '<button type="button" class="btn-secondary invite-who-contacts">📇 Pick from contacts</button>' : ''}
      <input class="form-input invite-who-name" type="text" maxlength="40" placeholder="Their name" autocomplete="off" aria-label="Their name" />
      <input class="form-input invite-who-phone" type="tel" maxlength="20" placeholder="Their phone number (optional)" autocomplete="off" inputmode="tel" aria-label="Their phone number" />
      <button type="submit" class="btn-primary invite-who-send">Send invite</button>
      <button type="button" class="btn-secondary invite-who-text">📱 Text them the invite</button>
      <p class="invite-who-hint">Texting opens your phone's messaging app with the invite ready to send — we never send it for you.</p>
      <button type="button" class="invite-who-skip">Skip</button>
    </form>`;
    document.body.appendChild(el);
    const input = el.querySelector('.invite-who-name');
    const phoneInput = el.querySelector('.invite-who-phone');
    let finished = false;
    const done = val => {
      if (finished) return;
      finished = true;
      el.remove();
      // Safari needs Web Share inside this tap, not an awaited continuation.
      try { resolve(val !== null && onSend ? onSend(val) : val); }
      catch (err) { reject(err); }
    };
    const who = via => ({ name: input.value.trim().slice(0, 40), phone: phoneInput.value.trim(), via });
    el.querySelector('form').addEventListener('submit', e => { e.preventDefault(); done(who('share')); });
    el.querySelector('.invite-who-text').addEventListener('click', () => done(who('sms')));
    el.querySelector('.invite-who-skip').addEventListener('click', () => done({ name: '', phone: '', via: 'share' }));
    el.querySelector('.invite-who-close').addEventListener('click', () => done(null));
    el.addEventListener('click', e => { if (e.target === el) done(null); });
    el.addEventListener('keydown', e => { if (e.key === 'Escape') { e.stopPropagation(); done(null); } });
    el.querySelector('.invite-who-contacts')?.addEventListener('click', async () => {
      try {
        const name = (await pick()).trim();
        if (name) { input.value = name.slice(0, 40); el.querySelector('.invite-who-send').focus(); }
      } catch { input.focus(); }
    });
    if (!pick) setTimeout(() => input.focus(), 60);
  });
}

// `ref` is your account id for the free-month reward (firebase.js passes it).
// Anyone can invite, free or Grizzly (following more than one friend is Grizzly).
let _friendInvitePending = false;
async function inviteFriend ({ ref = window._ftbUid || '' } = {}) {
  if (_friendInvitePending) return;
  if (!ensureInviteName()) return;
  _friendInvitePending = true;
  try {
    await askInviteRecipient(who => sendFriendInvite(who, ref));
  } catch (err) {
    console.warn('Friend invite failed:', err);
    showToast('Invite not sent', 'Please try again or copy your link from Friends.', 'error');
  } finally { _friendInvitePending = false; }
}

async function sendFriendInvite (who, ref) {
  const rec = typeof who === 'string' ? { name: who, phone: '', via: 'share' } : (who || {});
  const name = String(rec.name || '').slice(0, 40);
  const phone = String(rec.phone || '').replace(/[^\d+]/g, '').slice(0, 20);
  const via = rec.via === 'sms' ? 'sms' : 'share';
  const data = buildProfileData();
  // Signed in: a code of its own, so this invite can be followed up.
  const code = window._ftbUid ? newInviteCode() : '';
  let url = buildInviteLink(ref);
  if (code) {
    // The name rides along so the invite shows who it was for on any phone.
    handleApi('POST', { body: { action: 'invite', code, name } }).catch(err => console.warn('Invite tracking unavailable:', err));
    const [base, hash] = url.split('#');
    url = `${base}${base.includes('?') ? '&' : '?'}i=${code}${hash ? `#${hash}` : ''}`;
  }
  const hasPicks = profileHasContent(data);
  const hi = name ? `Hey ${name.split(/\s+/)[0]}! ` : '';
  // Says what the app is and exactly what tapping the link does.
  const text = hi + "I'm using Feed the Bear to save places to eat and what to order there. "
    + (hasPicks
      ? 'Tap my link to join free. You\'ll follow me and can add any of my spots to your list with one tap.'
      : 'Tap my link to join free and follow me, so we can share spots.')
    + (ref ? ' (You get 14 days of Grizzly free with it.)' : '');
  startSharingLive();
  trackProductEvent('friend_invite', { withProfile: hasPicks, withRef: !!ref, named: !!name, tracked: !!code, via });
  if (via === 'sms') {
    // No SMS backend: open their own texting app with the invite ready to send.
    // Record it first: opening the texting app can leave this page at once.
    noteInviteSent({ code, name, via: 'sms' });
    window.location.href = `sms:${phone}?&body=${encodeURIComponent(`${text} ${url}`)}`;
    return;
  }
  try {
    if (navigator.share) {
      await navigator.share({ title: 'Feed the Bear', text, url });
      noteInviteSent({ code, name, via: 'share' });
      return;
    }
  } catch (err) {
    if (err && err.name === 'AbortError') return;
    showToast('Share sheet unavailable', 'Choose Text message, Email, WhatsApp or Copy below.', 'info');
  }
  try {
    await shareWithMenu({ title: 'Feed the Bear', text, url });
    noteInviteSent({ code, name, via: 'share' });
  } catch (err) {
    if (err?.name !== 'AbortError') throw err;
  }
}

// Opened from an invite (app.html?i=<code>): tell the inviter it was opened,
// and keep the code so it can be marked joined once they sign in.
const INVITE_CODE_KEY = 'ftb_invite_code_v1';
(function captureInviteCode () {
  try {
    const params = new URLSearchParams(window.location.search);
    const code = params.get('i') || '';
    if (!/^[a-z0-9]{16,32}$/.test(code)) return;
    params.delete('i');
    const rest = params.toString();
    history.replaceState(history.state, '', window.location.pathname + (rest ? `?${rest}` : '') + window.location.hash);
    if (getSentInvites().some(e => e.code === code)) return; // your own link
    localStorage.setItem(INVITE_CODE_KEY, code);
    fetch('/api/handle', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'inviteOpened', code }) }).catch(() => {});
  } catch { /* private mode */ }
})();
// Came from someone's public page (app.html?src=<handle>, api/creator.js):
// counted as a join on their page once they sign in.
const PAGE_SRC_KEY = 'ftb_page_src_v1';
(function capturePageSource () {
  try {
    const params = new URLSearchParams(window.location.search);
    const src = String(params.get('src') || '').toLowerCase();
    if (!params.has('src')) return;
    params.delete('src');
    const rest = params.toString();
    history.replaceState(history.state, '', window.location.pathname + (rest ? `?${rest}` : '') + window.location.hash);
    if (/^[a-z0-9_]{3,20}$/.test(src)) localStorage.setItem(PAGE_SRC_KEY, src); // HANDLE_RE isn't defined yet here
  } catch { /* private mode */ }
})();
async function notePageJoined () {
  let handle = '';
  try { handle = localStorage.getItem(PAGE_SRC_KEY) || ''; } catch { return; }
  if (!handle || !window._ftbUid) return;
  try {
    const { ok, status } = await handleApi('POST', { body: { action: 'pageJoined', handle } });
    if (ok || (status >= 200 && status < 500 && status !== 429)) localStorage.removeItem(PAGE_SRC_KEY);
  } catch { /* next time */ }
}

async function noteInviteJoined () {
  notePageJoined();
  let code = '';
  try { code = localStorage.getItem(INVITE_CODE_KEY) || ''; } catch { return; }
  if (!code || !window._ftbUid) return;
  try {
    startSharingLive();
    if (typeof fbPublishFriendProfile === 'function') await fbPublishFriendProfile();
    const { ok, status } = await handleApi('POST', { body: { action: 'inviteJoined', code, me: getProfileShareId() } });
    if (ok || status === 400) localStorage.removeItem(INVITE_CODE_KEY);
  } catch { /* next time */ }
}
window.noteInviteJoined = noteInviteJoined;

let _inviteStatus = {};
// Every invite you sent is on the server, so they show on any phone you sign
// in on, not just the one that sent them (that phone also remembers who for).
let _serverInvites = [];
async function loadInviteStatus () {
  if (!window._ftbUid) return;
  try {
    const { ok, status, data } = await handleApi('GET', { query: '?invites=1' });
    if (!ok || !Array.isArray(data.invites)) { noteFriendsError('your invites', status, data); return; }
    clearFriendsError('your invites');
    _inviteStatus = Object.fromEntries(data.invites.map(r => [r.code, r]));
    _serverInvites = data.invites
      .filter(r => r && /^[a-z0-9]{16,32}$/.test(r.code || ''))
      .map(r => ({ at: String(r.at || ''), code: r.code, name: String(r.name || '').slice(0, 40), via: 'share' }));
    if (!document.getElementById('friends-overlay')?.classList.contains('hidden')) renderFriendsList();
  } catch { noteFriendsError('your invites', 0, {}); }
}

function sanitizeRecent (list) {
  const str = (v, n) => String(v ?? '').slice(0, n);
  return (Array.isArray(list) ? list : []).slice(0, 15).map(x => ({
    k: ['visit', 'dish', 'save'].includes(x?.k) ? x.k : '',
    n: str(x?.n, 60), c: str(x?.c, 40), a: str(x?.a, 60), d: str(x?.d, 40),
    r: Math.max(0, Math.min(5, Math.round(Number(x?.r) || 0))),
    at: /^\d{4}-\d{2}-\d{2}$/.test(str(x?.at, 10)) ? str(x.at, 10) : '',
  })).filter(x => x.k && x.n && x.at);
}

// Pull followed friends' live profiles (at most every 30 minutes).
async function refreshFriendsLive (force = false) {
  const generation = _dataGeneration;
  if (typeof fbFetchFriendProfiles !== 'function') return;
  if (!force && Date.now() - _friendsLiveAt < FRIENDS_LIVE_EVERY) return;
  const friends = getFriends().filter(f => f.data?.id);
  if (!friends.length) return;
  _friendsLiveAt = Date.now();
  const docs = await fbFetchFriendProfiles(friends.map(f => f.data.id));
  if (generation !== _dataGeneration || window._ftbAccountSwitching) return;
  let changed = false;
  const list = getFriends();
  docs.forEach((doc, i) => {
    if (!doc) return;
    const entry = list.find(f => f.key === friends[i].key);
    if (!entry) return;
    const data = sanitizeFriendData({ ...(doc.profile || {}), id: friends[i].data.id, u: doc.u || entry.name });
    entry.data = data;
    entry.name = data.u || entry.name;
    entry.recent = sanitizeRecent(doc.recent);
    entry.av = typeof doc.av === 'string' ? doc.av.slice(0, 20) : '';
    entry.liveAt = Date.now();
    changed = true;
  });
  if (changed) {
    saveFriends(list, { touch: false });
    repairFriendNotes();
    renderFriendsFeedHome();
    renderLovedNearYou();
    if (!document.getElementById('friends-overlay')?.classList.contains('hidden')) renderFriendsList();
  }
}
window.addEventListener('load', () => setTimeout(() => { refreshFriendsLive(); repairFriendNotes(); }, 3000));

function feedAgo (day) {
  const [y, m, d] = String(day).split('-').map(Number);
  if (!y) return '';
  const days = Math.round((new Date().setHours(0, 0, 0, 0) - new Date(y, m - 1, d).getTime()) / 86400000);
  if (days <= 0) return 'today';
  if (days === 1) return 'yesterday';
  if (days < 7) return `${days}d ago`;
  if (days < 60) return `${Math.round(days / 7)}w ago`;
  return `${Math.round(days / 30)}mo ago`;
}

function friendsFeedItems () {
  const items = [];
  getFriends().forEach(f => {
    const who = { name: f.name || 'Friend', av: f.av || '' };
    if (Array.isArray(f.recent) && f.recent.length) {
      f.recent.forEach(x => items.push({ ...x, who }));
    } else {
      // Not live yet: show their go-to orders from the link they shared.
      (f.data?.picks || []).slice(0, 3).forEach(p => items.push({ k: p.g?.length ? 'dish' : 'visit', n: p.n, c: p.c, a: p.a, d: p.g?.[0] || '', r: p.r, at: '', who }));
    }
  });
  return items.sort((a, b) => (b.at || '').localeCompare(a.at || '')).slice(0, 6);
}

/* ── Loved Near You This Week (ftb-v251) ─────────────────────
   Been-and-loved, near you, this week - from the caves you
   follow. A row only exists when a followed cave logged a
   visit (or a dish from a visit) in the last seven days, rated
   it 4 or 5, and the place sits in a city on your own food map
   (or the city Travel Mode is set to). A 'save' in their feed
   is a want, never a pick, so it never appears here. Every row
   says whose cave it came from. */
function lovedNearYouThisWeek () {
  const cities = new Set();
  (state.restaurants || []).forEach(r => {
  const city = typeof cityOfPlace === 'function' ? cityOfPlace(r) : '';
  if (city) cities.add(city.toLowerCase());
  });
  try {
  const t = typeof getTravelMode === 'function' ? getTravelMode() : null;
  const tc = String(t?.city || '').split(',')[0].trim().toLowerCase();
  if (tc) cities.add(tc);
  } catch { /* travel mode is optional */ }
  if (!cities.size) return [];
  const start = new Date();
  start.setDate(start.getDate() - 6);
  const startKey = `${start.getFullYear()}-${String(start.getMonth() + 1).padStart(2, '0')}-${String(start.getDate()).padStart(2, '0')}`;
  const byName = new Map();
  getFriends().forEach(f => {
  const who = f.name || f.data?.u || 'A friend';
  (f.recent || []).forEach(x => {
    if (x.k !== 'visit' && x.k !== 'dish') return;
    if ((Number(x.r) || 0) < 4) return;
    if (!x.at || x.at < startKey) return;
    const city = typeof cityOfPlace === 'function' ? cityOfPlace({ address: x.a || '' }) : '';
    if (!city || !cities.has(city.toLowerCase())) return;
    const key = String(x.n || '').trim().toLowerCase();
    if (!key) return;
    const item = { name: x.n, cuisine: x.c || '', rating: Number(x.r) || 0, dish: x.d || '', at: x.at, who, city };
    const prev = byName.get(key);
    if (!prev || item.at > prev.at || (item.at === prev.at && item.rating > prev.rating)) byName.set(key, item);
  });
  });
  return [...byName.values()]
  .sort((a, b) => b.at.localeCompare(a.at) || b.rating - a.rating || a.name.localeCompare(b.name))
  .slice(0, 4);
}
window.lovedNearYouThisWeek = lovedNearYouThisWeek;

function renderLovedNearYou () {
  const card = document.getElementById('loved-near-home');
  const body = document.getElementById('loved-near-body');
  if (!card || !body) return;
  if (window._ftbAccountSwitching) { card.classList.add('hidden'); body.innerHTML = ''; return; }
  const items = lovedNearYouThisWeek();
  if (!items.length) { card.classList.add('hidden'); body.innerHTML = ''; return; }
  body.innerHTML = items.map(x => `<div class="loved-near-row">
      <span class="loved-near-name">${escHtml(x.name)}</span>
      <span class="loved-near-meta">${'★'.repeat(x.rating)} - from ${escHtml(x.who)}'s cave - ${escHtml(x.city)}${x.dish ? ` - get the ${escHtml(x.dish)}` : ''}</span>
    </div>`).join('');
  card.classList.remove('hidden');
}
window.renderLovedNearYou = renderLovedNearYou;

function renderFriendsFeedHome () {
  const section = document.getElementById('friends-feed-home');
  const list = document.getElementById('ff-list');
  if (!section || !list) return;
  if (window._ftbAccountSwitching) {
    list.replaceChildren();
    section.classList.add('hidden');
    return;
  }
  // Only when friends have something to show; inviting is the small header button.
  const items = friendsFeedItems();
  // The friend with the most spots you don't have yet: one tap to see and add them.
  const best = getFriends().map(f => ({ f, n: friendNewSpots(f).length })).sort((a, b) => b.n - a.n)[0];
  // The moss Friends button in the header gets a dot when there's something new.
  const dot = document.getElementById('header-friends-dot');
  if (dot) {
    const fresh = best?.n || 0;
    dot.classList.toggle('hidden', !fresh);
    document.getElementById('header-friends-btn')?.setAttribute('aria-label', fresh ? `Friends: ${best.f.name} has ${fresh} new spot${fresh === 1 ? '' : 's'}` : 'Friends');
  }
  const nudge = best && best.n ? `<div class="ff-new">
      <span>${escHtml(best.f.name)} has <strong>${best.n} spot${best.n === 1 ? '' : 's'}</strong> you don't have yet.</span>
      <button type="button" class="btn-sm btn-orange ff-new-see">See ${best.n === 1 ? 'it' : 'them'}</button>
    </div>` : '';
  const hit = ffLastHit();
  const fight = hit ? `<div class="fft-home">
      <span class="fft-home-emoji" aria-hidden="true">${hit.emoji}</span>
      <span class="fft-home-text"><strong>${escHtml(String(hit.name || 'A friend').split(/\s+/)[0])}</strong> hit you with ${escHtml(FF_WHAT[hit.food] || 'food')}!<small>Food fight: You ${hit.me} · ${escHtml(String(hit.name || 'Friend').split(/\s+/)[0])} ${hit.them}</small></span>
      <button type="button" class="btn-sm btn-orange fft-home-back">Throw back</button>
    </div>` : '';
  section.classList.toggle('hidden', !items.length && !nudge && !fight);
  if (!items.length && !nudge && !fight) { list.innerHTML = ''; return; }
  const mine = new Map((state.restaurants || []).map(r => [normalizeName(r.name), r]));
  list.innerHTML = fight + nudge + items.map((x, i) => {
    const who = `<strong>${escHtml(x.who.name)}</strong>`;
    const at = `<strong>${escHtml(x.n)}</strong>`;
    const stars = x.r ? ` <span class="ff-stars">${'★'.repeat(x.r)}</span>` : '';
    const line = x.k === 'dish' && x.d ? `${who} would get the <strong>${escHtml(x.d)}</strong> again at ${at}`
      : x.k === 'save' ? `${who} wants to try ${at}`
      : `${who} ate at ${at}${stars}`;
    const have = mine.get(normalizeName(x.n));
    return `<div class="ff-item">
      <span class="ff-avatar" aria-hidden="true">${avatarSvg(x.who.av)}</span>
      <span class="ff-text">${line}<span class="ff-meta">${escHtml([cuisineEmoji(x.c) + ' ' + (x.c || ''), feedAgo(x.at)].map(s => s.trim()).filter(Boolean).join(' · '))}</span></span>
      ${have ? `<button type="button" class="btn-ghost btn-sm ff-view" data-id="${escHtml(have.id)}">View</button>`
        : friendSaveChoice('ff-save', i)}
    </div>`;
  }).join('');
  list.querySelectorAll('.ff-view').forEach(b => b.addEventListener('click', () => openDetailModal(b.dataset.id)));
  list.querySelectorAll('.ff-save').forEach(b => b.addEventListener('click', () => saveFromFriend(items[Number(b.dataset.i)])));
  list.querySelectorAll('.ff-save-been').forEach(b => b.addEventListener('click', () => saveFromFriend(items[Number(b.dataset.i)], { status: 'visited' })));
  list.querySelector('.ff-new-see')?.addEventListener('click', () => openFriendSpots(best.f.data));
  list.querySelector('.fft-home-back')?.addEventListener('click', () => openFriendThrow({ pair: hit.pair, name: hit.name }));
}

// A friend's spot: you pick whether you've been there or want to try it.
function friendSaveChoice (cls, i) {
  return `<span class="friend-save-pair"><button type="button" class="btn-sm btn-secondary friend-been ${cls}-been" data-i="${i}">✓ Been there</button>`
    + `<button type="button" class="btn-sm btn-orange ${cls}" data-i="${i}">＋ Want to try</button></span>`;
}

// The note stamped on a spot you save from a friend must say what the friend
// actually did. "Recommended" is only for a place they have BEEN to and
// liked: a visit rated 4 or more, or a dish they would get again. A place
// they only saved or crave is a want, never a recommendation, and no
// evidence at all earns only a neutral "shared it" (Connie, 2026-12-06:
// "Jeremy hasn't been there so he can't recommend it").
function friendNoteFor (x, whoName) {
  if (x.k === 'save' || x.k === 'want') return `${whoName} wants to try it.`;
  // A 'dish' item only ever exists for a dish they would get again, and
  // a kind-less item carrying a rating is a visit in the oldest shape.
  const visited = x.k === 'visit' || x.k === 'dish' || x.k === 'pick' || (!x.k && Number(x.r) > 0);
  if (!visited) return `${whoName} shared it.`;
  const liked = (x.r || 0) >= 4 || (x.g && x.g.length > 0) || x.k === 'dish';
  return liked ? `${whoName} recommended it.` : `${whoName} ate there.`;
}

// What a friend's current data actually proves about one place, or null
// when the place is not in their data at all.
function friendEvidenceFor (entry, spotName) {
  const key = spotKey(spotName);
  if (!key || !entry) return null;
  let wants = false;
  for (const x of friendSpotItems(entry.data, entry.recent)) {
    if (spotKey(x.n) !== key) continue;
    if (x.k === 'dish') return { visited: true, liked: true };
    if (x.k === 'visit' || x.k === 'pick') return { visited: true, liked: (x.r || 0) >= 4 || (x.g && x.g.length > 0) };
    if (x.k === 'save' || x.k === 'want') wants = true;
  }
  if ((entry.data?.w || []).some(w => spotKey(w.at) === key)) wants = true;
  return wants ? { visited: false, liked: false } : null;
}

// Notes stamped by older builds never got rechecked, so a false
// "recommended it" could sit on a card for months (Connie's Manuel's
// card, 2026-12-06). Re-derive every auto-stamped friend note from the
// friend's current data whenever friends load: an unverifiable
// recommendation claim is downgraded, never left standing.
const FRIEND_NOTE_RE = /^(.+?) (recommended it|ate there|wants to try it|shared it)\.$/;
function repairFriendNotes () {
  if (!Array.isArray(state.restaurants)) return;
  const friends = getFriends();
  let changed = false;
  state.restaurants.forEach(r => {
    if (!r || !(r.tags || []).includes('From a friend')) return;
    const m = FRIEND_NOTE_RE.exec(String(r.notes || ''));
    if (!m) return;
    const who = m[1];
    const entry = friends.find(f => f.name === who);
    const ev = entry ? friendEvidenceFor(entry, r.name) : null;
    const next = !ev
      ? (m[2] === 'recommended it' ? `${who} shared it.` : r.notes)
      : !ev.visited ? `${who} wants to try it.`
        : ev.liked ? `${who} recommended it.` : `${who} ate there.`;
    if (next !== r.notes) { r.notes = next; r.updatedAt = Date.now(); changed = true; }
  });
  if (changed) saveData();
}

// `quiet`: no redraw or toast (adding several at once). Returns the new spot.
function saveFromFriend (x, { quiet = false, bulk = false, status = 'want-to-try' } = {}) {
  if (!x?.n) return null;
  if (onMyList(x.n)) return null;
  const atLimit = typeof isPremium === 'function' && !isPremium() && state.restaurants.length >= FREE_RESTAURANT_LIMIT;
  if (atLimit && bulk) { showGrizzlyUpsell('limit'); return null; }
  const today = iso();
  const r = {
    id: uid(), name: x.n.slice(0, 80), cuisine: x.c || '', priceRange: 0, address: x.a || '', lat: null, lng: null,
    website: '', photo: '', googleRating: 0, googleReviews: 0, myRating: 0,
    notes: friendNoteFor(x, x.who.name), tags: ['From a friend'], collectionId: null, priority: '',
    status: status === 'visited' ? 'visited' : 'want-to-try', dateAdded: today, dateVisited: null, updatedAt: Date.now(), visits: [],
  };
  if (atLimit) { holdSpotForGrizzly(r, x.d ? { name: x.d, verdict: 'want' } : null); return null; }
  state.restaurants.unshift(r);
  if (x.d) upsertDish(r, { name: x.d, verdict: 'want' });
  else saveData();
  if (r.address && typeof geocodeAddress === 'function') geocodeAddress(r.id, r.address);
  trackProductEvent('friend_spot_saved');
  if (quiet) return r;
  renderAll();
  showToast(`${r.name} saved`, r.status === 'visited' ? 'On your Been There list. Tap it to add your rating.'
    : x.d ? `On your list, with the ${x.d} to try.` : 'On your Want to Try list.', 'success');
  return r;
}

/* ── Friends: follow someone's profile link, see their orders ──
   Profile links come from anyone, so everything is re-shaped and clipped
   here and escaped wherever it's shown. */
const FRIENDS_KEY = 'ftb_friends_v1';

function sanitizeFriendData (raw) {
  const str = (v, n) => String(v ?? '').slice(0, n);
  const list = (v, n, len) => (Array.isArray(v) ? v : []).slice(0, n).map(x => str(x, len)).filter(Boolean);
  const picks = (Array.isArray(raw?.picks) ? raw.picks : []).slice(0, 20).map(p => ({
    n: str(p?.n, 80), c: niceCuisine(str(p?.c, 60)), a: str(p?.a, 60),
    r: Math.max(0, Math.min(5, Math.round(Number(p?.r) || 0))),
    p: /^https?:/i.test(safeUrl(p?.p || '')) ? safeUrl(p.p).slice(0, 300) : '',
    g: list(p?.g, 3, 40), s: list(p?.s, 2, 40),
  })).filter(p => p.n);
  const w = (Array.isArray(raw?.w) ? raw.w : []).slice(0, 10).map(x => ({ d: str(x?.d, 40), at: str(x?.at, 60) })).filter(x => x.d);
  const wants = (Array.isArray(raw?.wants) ? raw.wants : []).slice(0, 40).map(x => ({
    n: str(x?.n, 80), c: niceCuisine(str(x?.c, 60)), a: str(x?.a, 60),
    p: /^https?:/i.test(safeUrl(x?.p || '')) ? safeUrl(x.p).slice(0, 300) : '',
  })).filter(x => x.n);
  return { id: str(raw?.id, 40), u: str(raw?.u, 30), picks, w, wants, ts: Number(raw?.ts) || 0 };
}

function decodeProfileLink (input = '') {
  let encoded = String(input).trim();
  const m = encoded.match(/#profile=(.+)$/);
  if (m) encoded = m[1];
  encoded = decodeURIComponent(encoded).replace(/ /g, '+').replace(/-/g, '+').replace(/_/g, '/');
  const data = sanitizeFriendData(JSON.parse(decodeURIComponent(escape(atob(encoded)))));
  // An invite from someone who hasn't rated anything yet still names them,
  // so they can be followed and their picks arrive later.
  if (!profileHasContent(data) && !(data.id && data.u)) throw new Error('empty');
  return data;
}

function getFriends () {
  try { const list = JSON.parse(localStorage.getItem(FRIENDS_KEY)); return Array.isArray(list) ? list : []; } catch { return []; }
}
// Who you follow is backed up to your account (firebase.js), so it's there on
// every device you sign in on. `touch: false` is for refreshing friends' data,
// which isn't a change to who you follow.
const FRIENDS_AT_KEY = 'ftb_friends_at_v1';
function saveFriends (list, { touch = true } = {}) {
  try {
    localStorage.setItem(FRIENDS_KEY, JSON.stringify(list.slice(0, 50)));
    if (touch) localStorage.setItem(FRIENDS_AT_KEY, String(Date.now()));
  } catch { /* storage full */ }
  if (touch && typeof fbSaveFriendsCloud === 'function') fbSaveFriendsCloud();
}
function friendsUpdatedAt () {
  try { return Number(localStorage.getItem(FRIENDS_AT_KEY)) || 0; } catch { return 0; }
}
function friendKey (data) { return data.id ? `id:${data.id}` : `name:${String(data.u || '').toLowerCase()}`; }
function isFollowing (data) { return getFriends().some(f => f.key === friendKey(data)); }

// Free accounts can follow one friend (usually whoever invited them), so an
// invite works without paying; following more people is Grizzly.
// FREE_FRIENDS itself is declared in app.js (loads first).

// Following again with a newer link updates that friend's profile.
function followFriend (data, { quiet = false } = {}) {
  if (data.id && data.id === state.settings.profileShareId) {
    showToast("That's your link", 'Send it to a friend so they can follow you.', 'info');
    return null;
  }
  const list = getFriends();
  const entry = { key: friendKey(data), name: data.u || 'Friend', data, savedAt: Date.now() };
  const i = list.findIndex(f => f.key === entry.key);
  if (i < 0 && list.length >= FREE_FRIENDS && grizzlyLocked('friends')) return null;
  if (i >= 0) list[i] = entry; else list.unshift(entry);
  saveFriends(list);
  if (i < 0) noteFollow(data.id);
  trackProductEvent('friend_followed', { updated: i >= 0 });
  if (!quiet) showToast(i >= 0 ? `Updated ${entry.name}` : `Following ${entry.name}`,
    window._ftbUid ? 'Their go-to orders now show on matching restaurants, and they can follow you back.' : 'Their go-to orders now show on matching restaurants.', 'success');
  renderAll();
  // Android app: offer a ping when they eat somewhere new (asks once).
  if (i < 0) window.FriendPings?.offer();
  return entry;
}

function unfollowFriend (key) {
  const gone = getFriends().find(f => f.key === key);
  saveFriends(getFriends().filter(f => f.key !== key));
  if (gone?.data?.id) noteFollow(gone.data.id, 'unfollowed');
  renderAll();
}

/* ── Followers: who follows you ──
   Following is one-way, so when a friend joins from your invite and follows
   you, the server notes it (api/handle.js) and Friends shows them under
   "Following you" with a Follow back button. Your profile goes live when you
   follow someone, so they can see you back. */
const FOLLOW_NOTED_KEY = 'ftb_follow_noted_v1';
function followNoted () {
  try { return new Set(JSON.parse(localStorage.getItem(FOLLOW_NOTED_KEY)) || []); } catch { return new Set(); }
}
async function noteFollow (id, action = 'followed') {
  if (!id || !window._ftbUid || !/^[a-z0-9]{8,40}$/.test(String(id))) return false;
  try {
    const generation = _dataGeneration;
    startSharingLive();
    if (typeof fbPublishFriendProfile === 'function') await fbPublishFriendProfile();
    if (generation !== _dataGeneration || !window._ftbUid) return false;
    const { ok } = await handleApi('POST', { body: { action, id, me: getProfileShareId() } });
    if (generation !== _dataGeneration || !window._ftbUid) return false;
    if (ok) {
      const noted = followNoted();
      if (action === 'followed') noted.add(id); else noted.delete(id);
      localStorage.setItem(FOLLOW_NOTED_KEY, JSON.stringify([...noted].slice(-100)));
    }
    return ok;
  } catch { return false; }
}
// Friends followed before followers existed (or on another device) are noted
// once, so the people you follow see you under "Following you".
let _notingFollows = false;
async function noteExistingFollows () {
  if (_notingFollows || !window._ftbUid) return;
  _notingFollows = true;
  try {
    const noted = followNoted();
    for (const f of getFriends()) {
      if (f.data?.id && !noted.has(f.data.id)) await noteFollow(f.data.id);
    }
  } finally { _notingFollows = false; }
}

// Put back anyone you follow who is missing from this account's list (the
// server's followers lists are the record that can't be lost in a sync).
let _restoringFollows = false;
async function loadFollowing () {
  if (!window._ftbUid || _restoringFollows) return;
  _restoringFollows = true;
  const generation = _dataGeneration;
  try {
    const { ok, status, data } = await handleApi('GET', { query: '?following=1' });
    if (generation !== _dataGeneration || !window._ftbUid) return;
    if (!ok || !Array.isArray(data.following)) { noteFriendsError('who you follow', status, data); return; }
    clearFriendsError('who you follow');
    const have = new Set(getFriends().map(f => f.data?.id).filter(Boolean));
    const missing = data.following
      .map(f => ({ id: String(f?.id || '').slice(0, 40), u: String(f?.u || 'Friend').slice(0, 30) }))
      .filter(f => /^[a-z0-9]{8,40}$/.test(f.id) && !have.has(f.id) && f.id !== getProfileShareId());
    if (!missing.length) return;
    const now = Date.now();
    saveFriends([...getFriends(), ...missing.map(f => ({
      key: `id:${f.id}`, name: f.u, data: { id: f.id, u: f.u, picks: [], w: [], ts: 0 }, savedAt: now,
    }))]);
    const noted = followNoted();
    missing.forEach(f => noted.add(f.id));
    try { localStorage.setItem(FOLLOW_NOTED_KEY, JSON.stringify([...noted].slice(-100))); } catch { /* storage full */ }
    await refreshFriendsLive(true);
    renderAll();
    if (!document.getElementById('friends-overlay')?.classList.contains('hidden')) renderFriendsList();
  } catch { if (generation === _dataGeneration) noteFriendsError('who you follow', 0, {}); }
  finally { if (generation === _dataGeneration) _restoringFollows = false; }
}
window.loadFollowing = loadFollowing;

let _followers = null;
async function loadFollowers () {
  if (!window._ftbUid) { _followers = []; return; }
  const generation = _dataGeneration;
  try {
    const { ok, status, data } = await handleApi('GET', { query: '?followers=1' });
    if (generation !== _dataGeneration || !window._ftbUid) return;
    if (!ok) noteFriendsError('who follows you', status, data);
    else clearFriendsError('who follows you');
    _followers = ok && Array.isArray(data.followers) ? data.followers.slice(0, 200).map(f => ({
      id: String(f?.id || '').slice(0, 40), u: String(f?.u || 'Friend').slice(0, 30),
    })).filter(f => /^[a-z0-9]{8,40}$/.test(f.id)) : [];
  } catch {
    if (generation !== _dataGeneration) return;
    _followers = []; noteFriendsError('who follows you', 0, {});
  }
  followBackNew();
  if (!document.getElementById('friends-overlay')?.classList.contains('hidden')) renderFriendsList();
}

// Accepting your invite (following you) makes you friends both ways: on
// Grizzly each new follower is followed back once. Unfollowing them sticks.
const FOLLOWED_BACK_KEY = 'ftb_followed_back_v1';
function followBackNew () {
  let done;
  try { done = new Set(JSON.parse(localStorage.getItem(FOLLOWED_BACK_KEY)) || []); } catch { done = new Set(); }
  const following = new Set(getFriends().map(f => f.data?.id).filter(Boolean));
  let changed = false;
  for (const f of _followers || []) {
    if (done.has(f.id)) continue;
    if (!following.has(f.id)) {
      // Free accounts follow one friend, so they choose who with Follow back.
      if (!hasGrizzly()) continue;
      if (!followFriend({ id: f.id, u: f.u, picks: [], w: [], ts: 0 }, { quiet: true })) continue;
      following.add(f.id);
      showToast(`You and ${f.u} are friends`, `${f.u} accepted your invite, so you follow each other now.`, 'success');
    }
    done.add(f.id);
    changed = true;
  }
  if (changed) {
    try { localStorage.setItem(FOLLOWED_BACK_KEY, JSON.stringify([...done].slice(-200))); } catch { /* storage full */ }
    refreshFriendsLive(true);
  }
}

/* What the Friends screen knows, said at the top: which account, how much
   loaded, and any part that failed (with Try again), so nothing fails quietly. */
const _friendsErrors = {};
// How long the friends screen has been waiting for sign-in to be
// ready (ftb-v244): while it loads, the screen says so; if it never
// becomes ready, it names the problem instead of sitting silent.
let _friendsStatusWaitStart = 0;
let _friendsStatusTimer = null;
function resetFriendsSession () {
  _followers = null;
  _friendsLiveAt = 0;
  _restoringFollows = false;
  _notingFollows = false;
  Object.keys(_friendsErrors).forEach(k => delete _friendsErrors[k]);
  document.getElementById('friends-list')?.replaceChildren();
  document.getElementById('ff-list')?.replaceChildren();
  document.getElementById('friends-feed-home')?.classList.add('hidden');
  document.getElementById('header-friends-dot')?.classList.add('hidden');
  document.getElementById('header-friends-btn')?.setAttribute('aria-label', 'Friends');
  _friendPages = {};
  _friendPagesFor = '';
  _myHandle = null;
  _myHandleFor = '';
  _myPage = { public: false, views: 0, joins: 0 };
  ['friends-handle', 'settings-handle'].forEach(id => document.getElementById(id)?.replaceChildren());
}
function noteFriendsError (what, status, data) {
  _friendsErrors[what] = status === 401 ? 'your sign-in expired, so sign out and back in'
    : status >= 200 && status < 300 ? 'the server sent back an empty answer'
    : status === 429 ? 'too many tries, wait a minute'
    : status ? `${data?.error || 'server error'} (${status})` : 'no connection';
  renderFriendsStatus();
}
function clearFriendsError (what) { delete _friendsErrors[what]; renderFriendsStatus(); }
function renderFriendsStatus () {
  const el = document.getElementById('friends-status');
  if (!el) return;
  if (!window._ftbUid) {
    if (!window._ftbAuthReady) {
      // Sign-in is still loading, or stalled: never a silent screen.
      if (!_friendsStatusWaitStart) _friendsStatusWaitStart = Date.now();
      if (Date.now() - _friendsStatusWaitStart < 6000) {
        el.innerHTML = `<div class="friends-who"><span class="disc-spinner friends-spinner" aria-hidden="true"></span> Loading your friends...</div>`;
        clearTimeout(_friendsStatusTimer);
        _friendsStatusTimer = setTimeout(() => {
          if (!document.getElementById('friends-overlay')?.classList.contains('hidden')) renderFriendsStatus();
        }, 700);
        return;
      }
      el.innerHTML = `<div class="friends-load-error">Friends need sign-in or a connection, and neither is ready yet. <button type="button" class="btn-sm btn-orange friends-status-retry">Try again</button></div>`;
      el.querySelector('.friends-status-retry').onclick = () => { _friendsStatusWaitStart = 0; openFoodieFriends(); };
      return;
    }
    _friendsStatusWaitStart = 0;
    el.innerHTML = `<div class="friends-load-error">You're not signed in here, so your friends and invites can't load. <button type="button" class="btn-sm btn-orange friends-status-signin">Sign in</button></div>`;
    el.querySelector('.friends-status-signin').onclick = () => { closeFoodieFriends(); openAuthModal(); };
    return;
  }
  const errs = Object.entries(_friendsErrors);
  const following = getFriends().length;
  const invites = _serverInvites.length;
  el.innerHTML = `<div class="friends-who">Signed in as <strong>${escHtml(window._ftbUserEmail || 'you')}</strong>`
    + (_followers === null ? ' · loading…' : ` · following ${following} · ${(_followers || []).length} follow you · ${invites} invite${invites === 1 ? '' : 's'} sent`) + '</div>'
    + (errs.length ? `<div class="friends-load-error">Couldn't load ${escHtml(errs.map(([w, m]) => `${w}: ${m}`).join('; '))}. <button type="button" class="btn-sm btn-orange friends-status-retry">Try again</button></div>` : '');
  el.querySelector('.friends-status-retry')?.addEventListener('click', () => { Object.keys(_friendsErrors).forEach(k => delete _friendsErrors[k]); openFoodieFriends(); });
}

// What your friends say about one spot: their rating, orders, and cravings.
function friendTipsFor (r) {
  const key = normalizeName(r?.name || '');
  if (!key) return [];
  return getFriends().map(f => {
    const pick = (f.data?.picks || []).find(p => normalizeName(p.n) === key);
    const wants = (f.data?.w || []).filter(x => normalizeName(x.at) === key).map(x => x.d);
    if (!pick && !wants.length) return null;
    return { name: f.name, rating: pick?.r || 0, get: pick?.g || [], skip: pick?.s || [], wants };
  }).filter(Boolean);
}

function friendTipsHtml (r) {
  const tips = friendTipsFor(r);
  if (!tips.length) return '';
  const lines = tips.map(t => {
    const bits = [];
    if (t.get.length) bits.push(`get the ${t.get.map(escHtml).join(', ')}`);
    if (t.skip.length) bits.push(`skip the ${t.skip.map(escHtml).join(', ')}`);
    if (t.wants.length) bits.push(`wants to try the ${t.wants.map(escHtml).join(', ')}`);
    // "Loves it here" is a recommendation claim: it takes a 4+ star
    // visit, never just any rating (Connie, 2026-12-06).
    if (!bits.length && t.rating >= 4) bits.push('loves it here');
    if (!bits.length) return '';
    return `<div class="yo-friend"><strong>${escHtml(t.name)}</strong>${t.rating ? ` <span class="yo-dish-stars">${'★'.repeat(t.rating)}</span>` : ''}: ${bits.join(' · ')}</div>`;
  }).join('');
  return lines ? `<div class="yo-friends"><div class="yo-group-label">Friends say</div>${lines}</div>` : '';
}

/* ── Links on a spot: the TikTok you found it on, reviews, the menu ── */
const LINK_KINDS = [
  [/tiktok\.com/i, 'TikTok', '🎵'], [/instagram\.com/i, 'Instagram', '📸'], [/youtube\.com|youtu\.be/i, 'YouTube', '▶️'],
  [/yelp\.com/i, 'Yelp', '⭐'], [/facebook\.com|fb\.watch/i, 'Facebook', '👍'], [/(?:^|\.)x\.com|twitter\.com/i, 'X', '✖️'],
  [/threads\.net/i, 'Threads', '🧵'], [/google\.[a-z.]+\/maps|maps\.app\.goo\.gl|goo\.gl\/maps/i, 'Google Maps', '📍'],
  [/tripadvisor\./i, 'Tripadvisor', '🦉'], [/opentable\.|resy\.com/i, 'Reservations', '🍽️'],
];
const LINKS_MAX = 12;

function linkKind (url) {
  let host = '';
  try { host = new URL(url).hostname.replace(/^www\./, ''); } catch { /* bad url */ }
  const hit = LINK_KINDS.find(([re]) => re.test(host) || re.test(url));
  return hit ? { label: hit[1], icon: hit[2] } : { label: host || 'Link', icon: /menu/i.test(url) ? '📋' : '🔗' };
}

function linksOf (r) { return Array.isArray(r?.links) ? r.links.filter(l => l && safeUrl(l.url)) : []; }

// Adds a link once (same URL twice is ignored). Returns false if it isn't a web link.
function addLinkTo (r, raw) {
  const url = String(raw || '').trim().match(/https?:\/\/\S+/i)?.[0] || '';
  if (!r || !/^https?:\/\//i.test(safeUrl(url))) return false;
  if (!Array.isArray(r.links)) r.links = [];
  if (!r.links.some(l => l.url === url)) r.links.unshift({ url: url.slice(0, 500), added: iso() });
  r.links = r.links.slice(0, LINKS_MAX);
  r.updatedAt = Date.now();
  return true;
}

function linkChipsHtml (r, max = 4) {
  const links = linksOf(r);
  if (!links.length) return '';
  return `<div class="link-chips">${links.slice(0, max).map(l => {
    const k = linkKind(l.url);
    return `<a class="link-chip" href="${escHtml(safeUrl(l.url))}" target="_blank" rel="noopener" data-action="open-link">${k.icon} ${escHtml(k.label)}</a>`;
  }).join('')}${links.length > max ? `<span class="link-chip more">+${links.length - max}</span>` : ''}</div>`;
}

function renderDetailLinks (r) {
  const list = document.getElementById('detail-links-list');
  if (!list) return;
  const links = linksOf(r);
  list.innerHTML = links.length
    ? links.map(l => {
        const k = linkKind(l.url);
        return `<div class="detail-link-row"><a href="${escHtml(safeUrl(l.url))}" target="_blank" rel="noopener">${k.icon} <strong>${escHtml(k.label)}</strong> <span>${escHtml(l.url.replace(/^https?:\/\/(www\.)?/, '').slice(0, 48))}</span></a>
          <button type="button" class="icon-btn detail-link-remove" data-url="${escHtml(l.url)}" aria-label="Remove link">✕</button></div>`;
      }).join('')
    : '<div class="detail-links-empty">Where did you hear about it? Save the TikTok, Instagram post, review or menu here.</div>';
}

// Your photos and videos from visits and dishes, newest first, for cards.
function spotMediaOf (r) {
  const items = [];
  (r.visits || []).forEach(v => mediaOf(v).forEach(m => items.push({ ...m, date: v.date || '' })));
  dishesOf(r).forEach(d => mediaOf(d).forEach(m => items.push({ ...m, date: d.date || '' })));
  const seen = new Set();
  return items.filter(m => safeUrl(m.photo) && !seen.has(m.photo) && seen.add(m.photo))
    .sort((a, b) => String(b.date).localeCompare(String(a.date)));
}

// What a card shows beyond the name: your photos, a bit of your notes, your links.
function cardExtrasHtml (r) {
  const media = spotMediaOf(r);
  const strip = media.length
    ? `<div class="card-media-strip">${media.slice(0, 4).map((m, i) => `<span class="cms-item"><img src="${escHtml(safeUrl(m.photo))}" alt="" loading="lazy" />${m.video ? '<span class="video-badge small" aria-hidden="true">▶</span>' : ''}${i === 3 && media.length > 4 ? `<span class="cms-more">+${media.length - 4}</span>` : ''}</span>`).join('')}</div>`
    : '';
  const note = String(r.notes || '').trim();
  return strip
    + (note ? `<div class="card-note">“${escHtml(note.length > 110 ? `${note.slice(0, 107)}…` : note)}”</div>` : '')
    + linkChipsHtml(r);
}

/* ── Who's been here: friends at the top of a spot, and "Go with a friend" ── */
function renderDetailFriends (r) {
  const el = document.getElementById('detail-friends');
  if (!el) return;
  const tips = friendTipsFor(r);
  el.classList.toggle('hidden', !tips.length);
  if (!tips.length) { el.innerHTML = ''; return; }
  const been = tips.filter(t => t.rating || t.get.length || t.skip.length);
  const wants = tips.filter(t => !been.includes(t) && t.wants.length);
  const names = list => list.map(t => escHtml(t.name));
  const join = list => list.length <= 2 ? list.join(' and ') : `${list.slice(0, 2).join(', ')} and ${list.length - 2} more`;
  const lines = [];
  if (been.length) lines.push(`<strong>${join(names(been))}</strong> ${been.length === 1 ? 'has' : 'have'} been here${been.length === 1 && been[0].rating ? ` <span class="yo-dish-stars">${'★'.repeat(been[0].rating)}</span>` : ''}`);
  if (wants.length) lines.push(`<strong>${join(names(wants))}</strong> ${wants.length === 1 ? 'wants' : 'want'} to try it too`);
  el.innerHTML = `<div class="df-avatars" aria-hidden="true">${tips.slice(0, 3).map(t => `<span>${escHtml((t.name || '?').charAt(0).toUpperCase())}</span>`).join('')}</div>
    <div class="df-text">${lines.join('<br>')}</div>
    <button type="button" class="btn-sm btn-primary df-go">Go together</button>`;
  el.querySelector('.df-go').addEventListener('click', () => askFriendToGo(r, tips[0]?.name));
}

// A ready-to-send "want to go?" with the spot, a friend's tip, and a map link.
async function askFriendToGo (r, friendName = '') {
  const tip = orderPicksFor(r).get[0];
  const map = buildGoogleDirectionsUrl({ name: r.name, address: r.address || '', lat: r.lat, lon: r.lng }) || '';
  const text = [
    `${friendName ? `${friendName}, want` : 'Want'} to go to ${r.name} together?${r.cuisine ? ` (${r.cuisine})` : ''}`,
    tip ? `I hear the ${tip.name} is the move.` : '',
    map,
  ].filter(Boolean).join(' ');
  trackProductEvent('go_together', { restaurantId: r.id, withFriend: !!friendName });
  try {
    if (navigator.share) { await navigator.share({ title: `Let's go to ${r.name}`, text }); return; }
  } catch (err) { if (err?.name === 'AbortError') return; }
  try { await navigator.clipboard.writeText(text); showToast('Copied!', 'Paste it to a friend.', 'success'); }
  catch { window.prompt('Send this to a friend:', text); }
}

function openFoodiePlan (restaurantId = '', friendKey = '') {
  if (window._ftbAccountSwitching) {
    showToast('Your diary is opening', 'Wait for your account to finish restoring, then plan your next bite.', 'info');
    return;
  }
  const previous = document.getElementById('foodie-plan-overlay');
  previous?.classList.add('hidden');
  previous?.remove();
  const generation = _dataGeneration;
  const spots = [...(state.restaurants || [])].filter(isAvailableSpot)
    .sort((a, b) => (a.status === 'want-to-try' ? 0 : 1) - (b.status === 'want-to-try' ? 0 : 1));
  const friends = getFriends();
  const el = document.createElement('div');
  el.id = 'foodie-plan-overlay';
  el.className = 'modal-overlay hidden';
  el.setAttribute('role', 'dialog');
  el.setAttribute('aria-modal', 'true');
  el.setAttribute('aria-labelledby', 'foodie-plan-title');
  el.innerHTML = `<div class="modal-card foodie-plan-card">
    <div class="modal-header"><h2 id="foodie-plan-title">Make it a food date</h2><button id="foodie-plan-close" type="button" class="icon-btn fp-close" aria-label="Close food date planner">✕</button></div>
    <p class="fp-intro">One spot. Your favorite people. Something delicious to look forward to.</p>
    <form class="fp-form">
      <label>Where are we eating?<select class="form-input fp-spot" required>${spots.length
        ? spots.map(r => `<option value="${escHtml(r.id)}">${escHtml(r.name)}${r.status === 'want-to-try' ? ' · Want to try' : ''}</option>`).join('')
        : '<option value="">Save a spot to start your plan</option>'}</select></label>
      <button type="button" class="btn-sm fp-add">Add a different spot</button>
      <label>Who is it for?<select class="form-input fp-friend"><option value="">My food crew</option>${friends.map(f => `<option value="${escHtml(f.key)}">${escHtml(f.name)}</option>`).join('')}</select></label>
      <div class="fp-when"><label>Date (optional)<input type="date" class="form-input fp-day" min="${iso()}" /></label><label>Time (optional)<input type="time" class="form-input fp-time" /></label></div>
      <label>Add a little flavor (optional)<textarea class="form-input fp-note" rows="2" maxlength="280" placeholder="Tacos, a catch-up, and absolutely ordering dessert."></textarea></label>
      <div class="fp-preview"><span class="fp-preview-label">Your invitation</span><p class="fp-text"></p></div>
      <p class="fp-privacy">Only this invitation is shared. No private notes, automatic invites, reservations, or calendar bookings.</p>
      <div class="fp-actions"><button type="submit" class="btn-primary fp-send" ${spots.length ? '' : 'disabled'}>Send the plan</button><button type="button" class="btn-sm fp-copy" ${spots.length ? '' : 'disabled'}>Copy invite</button><button type="button" class="btn-sm fp-story" ${spots.length ? '' : 'disabled'}>Make invite card</button></div>
      <p class="fp-status" role="status"></p>
    </form></div>`;
  document.body.appendChild(el);
  el.classList.remove('hidden');
  document.body.classList.add('overlay-open');
  const form = el.querySelector('form');
  const spotField = el.querySelector('.fp-spot');
  const friendField = el.querySelector('.fp-friend');
  const dayField = el.querySelector('.fp-day');
  const timeField = el.querySelector('.fp-time');
  const noteField = el.querySelector('.fp-note');
  if (spots.some(r => r.id === restaurantId)) spotField.value = restaurantId;
  if (friends.some(f => f.key === friendKey)) friendField.value = friendKey;
  const current = () => generation === _dataGeneration && el.isConnected && !el.classList.contains('hidden');
  const selected = () => spots.find(r => r.id === spotField.value);
  const when = () => {
    const parts = [];
    if (dayField.value) {
      const [year, month, day] = dayField.value.split('-').map(Number);
      parts.push(new Date(year, month - 1, day).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' }));
    }
    if (timeField.value) {
      const [hours, minutes] = timeField.value.split(':').map(Number);
      parts.push(new Date(2000, 0, 1, hours, minutes).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' }));
    }
    return parts.join(' at ');
  };
  const invite = () => {
    const r = selected();
    if (!r) return '';
    const friend = friends.find(f => f.key === friendField.value);
    const tip = orderPicksFor(r).get[0];
    return [
      `${friend ? `${String(friend.name).split(/\s+/)[0]}, want` : 'Want'} to go to ${r.name} together?`,
      when() ? `Let's meet ${when()}.` : 'Let\'s pick a time!',
      tip ? `I hear the ${tip.name} is the move.` : '',
      noteField.value.trim(),
      buildGoogleDirectionsUrl({ name: r.name, address: r.address || '', lat: r.lat, lon: r.lon ?? r.lng }),
    ].filter(Boolean).join('\n');
  };
  const preview = () => { el.querySelector('.fp-text').textContent = invite() || 'Save a place you love or want to try, then invite your crew.'; };
  form.addEventListener('input', preview);
  form.addEventListener('change', preview);
  preview();
  const close = () => { el.classList.add('hidden'); el.remove(); maybeHideOverlay(); };
  el.querySelector('.fp-close').addEventListener('click', close);
  el.addEventListener('click', e => { if (e.target === el) close(); });
  el.addEventListener('keydown', e => { if (e.key === 'Escape') { e.stopPropagation(); close(); } });
  el.querySelector('.fp-add').addEventListener('click', () => { close(); closeFoodieFriends(); Cub.openAdd(); });
  let busy = false;
  const run = async (action, button) => {
    if (!current() || busy || !form.reportValidity()) return;
    busy = true;
    const label = button.textContent;
    button.textContent = 'Preparing...';
    el.querySelectorAll('.fp-actions button').forEach(b => { b.disabled = true; });
    const status = el.querySelector('.fp-status');
    status.textContent = '';
    try {
      const r = selected();
      const text = invite();
      if (action === 'story') {
        await StoryCard.openStory({
          kind: 'invite', kicker: 'You + me + good food', title: r.name, sub: r.cuisine || 'Our next delicious adventure',
          photo: StoryCard.photosFor(r)[0] || '',
          sections: [{ label: 'The plan', items: [when() || 'Let\'s pick a time', noteField.value.trim()].filter(Boolean), tone: 'soft' }],
          footer: 'Good food is better together',
        }, text, `${r.name}-food-date`);
      } else if (action === 'copy') {
        await navigator.clipboard.writeText(text);
        if (current()) status.textContent = 'Invite copied. Paste it into your group chat.';
      } else {
        if (navigator.share) await navigator.share({ title: `Food date at ${r.name}`, text });
        else await shareWithMenu({ title: `Food date at ${r.name}`, text });
        if (current()) status.textContent = 'Share action completed. Your crew can reply in the app you chose.';
      }
      if (current()) trackProductEvent('food_date_shared', { via: action });
    } catch (err) {
      if (err?.name === 'AbortError') return;
      console.warn('[FTB] Food date sharing failed:', err);
      if (current()) status.textContent = action === 'copy' ? 'Copying was blocked. Select the invitation text above to copy it, or use Send the plan.' : 'Could not share this plan. Try Copy invite or Make invite card.';
    } finally {
      busy = false;
      button.textContent = label;
      if (current()) el.querySelectorAll('.fp-actions button').forEach(b => { b.disabled = false; });
    }
  };
  form.addEventListener('submit', e => { e.preventDefault(); run('share', el.querySelector('.fp-send')); });
  el.querySelector('.fp-copy').addEventListener('click', () => run('copy', el.querySelector('.fp-copy')));
  el.querySelector('.fp-story').addEventListener('click', () => run('story', el.querySelector('.fp-story')));
  spotField.focus();
  trackProductEvent('food_date_opened');
}

/* ── Share moments: right after you log a meal ── */
function offerShareMeal (opts) {
  let { r, dish = '', verdict = '', photo = '', video = '', note = '', media, rememberedVisit = false, afterSave = false } = opts || {};
  if (!r || !window.StoryCard) return;
  if (afterSave) {
    // A save or log she just finished ALWAYS earns this offer (Connie,
    // 2026-12-12: "I logged a place but it didn't offer for me to
    // share!!!", and again 2026-12-26 after logging Wildflower). The
    // once-a-day and calm-slot gates below kept swallowing it: any
    // earlier log that day, or any other surface that had claimed the
    // calm slot in the last 4 hours, and the offer silently never
    // appeared. A save-triggered offer skips both gates. It is still
    // one tap to dismiss (Done) and never blocks the save flow. The
    // one wait it keeps is the open-settle window, retried like
    // before, so it does not land in the first seconds of an open.
    if (typeof window.ftbSettled === 'function' && !window.ftbSettled()) {
      const wait = Math.max(150, 4150 - (Date.now() - (window._ftbOpenAt || Date.now())));
      setTimeout(() => offerShareMeal(opts), wait);
      return;
    }
  } else {
    // Not after every meal: at most once a day, and only when nothing else
    // unbidden has used this session's slot (Connie, 2026-12-07: the card
    // after every single log was part of the popup pile-up).
    try { if (localStorage.getItem('ftb_share_offer_day_v1') === new Date().toDateString()) return; } catch { /* private mode */ }
    if (typeof window !== 'undefined' && window.claimCalmSlot && !window.claimCalmSlot()) {
      // The calm slot also refuses while the open is still settling, and
      // that refusal stamps nothing - so a meal logged in the first
      // seconds asks again once the open has settled instead of the
      // offer being dropped for the day.
      if (typeof window.ftbSettled === 'function' && !window.ftbSettled()) {
        const wait = Math.max(150, 4150 - (Date.now() - (window._ftbOpenAt || Date.now())));
        setTimeout(() => offerShareMeal(opts), wait);
      }
      return;
    }
  }
  try { localStorage.setItem('ftb_share_offer_day_v1', new Date().toDateString()); } catch { /* storage full */ }
  const momentMedia = media ?? mediaOf(r.visits?.at(-1) || r);
  const momentPhotos = StoryCard.photosFor({ media: momentMedia }, photo);
  video = video || momentMedia.find(m => m.video)?.video || '';
  const generation = _dataGeneration;
  document.querySelector('.share-nudge')?.remove();
  const el = document.createElement('div');
  el.className = 'share-nudge';
  el.setAttribute('role', 'status');
  el.innerHTML = `${safeUrl(photo) ? `<img src="${escHtml(safeUrl(photo))}" alt="" />` : '<span class="sn-emoji" aria-hidden="true">📸</span>'}
    <span class="sn-text"><strong>${r.status === 'visited' ? 'Share this meal?' : 'Share this spot?'}</strong><span>${momentPhotos.length ? 'Your photos, your place. Preview your card before sharing.' : 'No personal photo yet. Your card uses text, never stock photos.'} Choose TikTok, Instagram, Facebook or a friend in your share sheet, when available.</span></span>
    <div class="sn-actions">
      <button type="button" class="btn-sm btn-primary sn-go">Share my place card</button>
      <button type="button" class="btn-sm sn-media" ${photo || video ? 'disabled' : ''}>${video ? 'Preparing video...' : photo ? 'Preparing photo...' : 'Share spot'}</button>
      <button type="button" class="btn-sm sn-plan">Go together</button>
      <button type="button" class="btn-sm sn-x">Done</button>
    </div><details class="sn-caption"><summary>Edit caption</summary>
      <label>What your friends will see<textarea class="form-input sn-caption-text" maxlength="600" rows="3"></textarea></label>
      ${note ? '<label class="sn-note-label"><input type="checkbox" class="sn-include-note" /> Include my meal note in the Story card</label>' : ''}
      <small>Nothing posts automatically. You choose who sees it.</small>
    </details><details class="sn-social-help"><summary>Posting to TikTok, Instagram or Facebook?</summary>
      <p>Tap Share and choose an installed app. Each app decides which files and captions it accepts. If it is missing, save your media, open that app and upload it as a new post, Reel or Story. Copy your caption to paste there.</p>
      <button type="button" class="btn-sm sn-copy">Copy caption</button>
      ${photo || video ? '<button type="button" class="btn-sm sn-download" disabled>Save media</button>' : ''}
      <small>Nothing posts automatically. You review and publish in your social app.</small>
    </details><span class="sn-error" role="status"></span>`;
  document.body.appendChild(el);
  requestAnimationFrame(() => el.classList.add('in'));
  const hide = () => { el.classList.remove('in'); setTimeout(() => el.remove(), 300); };
  const mapsLink = typeof spotMapsLink === 'function' ? spotMapsLink(r) : '';
  const text = `${dish ? `${dish} at ${r.name}` : `${r.status === 'visited' ? rememberedVisit ? 'Been to' : 'Just ate at' : 'Want to try'} ${r.name}`}${verdict === 'again' ? ' — 10/10 would order again' : ''}. ${mapsLink ? `Find it on the map: ${mapsLink}. ` : ''}Saved with Feed The Bear https://www.feed-the-bear.com`;
  const caption = el.querySelector('.sn-caption-text');
  caption.value = text;
  const error = message => { el.querySelector('.sn-error').textContent = message; };
  let file = null;
  const mediaButton = el.querySelector('.sn-media');
  const downloadButton = el.querySelector('.sn-download');
  const canShareFile = () => !!navigator.share && !!navigator.canShare?.({ files: [file] });
  const download = () => {
    if (generation !== _dataGeneration || !file) return;
    const url = URL.createObjectURL(file);
    const link = document.createElement('a');
    link.href = url; link.download = file.name;
    document.body.appendChild(link); link.click(); link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
    el.querySelector('.sn-social-help').open = true;
    error('Download requested. Open TikTok, Instagram or Facebook to upload it, then paste your caption.');
  };
  downloadButton?.addEventListener('click', download);
  el.querySelector('.sn-copy').addEventListener('click', async () => {
    if (generation !== _dataGeneration) return;
    try {
      await navigator.clipboard.writeText(caption.value.trim());
      if (generation !== _dataGeneration || !el.isConnected) return;
      error('Caption copied. Paste it into your social post.');
    } catch (err) {
      if (generation !== _dataGeneration || !el.isConnected) return;
      console.warn('[FTB] Caption copy failed:', err);
      el.querySelector('.sn-caption').open = true;
      caption.focus(); caption.select();
      error('Copying was blocked. Select the caption above and copy it manually.');
    }
  });
  const prepare = async () => {
    try {
      let blob;
      if (video) {
        blob = await getFoodVideo(video);
        if (!blob) throw new Error('That video is not on this device. Share the Story card instead.');
      } else {
        const resp = await fetch(safeUrl(photo));
        if (!resp.ok) throw new Error('Could not prepare the photo. Try the Story card.');
        blob = await resp.blob();
      }
      if (generation !== _dataGeneration || !el.isConnected) return;
      const extension = video ? (/mp4/.test(blob.type) ? 'mp4' : /quicktime/.test(blob.type) ? 'mov' : 'webm') : 'jpg';
      file = new File([blob], `${r.name.replace(/[^a-z0-9-]/gi, '-')}.${extension}`, { type: blob.type });
      mediaButton.textContent = canShareFile() ? `Share ${video ? 'video' : 'photo'}` : `Download ${video ? 'video' : 'photo'}`;
      mediaButton.disabled = false;
      downloadButton.disabled = false;
      downloadButton.textContent = `Save ${video ? 'video' : 'photo'}`;
    } catch (err) {
      console.warn('[FTB] Share media preparation failed:', err);
      error(err.message);
    }
  };
  if (photo || video) prepare();
  mediaButton.addEventListener('click', async () => {
    if (generation !== _dataGeneration) return;
    error('');
    if (file && !canShareFile()) {
      download();
      return;
    }
    if (!navigator.share) {
      el.querySelector('.sn-social-help').open = true;
      el.querySelector('.sn-caption').open = true;
      caption.focus(); caption.select();
      error('This browser has no share sheet. Copy your caption below and paste it into TikTok, Instagram, Facebook or a message, or save your Story card.');
      return;
    }
    // The file is prepared before this click, preserving iOS user activation.
    try {
      await navigator.share({ title: r.name, text: caption.value.trim(), ...(file ? { files: [file] } : {}) });
    } catch (err) {
      if (err?.name === 'AbortError') return;
      if (generation !== _dataGeneration || !el.isConnected) return;
      console.warn('[FTB] Media share failed:', err);
      el.querySelector('.sn-social-help').open = true;
      error(file
        ? 'Sharing was blocked. Save your media below and upload it in your social app, or try the Story card.'
        : 'Sharing was blocked. Copy your caption below and paste it into your social app or a message, or try the Story card.');
    }
  });
  el.querySelector('.sn-x').addEventListener('click', hide);
  el.querySelector('.sn-plan').addEventListener('click', () => {
    if (generation !== _dataGeneration) return;
    hide();
    openFoodiePlan(r.id);
  });
  el.querySelector('.sn-go').addEventListener('click', async () => {
    if (generation !== _dataGeneration) return;
    hide();
    trackProductEvent('share_meal_clicked', { hasPhoto: !!photo });
    const kicker = r.status === 'want-to-try' ? 'On my food bucket list' : verdict === 'again' ? 'Order this again' : verdict === 'skip' ? 'Skip this one' : rememberedVisit ? 'A bite worth remembering' : 'Just ate';
    try {
      await StoryCard.openStory({
        kind: 'meal', kicker, title: dish || r.name, place: r.name, location: r.address || r.cuisine || '',
        sub: dish ? `at ${r.name}` : (r.cuisine || ''), photo, photos: momentPhotos,
        media: momentMedia,
        stars: r.myRating || 0,
        sections: note && el.querySelector('.sn-include-note')?.checked ? [{ label: 'My take', items: [note], tone: 'soft' }] : [],
      }, caption.value.trim(), `${r.name}-${dish || 'meal'}`);
    } catch (err) {
      console.warn('[FTB] meal card failed:', err);
      showToast('Could not make Story card', err.message || 'Your place is saved. Try sharing again from its details.', 'error');
    }
  });
}

// Your verdicts and your friends' tips tallied into one answer per dish.
// An "order again" outweighs a friend's "get", and any skip pulls a dish down.
function orderPicksFor (r) {
  const tally = new Map();
  const vote = (name, pts, who, skip = false) => {
    const key = dishKey(name);
    if (!key) return;
    const t = tally.get(key) || { name: String(name).trim(), score: 0, fans: [], skippers: [] };
    t.score += pts;
    if (skip) { if (!t.skippers.includes(who)) t.skippers.push(who); }
    else if (pts > 0 && !t.fans.includes(who)) t.fans.push(who);
    tally.set(key, t);
  };
  dishesOf(r).forEach(d => {
    if (d.verdict === 'again') vote(d.name, 3, 'you');
    else if (d.verdict === 'ok') vote(d.name, (d.rating || 0) >= 4 ? 1.5 : 0.5, 'you');
    else if (d.verdict === 'skip') vote(d.name, -3, 'you', true);
  });
  friendTipsFor(r).forEach(t => {
    t.get.forEach(n => vote(n, 2, t.name));
    t.skip.forEach(n => vote(n, -2, t.name, true));
    t.wants.forEach(n => vote(n, 0.5, t.name));
  });
  // What Google reviewers keep recommending (Grizzly; loadReviewDishes).
  (r?.reviewDishes || []).forEach(d => vote(d.name, Math.min(2, d.n * 0.75), `${d.n} review${d.n > 1 ? 's' : ''}`));
  const all = [...tally.values()];
  return {
    get: all.filter(t => t.score > 0 && t.fans.length).sort((a, b) => b.score - a.score || b.fans.length - a.fans.length),
    skip: all.filter(t => t.score < 0).sort((a, b) => a.score - b.score),
  };
}

function whoSaid (names) {
  if (names.length <= 2) return names.join(' + ');
  return `${names.slice(0, 2).join(', ')} + ${names.length - 2} more`;
}

// The one-line answer to "what should I get here?". Only shown once friends
// or reviewers weigh in; your own verdicts alone are already grouped right below it.
function bestBetHtml (r) {
  if (!friendTipsFor(r).length && !(r?.reviewDishes || []).length) return '';
  const { get, skip } = orderPicksFor(r);
  if (!get.length && !skip.length) return '';
  const top = get[0];
  const also = get.slice(1, 3);
  return `<div class="yo-best-bet" id="yo-best-bet">
    ${top ? `<div class="ybb-top"><span class="ybb-label">Best bet</span> <strong>${escHtml(top.name)}</strong> <span class="ybb-who">${escHtml(whoSaid(top.fans))}</span></div>` : ''}
    ${also.length ? `<div class="ybb-also">Also good: ${also.map(t => escHtml(t.name)).join(', ')}</div>` : ''}
    ${skip.length ? `<div class="ybb-skip">Heads up: skip the ${skip.slice(0, 2).map(t => `${escHtml(t.name)} <span class="ybb-who">(${escHtml(whoSaid(t.skippers))})</span>`).join(', ')}</div>` : ''}
  </div>`;
}
function openFoodieProfile () {
  const data = buildProfileData();
  if (!profileHasContent(data)) {
    showToast('Nothing to share yet', 'Rate a spot or log a dish first to build your profile.', 'error');
    return;
  }
  const url = encodeProfileLink(data);
  document.getElementById('profile-link').value = url;

  // The QR code carries the short follow link (the full profile is usually
  // too long for a camera to read); the picks arrive live once they follow.
  startSharingLive();
  const qrCanvas = document.getElementById('profile-qr');
  const qrWrap = document.getElementById('profile-qr-wrap');
  const followLink = buildFollowLink();
  if (window.QRCode) {
    const qrOk = drawQr(qrCanvas, followLink);
    qrWrap?.classList.toggle('hidden', !qrOk);
  } else {
    qrWrap?.classList.add('hidden');
    ensureQrCode().then(ok => {
      if (ok && qrCanvas) {
        const painted = drawQr(qrCanvas, followLink);
        qrWrap?.classList.toggle('hidden', !painted);
      }
    });
  }

  // Profile preview
  const medals = ['🥇','🥈','🥉'];
  document.getElementById('profile-preview').innerHTML = data.picks.map((p,i) =>
    '<div class="profile-preview-item">'
    + '<span class="pp-rank">' + (medals[i]||'') + '</span>'
    + '<span class="pp-name">' + escHtml(p.n) + '</span>'
    + (p.c ? '<span style="font-size:.72rem;color:var(--text-dim)">' + escHtml(p.c) + '</span>' : '')
    + '<span class="pp-stars">' + '★'.repeat(p.r) + '</span>'
    + '</div>'
  ).join('');

  document.getElementById('profile-overlay').classList.remove('hidden');
  document.body.classList.add('overlay-open');
}
function closeFoodieProfile () {
  document.getElementById('profile-overlay').classList.add('hidden');
  maybeHideOverlay();
}
function copyProfileLink () {
  const val = document.getElementById('profile-link').value;
  navigator.clipboard?.writeText(val);
  showToast('Copied!', 'Profile link copied to clipboard.', 'success');
}
function shareProfile () {
  const url = document.getElementById('profile-link').value;
  if (navigator.share) { navigator.share({ title: 'My Foodie Profile', url }).catch(()=>{}); }
  else copyProfileLink();
}
function buildTop5Text (restaurants = state.restaurants || [], handle = '') {
  const visited = (Array.isArray(restaurants) ? restaurants : [])
    .filter(r => r && r.status === 'visited' && !r.permanentlyClosed && (r.myRating || 0) > 0)
    .sort((a, b) => (b.myRating || 0) - (a.myRating || 0) || (b.isFavorite ? 1 : 0) - (a.isFavorite ? 1 : 0))
    .slice(0, 5);
  if (!visited.length) return '';
  const lines = visited.map((r, i) => {
    const go = typeof dishesOf === 'function' ? dishesOf(r).find(d => d.verdict === 'again') : null;
    const bits = [r.cuisine || '', r.myRating ? `${'★'.repeat(r.myRating)}` : '', go ? `get ${go.name}` : ''].filter(Boolean).join(' · ');
    return `${i + 1}. ${r.name}${bits ? ` (${bits})` : ''}`;
  });
  const suffix = handle ? `\n\nFull list: https://www.feed-the-bear.com/@${handle}` : '\n\nTracked on Feed The Bear 🐻';
  return `My Top ${visited.length} Spots:\n${lines.join('\n')}${suffix}`;
}
window.buildTop5Text = buildTop5Text;
async function copyTop5List () {
  const handle = (typeof getSavedHandle === 'function' ? getSavedHandle() : '') || '';
  const text = buildTop5Text(state.restaurants || [], handle);
  if (!text) {
    showToast('No rated spots yet', 'Rate a spot you visited first to copy your Top 5.', 'info');
    return;
  }
  try {
    if (navigator.share) { await navigator.share({ title: 'My Top 5 Spots', text }); return; }
  } catch (err) { if (err?.name === 'AbortError') return; }
  try {
    await navigator.clipboard.writeText(text);
    showToast('Top 5 copied!', 'Paste it straight into your group chat.', 'success');
    if (typeof trackProductEvent === 'function') trackProductEvent('top5_copied');
  } catch {
    window.prompt('Copy your Top 5:', text);
  }
}
window.copyTop5List = copyTop5List;

// Opened a friend's link (#profile=). Signed out, the sign-in sheet comes
// first (and says who invited them), so the link waits here until they're in.
// From an invite (?accept / ?i=), accepting it follows the friend for them.
const PENDING_INVITE_KEY = 'ftb_pending_invite_v1';
function pendingInvite () {
  try {
    const p = JSON.parse(localStorage.getItem(PENDING_INVITE_KEY) || 'null');
    return p?.data && Date.now() - (p.at || 0) < 7 * 86400000 ? p : null;
  } catch { return null; }
}
window.pendingInviteName = () => pendingInvite()?.data?.u || '';

function checkGuestProfile () {
  const hash = window.location.hash;
  if (!hash.startsWith('#profile=')) { resumePendingInvite(); return; }
  let data;
  try { data = decodeProfileLink(hash); }
  catch (err) {
    console.warn('Invalid friend invite:', err);
    showToast('Invite link could not be opened', 'Ask your friend to send a fresh link, or find them by username in Friends.', 'error');
    return;
  }
  const params = new URLSearchParams(window.location.search);
  const accept = params.has('accept') || params.has('i');
  try {
    localStorage.setItem(PENDING_INVITE_KEY, JSON.stringify({ data, accept, at: Date.now() }));
    if (data.u) localStorage.setItem('ftb_invited_by_v1', data.u);
  } catch { /* private mode: shown right away below if we can */ }
  params.delete('accept');
  const rest = params.toString();
  history.replaceState(null, '', window.location.pathname + (rest ? `?${rest}` : ''));
  if (!pendingInvite()) { _guestShow(data, { accept }); return; }
  resumePendingInvite();
}

function resumePendingInvite () {
  const p = pendingInvite();
  if (!p) return;
  if (typeof _signInRequired === 'function' && _signInRequired()) {
    // The sign-in sheet is up: make sure it names who invited them.
    const sub = document.querySelector('#auth-overlay.auth-required .auth-sub');
    if (sub && typeof _requiredAuthSub === 'function') sub.textContent = _requiredAuthSub();
    return;
  }
  try { localStorage.removeItem(PENDING_INVITE_KEY); } catch { /* private mode */ }
  _guestShow(sanitizeFriendData(p.data), { accept: !!p.accept });
}
window.resumePendingInvite = resumePendingInvite;

function _guestShow (data, { accept = false } = {}) {
  if (data.id && data.id === state.settings.profileShareId) return; // your own link
  // Accepting an invite follows them, unless that needs Grizzly (then they get the button).
  const premium = typeof isPremium === 'function' && isPremium();
  if (accept && !isFollowing(data) && (premium || getFriends().length < FREE_FRIENDS)) followFriend(data, { quiet: true });
  if (isFollowing(data)) refreshFriendsLive(true);
  openFriendSpots(data, { invited: accept });
}

// A friend's spots in one list: their top picks, then what they've been up to.
// Any spot can be missing a name (old data, a half-saved add): never crash on it.
const spotKey = name => normalizeName(String(name ?? ''));
function friendSpotItems (data, recent = []) {
  const seen = new Set();
  const out = [];
  const add = x => {
    if (!x) return;
    const k = spotKey(x.n);
    if (!k || seen.has(k)) return;
    seen.add(k);
    out.push(x);
  };
  (data?.picks || []).forEach(p => add({ n: p.n, c: p.c, a: p.a, r: p.r, p: p.p, g: p.g || [], d: p.g?.[0] || '', k: 'pick' }));
  (recent || []).forEach(x => add({ n: x.n, c: x.c, a: x.a, r: x.r, p: '', g: x.d ? [x.d] : [], d: x.d || '', k: x.k || '' }));
  // Their Want to Try list (from their cave page or live profile): a
  // want is not a pick - they have not been there - so it rides with its
  // own kind and is labeled a want wherever it is shown or saved.
  (data?.wants || []).forEach(w => add({ n: w.n, c: w.c, a: w.a, r: 0, p: w.p, g: [], d: '', k: 'want' }));
  return out;
}
function onMyList (name) {
  const k = spotKey(name);
  return !!k && (state.restaurants || []).some(r => r && spotKey(r.name) === k);
}
function friendNewSpots (entry) {
  return friendSpotItems(entry?.data, entry?.recent).filter(x => !onMyList(x.n));
}

// "Connie's spots": add any of them to your Want to Try with one tap, or all at once.
function openFriendSpots (data, { invited = false } = {}) {
  if (!data) return;
  const overlay = document.getElementById('guest-profile-overlay');
  const list = document.getElementById('guest-profile-list');
  if (!overlay || !list) return;
  const who = data.u || 'Your friend';
  const entry = getFriends().find(f => f.key === friendKey(data));
  const items = friendSpotItems(entry?.data?.picks?.length ? entry.data : data, entry?.recent);
  let ref = false;
  try { ref = !!localStorage.getItem('ftb_ref_v1'); } catch { /* private mode */ }
  const medals = ['🥇', '🥈', '🥉'];

  const draw = () => {
    const following = isFollowing(data);
    const fresh = items.filter(x => !onMyList(x.n));
    document.getElementById('guest-profile-name').textContent = invited ? `${who} invited you 🐻` : `${who}'s spots`;
    document.getElementById('guest-profile-sub').textContent = (following
      ? (items.length
        ? `You're following ${who}. Tap Been there or Want to try on any spot to save it.`
        : `You're following ${who}.`)
      : `Follow ${who} to see where they eat and what they order.`)
      + (invited && ref ? ' You also get 14 days of Grizzly free.' : '');
    const matchInfo = computeTasteMatch(state.restaurants || [], entry?.data?.picks?.length ? entry.data : data, entry?.recent || []);
    const swipePool = [...matchInfo.bothWant, ...items].slice(0, 10);
    const first = String(who || 'Friend').split(/\s+/)[0];
    const matchStrip = (matchInfo.pct !== null || matchInfo.bothWant.length || matchInfo.sharedLoved.length || swipePool.length >= 2)
      ? `<div class="fx-match-summary" style="padding:12px 14px;margin-bottom:12px;border-radius:14px;background:rgba(255,107,53,.09);border:1px solid rgba(255,107,53,.28);display:grid;gap:6px">
          <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap">
            <strong>${matchInfo.pct !== null ? `🐻 ${matchInfo.pct}% Taste Match` : '🐻 Taste Overlap'}</strong>
            ${matchInfo.sharedCuisines.length ? `<span style="font-size:.82rem;opacity:.85">${matchInfo.sharedCuisines.slice(0, 3).map(escHtml).join(' · ')}</span>` : ''}
          </div>
          ${matchInfo.bothWant.length ? `<div style="font-size:.86rem">🤝 <strong>Both want to try:</strong> ${matchInfo.bothWant.slice(0, 3).map(x => escHtml(x.name)).join(', ')}${matchInfo.bothWant.length > 3 ? ` +${matchInfo.bothWant.length - 3} more` : ''}</div>` : ''}
          ${matchInfo.sharedLoved.length ? `<div style="font-size:.86rem">💛 <strong>Both loved:</strong> ${matchInfo.sharedLoved.slice(0, 3).map(escHtml).join(', ')}</div>` : ''}
          ${swipePool.length >= 2 ? `<div style="margin-top:2px"><button type="button" id="guest-swipe-together" class="btn-sm btn-orange">⚡ Swipe Together with ${escHtml(first)}</button></div>` : ''}
        </div>`
      : '';
    list.innerHTML = matchStrip + (!items.length
      ? `<div class="guest-empty">${escHtml(who)} is just getting started. As they save spots, they'll show up on your home screen under Friends' Feed, ready to add to your list.</div>`
      : items.map((p, i) => {
        const have = onMyList(p.n);
        const mine = have ? (state.restaurants || []).find(r => spotKey(r.name) === spotKey(p.n) && isAvailableSpot(r)) : null;
        const photo = safeUrl(p.p || '');
        return `<div class="guest-item">
          <div class="guest-item-photo">${/^https?:/i.test(photo) ? `<img src="${escHtml(photo)}" alt="" />` : (cuisineEmoji(p.c) || '🍽️')}</div>
          <div class="guest-item-body">
            <div class="guest-item-name">${medals[i] && p.r >= 4 ? medals[i] + ' ' : ''}${escHtml(p.n)}</div>
            <div class="guest-item-meta">${escHtml(p.c || 'Restaurant')}${p.a ? ' · ' + escHtml(p.a.slice(0, 40)) : ''}${p.r ? ` <span class="guest-item-stars">${'★'.repeat(p.r)}</span>` : ''}${p.k === 'save' || p.k === 'want' ? ' · <span class="guest-item-want">Wants to try</span>' : ''}</div>
            ${p.g.length ? `<div class="guest-item-order">Get: ${p.g.map(escHtml).join(', ')}</div>` : ''}
          </div>
          ${have
            ? `<span class="guest-have-col"><span class="guest-have">✓ On your list</span>${mine ? `<button type="button" class="btn-sm btn-primary guest-plan" data-id="${escHtml(mine.id)}" aria-label="Plan a meal at ${escHtml(p.n)}">Plan a meal</button>` : ''}</span>`
            : friendSaveChoice('guest-add', i)}
        </div>`;
      }).join(''));
    list.querySelector('#guest-swipe-together')?.addEventListener('click', () => {
      if (typeof startSwipeWithFriend === 'function') startSwipeWithFriend({ friendName: first, spots: swipePool });
    });
    list.querySelectorAll('.guest-add, .guest-add-been').forEach(b => b.addEventListener('click', () => {
      const status = b.classList.contains('guest-add-been') ? 'visited' : 'want-to-try';
      if (saveFromFriend({ ...items[Number(b.dataset.i)], who: { name: who } }, { quiet: true, status })) {
        renderAll();
        draw();
      }
    }));
    // A spot on your list - just saved from this sheet, or already yours -
    // can become a food date without leaving the flow: close the sheet,
    // then open the planner with that spot picked. When this host is one
    // of your friends, they are picked as the guest too; otherwise the
    // planner's friend picker stays as it is.
    list.querySelectorAll('.guest-plan').forEach(b => b.addEventListener('click', () => {
      const r = (state.restaurants || []).find(x => x.id === b.dataset.id);
      if (!r) return;
      const hostKey = getFriends().find(f => f.key === friendKey(data))?.key || '';
      document.getElementById('guest-profile-close').click();
      openFoodiePlan(r.id, hostKey);
    }));
    const followBtn = document.getElementById('guest-profile-follow');
    followBtn.classList.toggle('hidden', following);
    followBtn.textContent = `Follow ${who}`;
    followBtn.disabled = false;
    followBtn.onclick = () => { if (followFriend(data)) { refreshFriendsLive(true); draw(); } };
    const allBtn = document.getElementById('guest-profile-addall');
    allBtn.classList.toggle('hidden', fresh.length < 2);
    allBtn.textContent = `＋ Add all ${fresh.length} to my Want to Try`;
    allBtn.onclick = () => {
      let added = 0;
      for (const x of fresh) {
        if (!saveFromFriend({ ...x, who: { name: who } }, { quiet: true, bulk: true })) break;
        added++;
      }
      if (added) {
        renderAll();
        showToast(`Added ${added} spot${added === 1 ? '' : 's'} from ${who}`, 'They\'re on your Want to Try list.', 'success');
        trackProductEvent('friend_spots_added_all', { count: added });
      }
      draw();
    };
    document.getElementById('guest-profile-close').textContent = invited && !(state.restaurants || []).length ? "Let's go" : 'Done';
  };
  draw();
  overlay.classList.remove('hidden');
  document.body.classList.add('guest-open');
  overlay.scrollTop = 0;
  trackProductEvent('friend_spots_opened', { invited, count: items.length });
  document.getElementById('guest-profile-close').onclick = () => {
    overlay.classList.add('hidden');
    document.body.classList.remove('guest-open');
    // The Cub welcome underneath was drawn before we knew the inviter's name.
    const hi = document.querySelector('#cub-welcome[data-step="hi"] .cw-body');
    if (hi && data.u) hi.textContent = hi.textContent.replace(/^A friend invited you!/, `${data.u} invited you!`);
    renderFriendsFeedHome();
    if (!document.getElementById('friends-overlay')?.classList.contains('hidden')) renderFriendsList();
  };
}
window.openFriendSpots = openFriendSpots;

/* ------------------------------------------------------------
   PHASE 8 • ❤ FOODIE FRIENDS
   ------------------------------------------------------------ */

/* ── Friends screen: what's going on ─────────────────────────
   Friends' latest bites up top, a 30-day "who ate out most" board, and a
   card per friend: taste match, their best picks, places you both want or
   they loved from your list, and their Bear Cave page (or a nudge to make one). */
let _friendPages = {};      // share id → public username
let _friendPagesFor = '';
async function loadFriendPages () {
  const ids = getFriends().map(f => f.data?.id).filter(Boolean);
  const sig = ids.join(',');
  if (!window._ftbUid || !ids.length || sig === _friendPagesFor) return;
  _friendPagesFor = sig;
  try {
    const { ok, data } = await handleApi('GET', { query: `?pagesOf=${encodeURIComponent(sig)}` });
    if (ok && data.pages) { _friendPages = data.pages; renderFriendsList(); }
  } catch { _friendPagesFor = ''; }
}

const fxCuisine = c => String(c || '').toLowerCase().trim();
const fxNormSpot = n => (typeof normalizeName === 'function' ? normalizeName(n) : String(n || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim());

// Pure taste-match engine: weighted cuisine cosine similarity + mutual loved spots
// + mutual want-to-try overlap. Returns { pct, sharedCuisines, sharedLoved, bothWant }.
function computeTasteMatch (mySpots = [], friendData = null, friendRecent = []) {
  const mineList = Array.isArray(mySpots) ? mySpots.filter(Boolean) : [];
  const picks = Array.isArray(friendData?.picks) ? friendData.picks : [];
  const wants = Array.isArray(friendData?.w) ? friendData.w : [];
  const recent = Array.isArray(friendRecent) ? friendRecent : [];

  const myVec = new Map();
  const theirVec = new Map();
  const labelMap = new Map();
  const addVec = (map, raw, weight) => {
    const key = fxCuisine(raw);
    if (!key) return;
    map.set(key, (map.get(key) || 0) + weight);
    if (!labelMap.has(key)) labelMap.set(key, niceCuisine(raw) || String(raw).trim());
  };

  let myCount = 0;
  mineList.forEach(r => {
    const isVisited = r.status === 'visited';
    const w = isVisited ? ((r.myRating || 0) >= 4 ? 2 : (r.myRating || 0) >= 3 ? 1.2 : 0.6) : 0.7;
    if (fxCuisine(r.cuisine)) { addVec(myVec, r.cuisine, w); myCount++; }
  });
  let theirCount = 0;
  picks.forEach(p => {
    const w = (p.r || 0) >= 4 ? 2 : (p.r || 0) >= 3 ? 1.2 : 0.7;
    if (fxCuisine(p.c)) { addVec(theirVec, p.c, w); theirCount++; }
  });
  recent.forEach(x => {
    if (fxCuisine(x.c)) { addVec(theirVec, x.c, x.k === 'save' ? 0.7 : 1); theirCount++; }
  });

  // Shared loved spots (both rated >= 4)
  const myLoves = new Map();
  mineList.filter(r => (r.myRating || 0) >= 4 && r.name).forEach(r => myLoves.set(fxNormSpot(r.name), r.name));
  const sharedLoved = [];
  const seenLoved = new Set();
  picks.forEach(p => {
    const k = fxNormSpot(p.n);
    if ((p.r || 0) >= 4 && k && myLoves.has(k) && !seenLoved.has(k)) {
      seenLoved.add(k);
      sharedLoved.push(myLoves.get(k));
    }
  });

  // Mutual Want to Try spots
  const myWant = mineList.filter(r => r.status === 'want-to-try' && r.name);
  const theyWantKeys = new Set([
    ...wants.map(w => w?.at),
    ...recent.filter(x => x.k === 'save' || x.k === 'want').map(x => x.n),
    ...picks.filter(p => p.k === 'save' || p.k === 'want').map(p => p.n),
  ].filter(Boolean).map(fxNormSpot));
  const bothWant = myWant.filter(r => theyWantKeys.has(fxNormSpot(r.name)));

  // Shared cuisines ranked by combined weight
  const sharedCuisines = [...myVec.keys()]
    .filter(k => theirVec.has(k))
    .sort((a, b) => (myVec.get(b) + theirVec.get(b)) - (myVec.get(a) + theirVec.get(a)))
    .map(k => labelMap.get(k) || k);

  let pct = null;
  if (myCount >= 2 && theirCount >= 2 && myVec.size > 0 && theirVec.size > 0) {
    let dot = 0, magA = 0, magB = 0;
    myVec.forEach((v, k) => { magA += v * v; if (theirVec.has(k)) dot += v * theirVec.get(k); });
    theirVec.forEach(v => { magB += v * v; });
    const cos = (magA > 0 && magB > 0) ? dot / (Math.sqrt(magA) * Math.sqrt(magB)) : 0;
    const raw = Math.round(cos * 85 + sharedLoved.length * 8 + bothWant.length * 4);
    pct = Math.max(5, Math.min(99, raw));
  }
  return { pct, sharedCuisines, sharedLoved, bothWant };
}
window.computeTasteMatch = computeTasteMatch;

// How much your tastes overlap: cuisines you've both rated well, plus any
// restaurant you both love. null until each of you has a few to compare.
function tasteMatch (f) {
  return computeTasteMatch(state.restaurants || [], f?.data, f?.recent).pct;
}

// Spots on your Want to Try list that this friend rated 4+, or wants too.
function friendOverlap (f) {
  const want = (state.restaurants || []).filter(r => r.status === 'want-to-try');
  const byName = new Map(want.map(r => [normalizeName(r.name), r]));
  const loved = (f.data?.picks || []).filter(p => (p.r || 0) >= 4 && byName.has(normalizeName(p.n))).map(p => ({ r: byName.get(normalizeName(p.n)), stars: p.r }));
  const theyWant = new Set([...(f.data?.w || []).map(w => w.at), ...(f.recent || []).filter(x => x.k === 'save').map(x => x.n)].filter(Boolean).map(normalizeName));
  const both = want.filter(r => theyWant.has(normalizeName(r.name)) && !loved.some(l => l.r.id === r.id));
  return { loved, both };
}

// Places eaten in the last 30 days: you and each friend (from their live activity).
function friendsBoard () {
  const since = new Date(Date.now() - 30 * 864e5).toISOString().slice(0, 10);
  const count = list => new Set(list.filter(x => (x.k === 'visit' || x.k === 'dish') && String(x.at || '') >= since).map(x => normalizeName(x.n))).size;
  const rows = getFriends().map(f => ({ name: f.name, av: f.av, n: count(f.recent || []) }));
  const mineVisits = new Set();
  (state.restaurants || []).forEach(r => {
    const dates = [...(r.visits || []).map(v => v.date), r.dateVisited].filter(Boolean).map(d => String(d).slice(0, 10));
    if (dates.some(d => d >= since)) mineVisits.add(r.id);
  });
  const me = (typeof loadUserProfile === 'function' && loadUserProfile()) || {};
  rows.push({ name: 'You', av: me.avatar, n: mineVisits.size, me: true });
  return rows.filter(r => r.n > 0).sort((a, b) => b.n - a.n).slice(0, 5);
}

function friendsPulseHtml (feed) {
  const mine = new Map((state.restaurants || []).map(r => [normalizeName(r.name), r]));
  const feedHtml = feed.length ? `<div class="friends-section-title">Lately</div><div class="fx-feed">${feed.map((x, i) => {
    const who = `<strong>${escHtml(x.who.name)}</strong>`;
    const at = `<strong>${escHtml(x.n)}</strong>`;
    const line = x.k === 'dish' && x.d ? `${who} would get the <strong>${escHtml(x.d)}</strong> again at ${at}`
      : x.k === 'save' ? `${who} wants to try ${at}`
      : `${who} ate at ${at}${x.r ? ` <span class="ff-stars">${'★'.repeat(x.r)}</span>` : ''}`;
    const have = mine.get(normalizeName(x.n));
    return `<div class="ff-item"><span class="ff-avatar" aria-hidden="true">${avatarSvg(x.who.av)}</span>
      <span class="ff-text">${line}<span class="ff-meta">${escHtml([`${cuisineEmoji(x.c)} ${x.c || ''}`.trim(), feedAgo(x.at)].filter(Boolean).join(' · '))}</span></span>
      ${have ? `<button type="button" class="btn-ghost btn-sm fx-view" data-id="${escHtml(have.id)}">View</button>`
        : friendSaveChoice('fx-save', i)}</div>`;
  }).join('')}</div>` : '';
  const board = friendsBoard();
  const boardHtml = board.length > 1 ? `<div class="friends-section-title">Who ate out most · 30 days</div><ol class="fx-board">${board.map((r, i) => `
    <li class="${r.me ? 'fx-me' : ''}"><span class="fx-rank">${['🥇', '🥈', '🥉'][i] || i + 1}</span><span class="ff-avatar" aria-hidden="true">${avatarSvg(r.av)}</span>
      <span class="fx-board-name">${escHtml(r.name)}</span><span class="fx-board-n">${r.n} place${r.n === 1 ? '' : 's'}</span></li>`).join('')}</ol>` : '';
  return feedHtml + boardHtml;
}

function friendCardHtml (f, { waiting = false } = {}) {
  const picks = [...(f.data?.picks || [])].sort((a, b) => (b.r || 0) - (a.r || 0));
  const orders = picks.reduce((n, p) => n + (p.g?.length || 0), 0);
  const matchInfo = computeTasteMatch(state.restaurants || [], f?.data, f?.recent);
  const match = matchInfo.pct;
  const fresh = friendNewSpots(f).length;
  const { loved, both } = friendOverlap(f);
  const page = f.data?.id ? _friendPages[f.data.id] : '';
  const first = String(f.name || 'Friend').split(/\s+/)[0];
  const top = picks.slice(0, 3).map(p => `<li><span aria-hidden="true">${cuisineEmoji(p.c)}</span> ${escHtml(p.n)}${p.r ? ` <span class="ff-stars">${'★'.repeat(p.r)}</span>` : ''}${p.g?.[0] ? `<small>get the ${escHtml(p.g[0])}</small>` : ''}</li>`).join('');
  const overlap = loved[0]
    ? `<div class="fx-overlap">💛 ${escHtml(first)} gave <strong>${escHtml(loved[0].r.name)}</strong> ${'★'.repeat(loved[0].stars)}. It's on your list.
        <button type="button" class="btn-sm btn-orange fx-plan" data-key="${escHtml(f.key)}" data-id="${escHtml(loved[0].r.id)}">Plan it</button></div>`
    : both[0]
      ? `<div class="fx-overlap">🤝 You both want to try <strong>${escHtml(both[0].name)}</strong>${both.length > 1 ? ` (+${both.length - 1} more)` : ''}.
        <button type="button" class="btn-sm btn-orange fx-plan" data-key="${escHtml(f.key)}" data-id="${escHtml(both[0].id)}">Plan it</button></div>`
      : '';
  const matchTitle = matchInfo.sharedCuisines.length ? `Shared tastes: ${matchInfo.sharedCuisines.slice(0, 3).join(', ')}` : 'How much your tastes overlap';
  return `<div class="fx-card">
    <div class="fx-head"><span class="fx-avatar" aria-hidden="true">${avatarSvg(f.av)}</span>
      <span class="fx-who"><strong>${escHtml(f.name)}</strong>
        <span>${picks.length} spot${picks.length === 1 ? '' : 's'} · ${orders} go-to order${orders === 1 ? '' : 's'}${(f.data?.w || []).length ? ` · ${(f.data.w).length} craving${f.data.w.length === 1 ? '' : 's'}` : ''}</span>
        ${waiting ? '<span class="friend-sent">Sent · waiting for them to follow back</span>' : ''}</span>
      ${match !== null ? `<span class="fx-match" title="${escHtml(matchTitle)}"><b>${match}%</b>taste match</span>` : ''}
      <button type="button" class="friend-remove icon-btn" data-key="${escHtml(f.key)}" aria-label="Unfollow ${escHtml(f.name)}">✕</button></div>
    ${top ? `<ul class="fx-picks">${top}</ul>` : `<p class="fx-quiet">${escHtml(first)} hasn't rated any spots yet.</p>`}
    ${overlap}
    ${f.data?.id ? `<div class="fft-score" data-id="${escHtml(f.data.id)}">${ffScoreLine(_ffScores[f.data.id], first)}</div>` : ''}
    <div class="fx-actions">
      <button type="button" class="btn-sm ${fresh ? 'btn-orange' : 'btn-ghost'} friend-spots" data-key="${escHtml(f.key)}">${fresh ? `${fresh} new spot${fresh === 1 ? '' : 's'}` : 'All their spots'}</button>
      ${(picks.length + both.length) >= 2 ? `<button type="button" class="btn-sm btn-ghost fx-swipe-together" data-key="${escHtml(f.key)}" aria-label="Swipe Together with ${escHtml(first)}">⚡ Swipe</button>` : ''}
      ${f.data?.id ? `<button type="button" class="btn-sm btn-ghost fx-throw" data-key="${escHtml(f.key)}" data-id="${escHtml(f.data.id)}" aria-label="Throw food at ${escHtml(first)}"${_ffLive.has(f.data.id) ? '' : ' hidden'}>🥧 Throw</button>` : ''}
      ${page ? `<a class="btn-sm btn-ghost fx-page" href="/@${encodeURIComponent(page)}" target="_blank" rel="noopener">🐻 Bear Cave</a>`
        : f.data?.id ? `<button type="button" class="btn-sm btn-ghost fx-page-invite" data-key="${escHtml(f.key)}">Invite to make a Bear Cave page</button>` : ''}
    </div>
  </div>`;
}

// Ask a friend to claim their Bear Cave page: the link opens username setup.
async function inviteToBearCave (f) {
  const first = String(f?.name || '').split(/\s+/)[0];
  const url = 'https://www.feed-the-bear.com/app.html?action=page';
  const text = `${first ? `Hey ${first}! ` : ''}Your Feed The Bear spots deserve a home 🐻 Claim your Bear Cave page: one link (feed-the-bear.com/@you) with your top spots and what to order there, for your bio or to send around. Pick your username here:`;
  trackProductEvent('bear_cave_invite_sent');
  try {
    if (navigator.share) { await navigator.share({ title: 'Your Bear Cave page', text, url }); return; }
  } catch (err) { if (err?.name === 'AbortError') return; }
  try { await navigator.clipboard.writeText(`${text} ${url}`); showToast('Copied', 'Paste it to them in a text.', 'success'); }
  catch { window.prompt('Send this to them:', `${text} ${url}`); }
}

function renderFriendsList () {
  const el = document.getElementById('friends-list');
  if (!el) return;
  renderFriendsStatus();
  const friends = getFriends();
  const following = new Set(friends.map(f => f.data?.id).filter(Boolean));
  const followers = _followers || [];
  const followersHtml = followers.length
    ? `<div class="friends-section-title">Following you (${followers.length})</div>` + followers.map((f, i) => `<div class="friend-row">
          <span class="friend-info"><strong>${escHtml(f.u)}</strong><span>${following.has(f.id) ? 'You follow each other' : 'Follows you'}</span></span>
          ${following.has(f.id)
            ? '<span class="friend-mutual" aria-label="You follow each other">✓</span>'
            : `<button type="button" class="btn-sm btn-orange friend-follow-back" data-i="${i}">Follow back</button>`}
        </div>`).join('')
    : '';
  // Someone you follow who hasn't followed back yet: your follow is "sent".
  const followerIds = new Set(followers.map(f => f.id));
  const followingHtml = friends.length
    ? `<div class="friends-section-title">Following (${friends.length})</div>` + friends.map(f => {
        try { return friendCardHtml(f, { waiting: _followers !== null && f.data?.id && !followerIds.has(f.data.id) }); }
        catch (err) { console.warn('[FTB] friend card:', err); return ''; }
      }).join('')
    : '';
  let feed = [];
  try { feed = friends.length ? friendsFeedItems() : []; } catch { feed = []; }
  let pulseHtml = '';
  try { pulseHtml = friends.length ? friendsPulseHtml(feed) : ''; } catch (err) { console.warn('[FTB] friends pulse:', err); }
  // Invites you sent: who it was for (kept on this phone) and how far it got.
  const local = getSentInvites();
  const localCodes = new Set(local.map(e => e.code).filter(Boolean));
  const invites = [...local, ..._serverInvites.filter(e => !localCodes.has(e.code))]
    .sort((a, b) => String(b.at).localeCompare(String(a.at)));
  const shown = invites.slice(0, 15);
  const invitesHtml = (invites.length || window._ftbUid)
    ? `<div class="friends-section-title">Sent invites${invites.length ? ` (${invites.length})` : ''}</div>` + (invites.length
    ? shown.map((e, i) => {
        const st = (e.code && _inviteStatus[e.code]) || {};
        const name = e.name || (st.joined ? st.u : '') || 'Invite';
        const when = fmtInviteDate(e.at);
        const sentBy = e.via === 'sms' ? 'Texted' : 'Sent';
        const line = st.joined
          ? `Joined${e.name && st.u ? ` as ${escHtml(st.u)}` : ''} · ${sentBy.toLowerCase()} ${escHtml(when.toLowerCase())}`
          : st.opened ? `Opened the link · hasn't joined yet · ${sentBy.toLowerCase()} ${escHtml(when.toLowerCase())}`
            : `${sentBy} ${escHtml(when.toLowerCase())}${e.code ? ' · not opened yet' : ''}`;
        const badge = st.joined
          ? (following.has(st.id)
              ? '<span class="friend-mutual" aria-label="You follow them">✓</span>'
              : `<button type="button" class="btn-sm btn-orange friend-invite-follow" data-i="${i}">Follow back</button>`)
          : `<span class="invite-status invite-status-${st.opened ? 'opened' : 'sent'}">${st.opened ? 'Opened' : 'Sent'}</span>`;
        return `<div class="friend-row friend-invite-row">
          <span class="friend-info"><strong>${escHtml(name)}</strong><span>${line}</span></span>
          ${badge}
        </div>`;
      }).join('')
      + (invites.length > shown.length ? `<div class="friends-empty">and ${invites.length - shown.length} more</div>` : '')
    : '<div class="friends-empty">No invites sent yet — tap “Invite a friend” above to send one.</div>')
    : '';
  el.innerHTML = '<div class="foodie-social-start"><div><strong>Good food is better together</strong><p>Pick a spot, add a time, send your crew a plan.</p></div><button type="button" class="btn-primary fx-start-plan">Plan a food date</button></div>' + (invitesHtml + pulseHtml + followingHtml + followersHtml || (_followers === null && window._ftbUid
    ? '<div class="friends-empty">Loading your friends…</div>'
    : '<div class="friends-empty">No friends yet. Send an invite: when a friend joins from it, they show up here and you can follow each other.</div>'
      // Friends belong to an account: an empty list usually means a different (or new) one.
      + (window._ftbUserEmail
        ? `<div class="friends-empty friends-account">Signed in as <strong>${escHtml(window._ftbUserEmail)}</strong>. Had friends before? They're on the account you used then. Sign out (Account) and sign in with that one.</div>`
        : '')));
  el.querySelector('.fx-start-plan').addEventListener('click', () => openFoodiePlan());
  el.querySelectorAll('.fx-overlap').forEach(overlap => {
    const quick = overlap.querySelector('.fx-plan');
    const plan = document.createElement('button');
    plan.type = 'button';
    plan.className = 'btn-sm fx-date';
    plan.textContent = 'Pick a time';
    plan.addEventListener('click', () => openFoodiePlan(quick.dataset.id, quick.dataset.key));
    overlap.appendChild(plan);
  });
  el.querySelectorAll('.friend-spots').forEach(b => b.addEventListener('click', () => {
    const f = getFriends().find(x => x.key === b.dataset.key);
    if (f) openFriendSpots(f.data);
  }));
  el.querySelectorAll('.fx-swipe-together').forEach(b => b.addEventListener('click', () => {
    const f = getFriends().find(x => x.key === b.dataset.key);
    if (!f || typeof startSwipeWithFriend !== 'function') return;
    const matchInfo = computeTasteMatch(state.restaurants || [], f.data, f.recent || []);
    const pool = [...matchInfo.bothWant, ...friendSpotItems(f.data, f.recent)].slice(0, 10);
    startSwipeWithFriend({ friendName: String(f.name || '').split(/\s+/)[0], spots: pool });
  }));
  el.querySelectorAll('.fx-save').forEach(b => b.addEventListener('click', () => { saveFromFriend(feed[Number(b.dataset.i)]); renderFriendsList(); }));
  el.querySelectorAll('.fx-save-been').forEach(b => b.addEventListener('click', () => { saveFromFriend(feed[Number(b.dataset.i)], { status: 'visited' }); renderFriendsList(); }));
  el.querySelectorAll('.fx-view').forEach(b => b.addEventListener('click', () => { closeFoodieFriends(); openDetailModal(b.dataset.id); }));
  el.querySelectorAll('.fx-plan').forEach(b => b.addEventListener('click', () => {
    const f = getFriends().find(x => x.key === b.dataset.key);
    const r = (state.restaurants || []).find(x => x.id === b.dataset.id);
    if (r) askFriendToGo(r, String(f?.name || '').split(/\s+/)[0]);
  }));
  el.querySelectorAll('.fx-throw').forEach(b => b.addEventListener('click', () => {
    const f = getFriends().find(x => x.key === b.dataset.key);
    if (f?.data?.id) openFriendThrow({ to: f.data.id, name: f.name, av: f.av });
  }));
  if (friends.length && !renderFriendsList._ffLoaded) { renderFriendsList._ffLoaded = true; loadFoodFightScores(); }
  el.querySelectorAll('.fx-page-invite').forEach(b => b.addEventListener('click', () => inviteToBearCave(getFriends().find(x => x.key === b.dataset.key))));
  loadFriendPages();
  el.querySelectorAll('.friend-follow-back').forEach(b => b.addEventListener('click', () => {
    const f = followers[Number(b.dataset.i)];
    if (f && followFriend({ id: f.id, u: f.u, picks: [], w: [] })) {
      renderFriendsList();
      refreshFriendsLive(true);
      trackProductEvent('friend_followed_back');
    }
  }));
  el.querySelectorAll('.friend-invite-follow').forEach(b => b.addEventListener('click', () => {
    const st = _inviteStatus[shown[Number(b.dataset.i)]?.code];
    if (st?.id && followFriend({ id: st.id, u: st.u || 'Friend', picks: [], w: [] })) {
      renderFriendsList();
      refreshFriendsLive(true);
      trackProductEvent('friend_followed_back', { from: 'invite' });
    }
  }));
}

function openFoodieFriends () {
  // Pre-warm qrcodejs in the background once the user opens Friends.
  ensureQrCode().catch(() => {});
  // Open to everyone: a free account can follow one friend (followFriend
  // checks), so it needs this screen to find them. Inviting stays Grizzly.
  // Each part draws on its own: one bad record must never blank the whole screen.
  for (const step of [renderFriendsStatus, renderFriendsList, loadFollowers, loadInviteStatus, loadFollowing, noteExistingFollows, renderMyHandle, renderFriendsLiveNote, () => refreshFriendsLive(true)]) {
    try {
      const out = step();
      if (out && typeof out.catch === 'function') out.catch(err => console.warn('[FTB] friends:', err));
    } catch (err) { console.warn('[FTB] friends:', err); window.reportError?.(err); }
  }
  const found = document.getElementById('friends-find-result');
  if (found) found.innerHTML = '';
  document.getElementById('friends-link-input').value = '';
  document.getElementById('friends-result').classList.add('hidden');
  document.getElementById('friends-result').innerHTML = '';
  document.getElementById('friends-overlay').classList.remove('hidden');
  document.body.classList.add('overlay-open');
}
function openHandleSettings () {
  document.getElementById('handle-overlay')?.classList.remove('hidden');
  document.body.classList.add('overlay-open');
  renderCaveSetup();
  if (typeof renderMakes === 'function') renderMakes();
  renderMyHandle();
}
function closeHandleSettings () {
  document.getElementById('handle-overlay')?.classList.add('hidden');
  maybeHideOverlay();
}
window.openHandleSettings = openHandleSettings;
window.closeHandleSettings = closeHandleSettings;

// Decorate your Bear Cave: pick a theme and a few decorations in one
// short flow. Saves straight into your profile (local + cloud); the
// live profile republishes so friends see the new look.
// Which room the cave setup preview is showing: null is the living room
// (your theme); otherwise an owned room id. Just a view — it is never
// saved, and switching rooms never changes your cave.
let caveRoomView = null;
function viewCaveRoom (id) {
  caveRoomView = id && caveShopOwns('room', id) ? id : null;
  if (typeof renderCaveSetup === 'function') renderCaveSetup();
  return caveRoomView;
}
window.viewCaveRoom = viewCaveRoom;

function renderCaveSetup () {
  const themeBox = document.getElementById('cave-theme-picks');
  const decorBox = document.getElementById('cave-decor-picks');
  if (!themeBox || !decorBox) return;
  // The home card shows the same balance, so it stays fresh too.
  if (typeof renderMyCaveHome === 'function') renderMyCaveHome();
  if (typeof renderHomeHero === 'function') renderHomeHero();
  // Earn the unlocks the moment they cross a tier, so the picker shows them.
  const fresh = refreshCaveUnlocks();
  let cave = getCave();
  const draw = () => {
    const pts = cavePoints();
    const unlocked = caveUnlockedIds();
    const next = nextCaveUnlock();
    // Cave name: the field shows the stored name, with the starter
    // name as its placeholder. draw() never overwrites the field
    // while it is being typed in.
    const nameInput = document.getElementById('cave-name-input');
    if (nameInput) {
      nameInput.placeholder = defaultCaveName();
      if (document.activeElement !== nameInput) nameInput.value = cave.name || '';
    }
    const pointsBox = document.getElementById('cave-points');
    if (pointsBox) {
      pointsBox.innerHTML = `<b>${pts.total} points</b> <span>(${pts.spots} spot${pts.spots === 1 ? '' : 's'} · ${pts.dishes} dish${pts.dishes === 1 ? '' : 'es'} rated · ${pts.visits} visit${pts.visits === 1 ? '' : 's'} · ${pts.lists} list${pts.lists === 1 ? '' : 's'} shared)</span>`
        + `<span class="cave-points-balance">${pts.balance} to spend in the <button type="button" class="cave-shop-link" id="cave-shop-open-link">Cave Shop</button></span>`
        + `<span class="cave-points-next">${next ? `Next unlock: ${next.label} at ${next.points} points` : 'Every decoration unlocked!'}</span>`
        + `<span class="cave-points-earn">Save a spot +${CAVE_POINTS.spot} · Rate a dish +${CAVE_POINTS.dish} · Log a visit +${CAVE_POINTS.visit} · Share a list +${CAVE_POINTS.list} · Daily visit +${CAVE_STREAK_REWARDS[0]} to +${CAVE_STREAK_REWARDS[6]} (streak) · Food fight win +${CAVE_FUN_AWARDS.fightWin} · Daily challenge +${CAVE_FUN_AWARDS.challenge}</span>`;
    }
    // Gifts a visitor left on your public cave page (api/cave-gift.js).
    // Food is already in your pantry; decor waits for you to claim it.
    const giftBox = document.getElementById('cave-gift-note');
    if (giftBox) {
      const unseen = caveUnseenGifts();
      if (!unseen.length) { giftBox.innerHTML = ''; giftBox.classList.add('hidden'); }
      else {
        giftBox.classList.remove('hidden');
        giftBox.innerHTML = `<b>You got a gift!</b> ` + unseen.slice(0, 3).map(g => {
          const idx = caveGifts().indexOf(g);
          const what = g.kind === 'food' ? `${escHtml(g.label || g.id)} — in your pantry` : escHtml(g.label || g.id);
          const claim = g.kind === 'decor' ? ` <button type="button" class="btn-sm btn-primary" data-gift-claim="${idx}">Add to my cave</button>` : '';
          return `<span class="cave-gift-item">${what}${claim}</span>`;
        }).join('') + ` <button type="button" class="btn-sm btn-secondary" data-gift-dismiss="1">Thanks!</button>`;
      }
    }
    themeBox.innerHTML = Object.entries(CAVE_THEMES).map(([id, t]) =>
      `<button type="button" class="cave-theme-chip${cave.theme === id ? ' on' : ''}" data-theme="${id}"><img src="/assets/caves/${t.photo}" alt="" loading="lazy" /><span>${t.label}</span></button>`).join('');
    decorBox.innerHTML = Object.entries(CAVE_DECOR).map(([id, d]) => {
      const on = cave.decor.includes(id);
      const locked = !unlocked.has(id);
      const disabled = !on && !locked && cave.decor.length >= CAVE_MAX_DECOR;
      const label = locked ? `${d.label} · ${d.points} pts` : `${d.label}`;
      return `<button type="button" class="cave-decor-chip${on ? ' on' : ''}${locked ? ' locked' : ''}" data-decor="${id}"${disabled ? ' disabled' : ''} title="${locked ? `Unlocks at ${d.points} points` : d.label}"><img src="/assets/caves/${d.photo}" alt="" loading="lazy" /><span>${label}</span></button>`;
    }).join('');
    // Room tabs: the living room (your theme) plus every room you own.
    // Tapping a tab switches the preview to that room's full 3D scene.
    const roomBox = document.getElementById('cave-room-tabs');
    if (roomBox) {
      const ownedRooms = caveOwnedRooms();
      if (caveRoomView && !ownedRooms.includes(caveRoomView)) caveRoomView = null;
      roomBox.innerHTML = ownedRooms.length
        ? `<button type="button" class="cave-room-tab${!caveRoomView ? ' on' : ''}" data-room="">Living Room</button>`
          + ownedRooms.map(id => `<button type="button" class="cave-room-tab${caveRoomView === id ? ' on' : ''}" data-room="${id}">${escHtml((CAVE_SHOP_ROOMS[id] || {}).label || id)}</button>`).join('')
        : '';
    }
    const prev = document.getElementById('cave-setup-preview');
    if (prev) {
      // A room shows just its own 3D scene — same one-image rule as the
      // themes, nothing pasted on top. Otherwise the theme scene, with
      // decor/furniture only on the non-3D (graded) themes.
      const room = caveRoomView ? caveRoomInfo(caveRoomView) : null;
      if (room) {
        prev.innerHTML = `<span class="cave-preview-scene cave-room-${escHtml(caveRoomView)}"><span class="cave-preview-caption"><span>${escHtml(room.label)}</span><span>${pts.total} points</span></span></span>`;
      } else {
        prev.innerHTML = `<span class="cave-preview-scene cave-theme-${cave.theme}"><span class="cave-preview-decor">${_caveDecorOverlayHtml(cave)}</span><span class="cave-preview-caption"><span>${escHtml((caveThemeInfo(cave.theme) || {}).label || 'Cozy Cave')}</span><span>${pts.total} points</span></span></span>`;
      }
    }
    // Furniture row (owned pieces only — tap to place up to 3).
    const furnBox = document.getElementById('cave-furniture-picks');
    if (furnBox) {
      const owned = Object.keys(CAVE_SHOP_FURNITURE).filter(id => caveShopOwns('furniture', id));
      furnBox.innerHTML = owned.map(id => {
        const item = CAVE_SHOP_FURNITURE[id];
        const on = cave.furniture.includes(id);
        const disabled = !on && cave.furniture.length >= CAVE_MAX_FURNITURE;
        return `<button type="button" class="cave-decor-chip${on ? ' on' : ''}" data-furniture="${id}"${disabled ? ' disabled' : ''} title="${escHtml(item.label)}"><img src="/assets/caves/${item.photo}" alt="" loading="lazy" /><span>${escHtml(item.label)}</span></button>`;
      }).join('') || '<p class="cave-setup-hint">Buy furniture in the Cave Shop to place it here.</p>';
    }
  };
  themeBox.onclick = e => { const b = e.target.closest('[data-theme]'); if (!b) return; cave = { ...cave, theme: b.dataset.theme }; draw(); };
  decorBox.onclick = e => {
    const b = e.target.closest('[data-decor]');
    if (!b || b.disabled) return;
    const id = b.dataset.decor;
    if (!caveUnlockedIds().has(id)) {
      const d = CAVE_DECOR[id];
      showToast('Locked for now', `${d.label} unlocks at ${d.points} points — you have ${cavePoints().total}. Keep eating!`, 'info');
      return;
    }
    cave = { ...cave, decor: cave.decor.includes(id) ? cave.decor.filter(x => x !== id) : [...cave.decor, id].slice(0, CAVE_MAX_DECOR) };
    draw();
  };
  const furnBox = document.getElementById('cave-furniture-picks');
  if (furnBox) furnBox.onclick = e => {
    const b = e.target.closest('[data-furniture]');
    if (!b || b.disabled) return;
    const id = b.dataset.furniture;
    cave = { ...cave, furniture: cave.furniture.includes(id) ? cave.furniture.filter(x => x !== id) : [...cave.furniture, id].slice(0, CAVE_MAX_FURNITURE) };
    draw();
  };
  const roomBox = document.getElementById('cave-room-tabs');
  if (roomBox) roomBox.onclick = e => {
    const b = e.target.closest('[data-room]');
    if (!b) return;
    caveRoomView = b.dataset.room && caveShopOwns('room', b.dataset.room) ? b.dataset.room : null;
    draw();
  };
  const giftBox = document.getElementById('cave-gift-note');
  if (giftBox) giftBox.onclick = e => {
    const claim = e.target.closest('[data-gift-claim]');
    if (claim) {
      const ok = claimCaveGift(Number(claim.dataset.giftClaim));
      showToast(ok ? 'Added to your cave!' : 'Your cave is full',
        ok ? 'Your gifted decoration is in your cave.' : 'Remove a decoration first, then come back to claim it.',
        ok ? 'success' : 'info');
      draw();
      return;
    }
    if (e.target.closest('[data-gift-dismiss]')) { markCaveGiftsSeen(); draw(); }
  };
  const nameInput = document.getElementById('cave-name-input');
  if (nameInput) nameInput.oninput = () => { cave = { ...cave, name: nameInput.value }; };
  const saveBtn = document.getElementById('cave-save-btn');
  if (saveBtn) saveBtn.onclick = () => {
    saveCave(cave);
    const unlockedNote = fresh.length ? ` You unlocked: ${fresh.map(id => `${CAVE_DECOR[id].label}`).join(', ')}!` : '';
    showToast('Your cave is decorated!', `${(caveThemeInfo(cave.theme) || {}).label || 'Cozy Cave'} theme, ${cave.decor.length} decoration${cave.decor.length === 1 ? '' : 's'}.${unlockedNote}`, 'success');
  };
  const shopLink = document.getElementById('cave-shop-open-link');
  if (shopLink) shopLink.onclick = () => openCaveShop();
  const shopBtn = document.getElementById('cave-shop-open-btn');
  if (shopBtn) shopBtn.onclick = () => openCaveShop();
  draw();
}

// My Cave home card: your cave scene, your points, your streak, and how
// far the next unlock is — the thing you're earning points for, on the
// screen you see every day. Tapping it opens the Cave Shop. Rendered
// from renderCaveSetup too, so the balance never goes stale.
const PRINTFUL_MERCH = [
  { title: 'Unisex Champion hoodie', price: 'From $66.50', href: 'https://feedthebear.printful.me/product/unisex-champion-hoodie', photo: 'champion-hoodie.jpg' },
  { title: 'Unisex heavy blend zip hoodie', price: 'From $48.00', href: 'https://feedthebear.printful.me/product/unisex-heavy-blend-zip-hoodie', photo: 'zip-hoodie.jpg' },
  { title: 'Unisex oversized t-shirt', price: 'From $52.00', href: 'https://feedthebear.printful.me/product/unisex-oversized-t-shirt', photo: 'oversized-tee.jpg' },
  { title: "Women's relaxed v-neck t-shirt", price: 'From $38.00', href: 'https://feedthebear.printful.me/product/womens-relaxed-v-neck-t-shirt', photo: 'womens-vneck.jpg' },
  { title: 'Bucket Hat', price: 'From $25.00', href: 'https://feedthebear.printful.me/product/bucket-hat', photo: 'bucket-hat.jpg' },
  { title: 'Dad hat', price: 'From $24.50', href: 'https://feedthebear.printful.me/product/dad-hat', photo: 'dad-hat.jpg' },
  { title: 'Kindle Case', price: 'From $28.00', href: 'https://feedthebear.printful.me/product/kindle-case', photo: 'kindle-case.jpg' },
  { title: 'Bubble-free stickers', price: 'From $9.00', href: 'https://feedthebear.printful.me/product/bubble-free-stickers', photo: 'stickers.jpg' },
];

function _caveCutoutSrc (photo) {
  return '/assets/caves/cutouts/' + String(photo || '').replace(/\.jpg$/i, '.png');
}

function _caveDecorOverlayHtml (cave) {
  if (!cave || caveHas3dScene(cave.theme)) return '';
  const dec = (cave.decor || []).map(id => { const d = caveDecorInfo(id); return d ? `<img class="cave-preview-decor-img decor-${escHtml(id)}" src="${_caveCutoutSrc(d.photo)}" alt="${escHtml(d.label)}" onerror="this.style.display='none'" />` : ''; }).join('');
  const furn = (cave.furniture || []).map(id => { const f = caveFurnitureInfo(id); return f ? `<img class="cave-preview-decor-img furn-${escHtml(id)}" src="${_caveCutoutSrc(f.photo)}" alt="${escHtml(f.label)}" onerror="this.style.display='none'" />` : ''; }).join('');
  return dec + furn;
}

function _caveEquippedSummary (cave) {
  if (!cave) return '';
  const labels = [
    ...(cave.decor || []).map(id => (caveDecorInfo(id) || {}).label),
    ...(cave.furniture || []).map(id => (caveFurnitureInfo(id) || {}).label),
  ].filter(Boolean);
  return labels.length ? `Equipped: ${labels.join(' · ')}` : '';
}

function _renderMerchStrip (elId) {
  const el = document.getElementById(elId);
  if (!el) return;
  el.innerHTML = `<div class="cave-merch-strip-head"><span>Official Bear Merch</span><a href="https://feedthebear.printful.me/" target="_blank" rel="noopener noreferrer">View all</a></div><div class="cave-merch-strip-row">${PRINTFUL_MERCH.map(m =>
    `<a class="cave-merch-mini" href="${m.href}" target="_blank" rel="noopener noreferrer"><img src="/assets/merch/${m.photo}" alt="${escHtml(m.title)}" loading="lazy" /><span class="cave-merch-mini-text"><b>${escHtml(m.title)}</b><span>${escHtml(m.price)}</span></span></a>`
  ).join('')}</div>`;
}

const _caveLiveFxState = new WeakMap();
function _bindCaveParallax (host, targetImg) {
  if (!host || !targetImg || host.dataset.parallaxBound) return;
  host.dataset.parallaxBound = '1';
  host.addEventListener('pointermove', e => {
    if (typeof prefersReducedMotion === 'function' && prefersReducedMotion()) return;
    if (host.querySelector('.cave3d-canvas')) return;
    const r = host.getBoundingClientRect();
    if (!r.width || !r.height) return;
    const nx = ((e.clientX - r.left) / r.width - 0.5) * 2;
    const ny = ((e.clientY - r.top) / r.height - 0.5) * 2;
    targetImg.style.transform = `scale(1.06) rotateY(${(nx * 2.8).toFixed(2)}deg) rotateX(${(-ny * 2.2).toFixed(2)}deg) translate3d(${(-nx * 6).toFixed(1)}px, ${(-ny * 4).toFixed(1)}px, 0)`;
  });
  host.addEventListener('pointerleave', () => {
    targetImg.style.transform = '';
  });
}

function _syncCaveLiveFx (canvas, themeId) {
  if (!canvas) return;
  const reduced = typeof prefersReducedMotion === 'function' && prefersReducedMotion();
  let st = _caveLiveFxState.get(canvas);
  if (reduced) {
    if (st && st.raf) cancelAnimationFrame(st.raf);
    _caveLiveFxState.delete(canvas);
    const ctx = canvas.getContext('2d');
    if (ctx) ctx.clearRect(0, 0, canvas.width, canvas.height);
    return;
  }
  const kind = (themeId === 'christmas' || themeId === 'winter') ? 'snow'
    : (themeId === 'forest' || themeId === 'jungle' || themeId === 'elf') ? 'fireflies'
    : (themeId === 'cosmic' || themeId === 'witchy' || themeId === 'neon' || themeId === 'grotto') ? 'stars'
    : 'embers';
  if (st && st.kind === kind) return;
  if (st && st.raf) cancelAnimationFrame(st.raf);

  const count = kind === 'snow' ? 26 : 18;
  const pts = Array.from({ length: count }, () => ({
    x: Math.random(),
    y: Math.random(),
    r: kind === 'snow' ? (1.2 + Math.random() * 2.0) : (1.1 + Math.random() * 1.9),
    vx: (Math.random() - 0.5) * 0.04,
    vy: kind === 'snow' ? (0.08 + Math.random() * 0.12) : kind === 'embers' ? -(0.07 + Math.random() * 0.11) : (Math.random() - 0.5) * 0.03,
    phase: Math.random() * Math.PI * 2,
  }));
  st = { kind, pts, raf: 0, last: performance.now() };
  _caveLiveFxState.set(canvas, st);

  const draw = now => {
    if (_caveLiveFxState.get(canvas) !== st) return;
    if (!canvas.isConnected) { st.raf = 0; return; }
    const dt = Math.min((now - st.last) * 0.001, 0.05);
    st.last = now;
    const w = canvas.clientWidth || 320;
    const h = canvas.clientHeight || 180;
    if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
    const ctx = canvas.getContext('2d');
    if (ctx) {
      ctx.clearRect(0, 0, w, h);
      const t = now * 0.001;
      for (const p of st.pts) {
        p.x += (p.vx + Math.sin(t * 1.3 + p.phase) * 0.015) * dt;
        p.y += p.vy * dt;
        if (p.y < -0.05) p.y = 1.05;
        if (p.y > 1.05) p.y = -0.05;
        if (p.x < -0.05) p.x = 1.05;
        if (p.x > 1.05) p.x = -0.05;
        const alpha = kind === 'snow' ? 0.62 : (0.35 + 0.45 * (0.5 + 0.5 * Math.sin(t * 2.4 + p.phase)));
        ctx.fillStyle = kind === 'snow' ? `rgba(235, 246, 255, ${alpha})`
          : kind === 'fireflies' ? `rgba(195, 255, 115, ${alpha})`
          : kind === 'stars' ? `rgba(175, 205, 255, ${alpha})`
          : `rgba(255, 172, 72, ${alpha})`;
        ctx.beginPath();
        ctx.arc(p.x * w, p.y * h, p.r, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    st.raf = requestAnimationFrame(draw);
  };
  st.raf = requestAnimationFrame(draw);
}

let _lastCave3dSig = '';
function renderMyCaveHome () {
  const card = document.getElementById('my-cave-home');
  if (!card) return;
  const pts = cavePoints();
  const cave = getCave();
  const theme = caveThemeInfo(cave.theme) || {};
  const img = document.getElementById('my-cave-home-img');
  if (img && theme.photo) { img.src = '/assets/caves/' + theme.photo; img.alt = (theme.label || 'My cave'); }
  const media = document.querySelector('#my-cave-home-card .my-cave-home-media');
  if (media && img) _bindCaveParallax(media, img);
  const video = document.getElementById('my-cave-home-video');
  if (video) {
    const reduced = typeof prefersReducedMotion === 'function' && prefersReducedMotion();
    const liveFile = CAVE_LIVE_VIDEOS[cave.theme] || '';
    const live = !!liveFile && !reduced;
    video.classList.toggle('hidden', !live);
    if (live) {
      const targetSrc = '/assets/caves/' + liveFile;
      if (video.getAttribute('src') !== targetSrc) {
        if (theme.photo) video.poster = '/assets/caves/' + theme.photo;
        video.src = targetSrc;
      }
      video.play?.().catch(() => {});
    } else {
      video.pause?.();
    }
  }
  _syncCaveLiveFx(document.getElementById('my-cave-home-fx'), cave.theme);
  const decorEl = document.getElementById('my-cave-home-decor');
  if (decorEl) decorEl.innerHTML = _caveDecorOverlayHtml(cave);
  const title = document.getElementById('my-cave-home-title');
  if (title) title.textContent = caveDisplayName(cave);
  const streak = caveStreakInfo().streak;
  const next = nextCaveUnlock();
  const meta = document.getElementById('my-cave-home-meta');
  if (meta) {
    const eq = _caveEquippedSummary(cave);
    meta.textContent = `${pts.balance} points to spend${streak > 0 ? ` · ${streak}-day streak` : ''}${next ? ` · ${next.points - pts.lifetime} more to ${next.label}` : ' · every decoration unlocked'}${eq ? ` · ${eq}` : ''}`;
  }
  const sig = JSON.stringify({ t: cave.theme, d: cave.decor, f: cave.furniture });
  if (media && media.querySelector('.cave3d-canvas') && sig !== _lastCave3dSig && window.Cave3D && typeof window.Cave3D.mount === 'function') {
    window.Cave3D.mount(media, { theme: cave.theme, decor: cave.decor, furniture: cave.furniture });
  }
  _lastCave3dSig = sig;
  _renderMerchStrip('my-cave-merch-strip');
  renderVisitBadges();
  card.classList.remove('hidden');
}
window.renderMyCaveHome = renderMyCaveHome;

/* ── Home Hero ────────────────────────────────────────────────
   The band at the very top of Home: the signed-in bear's own cave
   scene, with the cave name and points over it in the cave page's
   caption style. The Christmas cave carries the animated bear loop
   (the v219 cave-page pattern: video over the still, the still is
   the poster and the fallback). Reduced motion keeps the still. */
const CAVE_LIVE_VIDEOS = {
  christmas: 'scene-christmas-bear-live.mp4',
};
let _heroVideoObs = null;
function renderHomeHero () {
  const hero = document.getElementById('home-hero');
  if (!hero) return;
  const cave = getCave();
  const theme = caveThemeInfo(cave.theme) || {};
  const img = document.getElementById('home-hero-img');
  if (img && theme.photo) img.src = '/assets/caves/' + theme.photo;
  if (img) _bindCaveParallax(hero, img);
  hero.dataset.caveTheme = cave.theme || 'cozy';
  _syncCaveLiveFx(document.getElementById('home-hero-fx'), cave.theme);
  const heroDecor = document.getElementById('home-hero-decor');
  if (heroDecor) heroDecor.innerHTML = _caveDecorOverlayHtml(cave);
  const nameEl = document.getElementById('home-hero-name');
  if (nameEl) nameEl.textContent = caveDisplayName(cave);
  const ptsEl = document.getElementById('home-hero-points');
  if (ptsEl) ptsEl.textContent = `${cavePoints().total} cave points`;
  const video = document.getElementById('home-hero-video');
  if (video) {
    const reduced = typeof prefersReducedMotion === 'function' && prefersReducedMotion();
    const liveFile = CAVE_LIVE_VIDEOS[cave.theme] || '';
    const live = !!liveFile && !reduced;
    video.classList.toggle('hidden', !live);
    if (live) {
      const targetSrc = '/assets/caves/' + liveFile;
      if (video.getAttribute('src') !== targetSrc) {
        if (theme.photo) video.poster = '/assets/caves/' + theme.photo;
        video.src = targetSrc;
      }
      if (!_heroVideoObs && typeof IntersectionObserver === 'function') {
        _heroVideoObs = new IntersectionObserver(entries => entries.forEach(e => {
          if (e.isIntersecting) video.play?.().catch(() => {});
          else video.pause?.();
        }), { threshold: 0.05 });
        _heroVideoObs.observe(hero);
      }
      video.play?.().catch(() => {});
    } else {
      video.pause?.();
    }
  }
}
window.renderHomeHero = renderHomeHero;

function closeFoodieFriends () {
  document.getElementById('friends-overlay').classList.add('hidden');
  maybeHideOverlay();
}

// ── Cave Shop ────────────────────────────────────────────────
// Spend the points you earn using the app on new caves and decor.
// Points items show their price; Grizzly items show the Grizzly badge
// and open the usual upgrade pitch (Stripe web checkout, never an
// in-app purchase). Owned items show "Owned" and a Use button that
// equips them straight into your cave.
let _shopPreview = null;
let _shopTab = 'all';

function renderCaveShopPreview () {
  const img = document.getElementById('cave-shop-preview-img');
  const badge = document.getElementById('cave-shop-preview-badge');
  const title = document.getElementById('cave-shop-preview-title');
  const reset = document.getElementById('cave-shop-preview-reset');
  if (!img || !badge || !title || !reset) return;
  const cave = getCave();
  const activeTheme = caveThemeInfo(cave.theme) || { label: 'Cozy Cave', photo: 'scene-cozy-3d.jpg' };
  let item = activeTheme;
  let isPreview = false;
  if (_shopPreview) {
    if (_shopPreview.kind === 'room') {
      const candidate = caveRoomInfo(_shopPreview.id);
      if (candidate && candidate.photo) { item = candidate; isPreview = true; }
    } else if (_shopPreview.kind === 'theme') {
      const candidate = caveThemeInfo(_shopPreview.id);
      if (candidate && candidate.photo) { item = candidate; isPreview = true; }
    } else {
      const candidate = _shopPreview.kind === 'furniture' ? caveFurnitureInfo(_shopPreview.id) : caveDecorInfo(_shopPreview.id);
      if (candidate) {
        item = { ...activeTheme, label: candidate.label };
        isPreview = true;
      }
    }
  }
  img.src = '/assets/caves/' + (item.photo || 'scene-cozy-3d.jpg');
  img.alt = item.label || 'Cave preview';
  img.style.filter = item.filter || '';
  badge.textContent = isPreview ? 'Previewing' : 'Your Cave';
  badge.classList.toggle('is-preview', isPreview);
  title.textContent = item.label || 'Cozy Cave';
  reset.classList.toggle('hidden', !isPreview);
  const decorEl = document.getElementById('cave-shop-preview-decor');
  if (decorEl) {
    const previewCave = (_shopPreview && _shopPreview.kind === 'decor')
      ? { ...cave, decor: [...new Set([...(cave.decor || []), _shopPreview.id])] }
      : (_shopPreview && _shopPreview.kind === 'furniture')
        ? { ...cave, furniture: [...new Set([...(cave.furniture || []), _shopPreview.id])] }
        : cave;
    decorEl.innerHTML = (_shopPreview && _shopPreview.kind === 'room') ? '' : _caveDecorOverlayHtml(previewCave);
  }
}

function _applyCaveShopTab () {
  const overlay = document.getElementById('cave-shop-overlay');
  if (!overlay) return;
  overlay.querySelectorAll('.cave-shop-tab').forEach(btn => {
    const on = btn.dataset.shopTab === _shopTab;
    btn.classList.toggle('active', on);
    btn.setAttribute('aria-selected', on ? 'true' : 'false');
  });
  overlay.querySelectorAll('.cave-shop-section[data-shop-cat]').forEach(sec => {
    const show = _shopTab === 'all' || sec.dataset.shopCat === _shopTab;
    sec.classList.toggle('hidden', !show);
  });
}

function renderCaveShop () {
  const overlay = document.getElementById('cave-shop-overlay');
  if (!overlay) return;
  const balanceEl = document.getElementById('cave-shop-balance');
  const merchGrid = document.getElementById('cave-shop-merch');
  const themeGrid = document.getElementById('cave-shop-themes');
  const decorGrid = document.getElementById('cave-shop-decor');
  const furnGrid = document.getElementById('cave-shop-furniture');
  const roomGrid = document.getElementById('cave-shop-rooms');
  const luxRoomGrid = document.getElementById('cave-shop-luxury-rooms');
  const luxDecorGrid = document.getElementById('cave-shop-luxury-decor');
  const pantryGrid = document.getElementById('cave-shop-pantry');
  const mysteryGrid = document.getElementById('cave-shop-mystery');
  if (!themeGrid || !decorGrid || !furnGrid || !roomGrid || !luxRoomGrid || !luxDecorGrid || !pantryGrid || !mysteryGrid) return;
  const pts = cavePoints();
  const cave = getCave();
  renderCaveShopPreview();
  _applyCaveShopTab();
  if (merchGrid) {
    merchGrid.innerHTML = PRINTFUL_MERCH.map(m =>
      `<article class="cave-shop-item cave-shop-merch-product">
        <img src="/assets/merch/${m.photo}" alt="${escHtml(m.title)}" loading="lazy" />
        <div class="cave-shop-item-body"><b>${escHtml(m.title)}</b>
        <span class="cave-shop-rarity rarity-rare">Printful Store</span>
        <span class="cave-shop-price">${escHtml(m.price)}</span></div>
        <div class="cave-shop-card-actions"><a class="btn-sm btn-primary" href="${m.href}" target="_blank" rel="noopener noreferrer">Shop Now</a></div>
      </article>`
    ).join('');
  }
  if (balanceEl) {
    balanceEl.innerHTML = `<b>${pts.balance} points to spend</b><span>${pts.lifetime} earned all time · ${pts.spent} spent</span>`
      + `<span class="cave-shop-earn">Save a spot +${CAVE_POINTS.spot} · Rate a dish +${CAVE_POINTS.dish} · Log a visit +${CAVE_POINTS.visit} · Share a list +${CAVE_POINTS.list} · Daily visit +${CAVE_STREAK_REWARDS[0]} to +${CAVE_STREAK_REWARDS[6]} (streak) · Food fight win +${CAVE_FUN_AWARDS.fightWin} · Daily challenge +${CAVE_FUN_AWARDS.challenge}</span>`;
  }
  const card = (kind, id, item) => {
    const owned = caveShopOwns(kind, id);
    const isTheme = kind === 'theme';
    const isFurniture = kind === 'furniture';
    const isRoom = kind === 'room';
    // Rooms are never "in" the cave the way a theme or a piece is — they
    // are extra spaces you walk into from the room tabs.
    const active = isTheme ? cave.theme === id : isRoom ? false : isFurniture ? cave.furniture.includes(id) : cave.decor.includes(id);
    const imgStyle = item.filter ? ` style="filter:${item.filter}"` : '';
    const price = item.grizzly ? 'Grizzly' : `${item.price} pts`;
    const seasonal = item.seasonal ? `<span class="cave-shop-limited">Limited time · ${escHtml(caveSeasonalWindowLabel(item))}</span>` : '';
    const max = isFurniture ? CAVE_MAX_FURNITURE : CAVE_MAX_DECOR;
    const count = isFurniture ? cave.furniture.length : cave.decor.length;
    const full = !isTheme && !isRoom && !active && count >= max;
    const canPreview = true;
    const isPreviewing = canPreview && _shopPreview && _shopPreview.kind === kind && _shopPreview.id === id;
    let progress = '';
    if (!owned && !item.grizzly && item.price > 0 && pts.balance < item.price) {
      const pct = Math.min(100, Math.round((pts.balance / item.price) * 100));
      progress = `<div class="cave-shop-progress" aria-label="${pts.balance} of ${item.price} points"><div class="cave-shop-progress-bar"><span style="width:${pct}%"></span></div><span class="cave-shop-progress-text">${pts.balance} / ${item.price} pts</span></div>`;
    }
    let action;
    if (owned && active) action = `<button type="button" class="btn-sm btn-secondary" disabled>Equipped</button>`;
    else if (owned && full) action = `<button type="button" class="btn-sm btn-secondary" disabled>Cave full (${max} max)</button>`;
    else if (owned && isRoom) action = `<button type="button" class="btn-sm btn-primary" data-shop-view="room:${id}">View it</button>`;
    else if (owned) action = `<button type="button" class="btn-sm btn-primary" data-shop-use="${kind}:${id}">Use it</button>`;
    else if (item.grizzly) action = `<button type="button" class="btn-sm btn-orange" data-shop-grizzly="${kind}:${id}">Grizzly</button>`;
    else if (pts.balance >= item.price) action = `<button type="button" class="btn-sm btn-primary" data-shop-buy="${kind}:${id}">Buy · ${item.price} pts</button>`;
    else action = `<button type="button" class="btn-sm btn-secondary" disabled>Need ${item.price - pts.balance} more</button>`;
    const previewBtn = canPreview ? `<button type="button" class="btn-sm cave-shop-preview-btn${isPreviewing ? ' active' : ''}" data-shop-preview="${kind}:${id}">${isPreviewing ? 'Previewing' : 'Preview'}</button>` : '';
    const isHero = !!(item.seasonal || item.luxury);
    return `<article class="cave-shop-item${owned ? ' owned' : ''}${item.grizzly ? ' grizzly-item' : ''}${item.luxury ? ' luxury-item' : ''}${isHero ? ' hero-item' : ''}">
      <img src="/assets/caves/${item.photo}" alt="${escHtml(item.label)}" loading="lazy"${imgStyle} onerror="this.style.display='none'" />
      <div class="cave-shop-item-body"><b>${escHtml(item.label)}</b>
      <span class="cave-shop-rarity rarity-${String(item.rarity || '').toLowerCase()}">${escHtml(item.rarity)}</span>${seasonal}${item.luxury ? '<span class="cave-shop-luxury">Luxury</span>' : ''}
      <span class="cave-shop-price">${price}</span>${progress}</div><div class="cave-shop-card-actions">${previewBtn}${action}</div></article>`;
  };
  // Pantry cards: each food costs 5 points and adds one to the pantry.
  const pantryCard = (id, item) => {
    const count = pantryCount(id);
    const action = pts.balance >= PANTRY_PRICE
      ? `<button type="button" class="btn-sm btn-primary" data-pantry-buy="${id}">Buy · ${PANTRY_PRICE} pts</button>`
      : `<button type="button" class="btn-sm btn-secondary" disabled>Need ${PANTRY_PRICE - pts.balance} more</button>`;
    return `<article class="cave-shop-item${count > 0 ? ' owned' : ''}">
      <img src="/${item.photo}" alt="${escHtml(item.label)}" loading="lazy" onerror="this.style.display='none'" />
      <div class="cave-shop-item-body"><b>${escHtml(item.label)}</b>
      <span class="cave-shop-rarity rarity-common">Pantry</span>
      <span class="cave-shop-price">${count > 0 ? `In pantry: ${count}` : `${PANTRY_PRICE} pts each`}</span></div>${action}</article>`;
  };
  // Seasonal caves only show inside their window — except ones you already
  // own, which stay visible so you can keep using them after it closes.
  themeGrid.innerHTML = Object.entries(CAVE_SHOP_THEMES)
    .filter(([id, t]) => caveSeasonalAvailable(t) || caveShopOwns('theme', id))
    .map(([id, t]) => card('theme', id, t)).join('');
  decorGrid.innerHTML = Object.entries(CAVE_SHOP_DECOR).filter(([, d]) => !d.luxury).map(([id, d]) => card('decor', id, d)).join('');
  // Luxury rooms and decorations live in their own sections so the big
  // prices read as aspirational, not as a mistake.
  luxDecorGrid.innerHTML = Object.entries(CAVE_SHOP_DECOR).filter(([, d]) => d.luxury).map(([id, d]) => card('decor', id, d)).join('');
  furnGrid.innerHTML = Object.entries(CAVE_SHOP_FURNITURE).map(([id, f]) => card('furniture', id, f)).join('');
  roomGrid.innerHTML = Object.entries(CAVE_SHOP_ROOMS).filter(([, r]) => !r.luxury).map(([id, r]) => card('room', id, r)).join('');
  luxRoomGrid.innerHTML = Object.entries(CAVE_SHOP_ROOMS).filter(([, r]) => r.luxury).map(([id, r]) => card('room', id, r)).join('');
  pantryGrid.innerHTML = Object.entries(CAVE_PANTRY).map(([id, p]) => pantryCard(id, p)).join('');
  // Mystery Box: the recurring sink — 100 points for a random decor
  // piece you don't own yet. When there's nothing left to win, it says so.
  const pool = mysteryBoxPool();
  mysteryGrid.innerHTML = `<article class="cave-shop-item mystery-box-item">
    <img src="/assets/caves/decor-crystal.jpg" alt="Mystery Box" loading="lazy" onerror="this.style.display='none'" />
    <div class="cave-shop-item-body"><b>Mystery Box</b>
    <span class="cave-shop-rarity rarity-epic">Weekly surprise</span>
    <span class="cave-shop-price">${pool.length ? 'A random decor piece you don\'t own yet' : 'You own every decor piece'}</span></div>
    ${!pool.length
      ? '<button type="button" class="btn-sm btn-secondary" disabled>All yours</button>'
      : pts.balance >= MYSTERY_BOX_PRICE
        ? `<button type="button" class="btn-sm btn-primary" data-mystery-buy>Open · ${MYSTERY_BOX_PRICE} pts</button>`
        : `<button type="button" class="btn-sm btn-secondary" disabled>Need ${MYSTERY_BOX_PRICE - pts.balance} more</button>`}</article>`;
}
function openCaveShop () {
  const overlay = document.getElementById('cave-shop-overlay');
  if (!overlay) return;
  renderCaveShop();
  overlay.classList.remove('hidden');
  document.body.classList.add('overlay-open');
}
function closeCaveShop () {
  _shopPreview = null;
  document.getElementById('cave-shop-overlay')?.classList.add('hidden');
  if (typeof maybeHideOverlay === 'function') maybeHideOverlay();
}
window.openCaveShop = openCaveShop;
window.closeCaveShop = closeCaveShop;
// Shop clicks are delegated on the overlay so a re-render never loses them.
document.addEventListener('click', e => {
  const tab = e.target.closest('[data-shop-tab]');
  if (tab) {
    _shopTab = tab.dataset.shopTab || 'all';
    _applyCaveShopTab();
    return;
  }
  const _mountShop3D = () => {
    const frame = document.querySelector('#cave-shop-preview-stage .cave-shop-preview-frame');
    const btn = document.getElementById('cave-shop-preview-3d');
    if (!frame || !btn || !window.Cave3D || typeof window.Cave3D.mount !== 'function') return;
    const cave = getCave();
    const theme = (_shopPreview && _shopPreview.kind === 'theme') ? _shopPreview.id : cave.theme;
    const decor = (_shopPreview && _shopPreview.kind === 'decor') ? [...new Set([...(cave.decor || []), _shopPreview.id])] : cave.decor;
    const furniture = (_shopPreview && _shopPreview.kind === 'furniture') ? [...new Set([...(cave.furniture || []), _shopPreview.id])] : cave.furniture;
    btn.textContent = 'Loading 3D…';
    window.Cave3D.mount(frame, { theme, decor, furniture }).then(ok => {
      btn.textContent = ok ? '2D View' : 'View 3D';
    });
  };
  const preview = e.target.closest('[data-shop-preview]');
  if (preview) {
    const [kind, id] = preview.dataset.shopPreview.split(':');
    _shopPreview = (_shopPreview && _shopPreview.kind === kind && _shopPreview.id === id) ? null : { kind, id };
    const had3d = !!document.querySelector('#cave-shop-preview-stage .cave3d-canvas');
    renderCaveShop();
    if (had3d) _mountShop3D();
    document.getElementById('cave-shop-preview-stage')?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    return;
  }
  if (e.target.closest('#cave-shop-preview-3d')) {
    const frame = document.querySelector('#cave-shop-preview-stage .cave-shop-preview-frame');
    const btn = document.getElementById('cave-shop-preview-3d');
    if (!frame || !btn) return;
    const existing = frame.querySelector('.cave3d-canvas');
    if (existing) {
      if (window.Cave3D && typeof window.Cave3D.unmount === 'function') window.Cave3D.unmount(frame);
      else existing.remove();
      btn.textContent = 'View 3D';
    } else {
      _mountShop3D();
    }
    return;
  }
  if (e.target.closest('#my-cave-home-3d-btn')) {
    const media = document.querySelector('#my-cave-home-card .my-cave-home-media');
    const btn = document.getElementById('my-cave-home-3d-btn');
    const homeSec = document.getElementById('my-cave-home');
    if (!media || !btn) return;
    const existing = media.querySelector('.cave3d-canvas');
    if (existing) {
      if (window.Cave3D && typeof window.Cave3D.unmount === 'function') window.Cave3D.unmount(media);
      else existing.remove();
      btn.textContent = 'View 3D';
      if (homeSec) homeSec.classList.remove('cave-3d-open');
    } else if (window.Cave3D && typeof window.Cave3D.mount === 'function') {
      const cave = getCave();
      btn.textContent = 'Loading 3D…';
      window.Cave3D.mount(media, { theme: cave.theme, decor: cave.decor, furniture: cave.furniture }).then(ok => {
        btn.textContent = ok ? '2D View' : 'View 3D';
        if (homeSec) homeSec.classList.toggle('cave-3d-open', !!ok);
      });
    }
    return;
  }
  if (e.target.closest('#my-cave-home-feed-btn')) {
    const media = document.querySelector('#my-cave-home-card .my-cave-home-media');
    const btn = document.getElementById('my-cave-home-3d-btn');
    const homeSec = document.getElementById('my-cave-home');
    const food = document.getElementById('my-cave-home-food')?.value || 'cheeseburger';
    if (!media || !window.Cave3D) return;
    if (media.querySelector('.cave3d-canvas')) {
      if (typeof window.Cave3D.feed === 'function') window.Cave3D.feed(media, food);
    } else if (typeof window.Cave3D.mount === 'function') {
      const cave = getCave();
      if (btn) btn.textContent = 'Loading 3D…';
      window.Cave3D.mount(media, { theme: cave.theme, decor: cave.decor, furniture: cave.furniture }).then(ok => {
        if (btn) btn.textContent = ok ? '2D View' : 'View 3D';
        if (homeSec) homeSec.classList.toggle('cave-3d-open', !!ok);
        if (ok && typeof window.Cave3D.feed === 'function') window.Cave3D.feed(media, food);
      });
    }
    return;
  }
  const moodBtn = e.target.closest('[data-bear-mood]');
  if (moodBtn) {
    const media = document.querySelector('#my-cave-home-card .my-cave-home-media');
    const btn = document.getElementById('my-cave-home-3d-btn');
    const mood = moodBtn.dataset.bearMood;
    if (!media || !window.Cave3D || !mood) return;
    if (media.querySelector('.cave3d-canvas')) {
      if (typeof window.Cave3D.mood === 'function') window.Cave3D.mood(media, mood);
    } else if (typeof window.Cave3D.mount === 'function') {
      const cave = getCave();
      if (btn) btn.textContent = 'Loading 3D…';
      window.Cave3D.mount(media, { theme: cave.theme, decor: cave.decor, furniture: cave.furniture }).then(ok => {
        if (btn) btn.textContent = ok ? '2D View' : 'View 3D';
        if (ok && typeof window.Cave3D.mood === 'function') window.Cave3D.mood(media, mood);
      });
    }
    return;
  }
  if (e.target.closest('#cave-shop-preview-reset')) {
    _shopPreview = null;
    renderCaveShop();
    return;
  }
  const buy = e.target.closest('[data-shop-buy]');
  if (buy) {
    const [kind, id] = buy.dataset.shopBuy.split(':');
    const item = kind === 'theme' ? CAVE_SHOP_THEMES[id] : kind === 'decor' ? CAVE_SHOP_DECOR[id] : kind === 'room' ? CAVE_SHOP_ROOMS[id] : CAVE_SHOP_FURNITURE[id];
    const res = buyCaveShopItem(kind, id);
    if (res.ok) {
      showToast('It\'s yours!', kind === 'room' ? `${item.label} is in your cave now. Tap View it to walk in.` : `${item.label} is in your cave collection. Tap Use it to put it in your cave.`, 'success');
    } else if (res.reason === 'points') {
      showToast('Not enough points yet', `You need ${res.need} more points for ${item.label}. Save a spot or come back tomorrow for your daily bonus.`, 'info');
    } else if (res.reason === 'seasonal') {
      showToast('That cave has gone', `${item.label} was only here for a limited time (${caveSeasonalWindowLabel(item)}). Watch the shop for the next one.`, 'info');
    } else if (res.reason === 'owned') {
      showToast('Already yours', `${item.label} is already in your collection.`, 'info');
    }
    renderCaveShop();
    if (typeof renderCaveSetup === 'function') renderCaveSetup();
    return;
  }
  const use = e.target.closest('[data-shop-use]');
  if (use) {
    const [kind, id] = use.dataset.shopUse.split(':');
    const item = kind === 'theme' ? CAVE_SHOP_THEMES[id] : kind === 'decor' ? CAVE_SHOP_DECOR[id] : kind === 'room' ? CAVE_SHOP_ROOMS[id] : CAVE_SHOP_FURNITURE[id];
    if (equipCaveShopItem(kind, id)) {
      _shopPreview = null;
      showToast('In your cave!', `${item.label} is now in your cave.`, 'success');
    } else {
      showToast('Your cave is full', kind === 'furniture' ? 'Remove a piece of furniture from your cave first, then come back.' : 'Remove a decoration from your cave first, then come back.', 'info');
    }
    renderCaveShop();
    if (typeof renderCaveSetup === 'function') renderCaveSetup();
    if (typeof renderMyCaveHome === 'function') renderMyCaveHome();
    if (typeof renderHomeHero === 'function') renderHomeHero();
    return;
  }
  // A room you own: walk straight into it from the shop.
  const view = e.target.closest('[data-shop-view]');
  if (view) {
    const [kind, id] = view.dataset.shopView.split(':');
    if (kind === 'room' && caveShopOwns('room', id)) {
      closeCaveShop();
      viewCaveRoom(id);
    }
    return;
  }
  const pantryBuy = e.target.closest('[data-pantry-buy]');
  if (pantryBuy) {
    const id = pantryBuy.dataset.pantryBuy;
    const item = CAVE_PANTRY[id];
    const res = buyPantryItem(id);
    if (res.ok) showToast('Added to your pantry', `${item.label} is in your pantry (${res.count}). Throw it in a food fight!`, 'success');
    else if (res.reason === 'points') showToast('Not enough points yet', `You need ${res.need} more points for ${item.label}. Save a spot or come back tomorrow for your daily bonus.`, 'info');
    renderCaveShop();
    return;
  }
  const mysteryBuy = e.target.closest('[data-mystery-buy]');
  if (mysteryBuy) {
    const res = buyMysteryBox();
    if (res.ok) showToast('Mystery Box!', `You got the ${res.label}. Tap Use it in Decorations to put it in your cave.`, 'success');
    else if (res.reason === 'points') showToast('Not enough points yet', `You need ${res.need} more points for a Mystery Box. Save a spot or come back tomorrow for your daily bonus.`, 'info');
    else if (res.reason === 'allowned') showToast('You own them all', 'There is no decor left to win — new pieces land in the shop soon.', 'info');
    renderCaveShop();
    if (typeof renderCaveSetup === 'function') renderCaveSetup();
    return;
  }
  const grz = e.target.closest('[data-shop-grizzly]');
  if (grz) {
    if (typeof showGrizzlyUpsell === 'function') showGrizzlyUpsell('cave-shop');
  }
  if (e.target.closest('#cave-shop-close-btn')) closeCaveShop();
});

function closeFoodieFriends () {
  document.getElementById('friends-overlay').classList.add('hidden');
  maybeHideOverlay();
}

function loadFriendProfile () {
  const rawInput = document.getElementById('friends-link-input').value.trim();
  if (!rawInput) { showToast('Paste a link', 'Paste your friend\'s profile link first.', 'error'); return; }
  
  try {
    renderFriendComparison(decodeProfileLink(rawInput));
  } catch(_) {
    showToast('Invalid link', 'Could not read that profile link. Ask your friend to reshare.', 'error');
  }
}

function renderFriendComparison (friendData) {
  const myTop  = [...state.restaurants].filter(r => r.myRating > 0).sort((a,b) => b.myRating - a.myRating).slice(0,10);
  const myNames = new Set(myTop.map(r => normalizeName(r.name)));
  const friendNames = new Set(friendData.picks.map(p => normalizeName(p.n)));

  // Find overlap by normalised name
  const overlap = friendData.picks.filter(p => myNames.has(normalizeName(p.n)));
  const onlyFriend = friendData.picks.filter(p => !myNames.has(normalizeName(p.n)));

  // Shared cuisines
  const myCuisines = new Set(myTop.map(r => (r.cuisine||'').toLowerCase()));
  const friendCuisines = new Set(friendData.picks.map(p => (p.c||'').toLowerCase()));
  const sharedCuisines = [...myCuisines].filter(c => c && friendCuisines.has(c));

  const who = friendData.u || 'Your friend';
  let html = `<div class="friends-result">
    <div class="friend-follow-row"><strong>${escHtml(who)}</strong>
      <button type="button" class="btn-sm btn-orange friend-follow-btn">${isFollowing(friendData) ? 'Update' : 'Follow'}</button></div>`;

  const orders = friendData.picks.filter(p => p.g?.length);
  if (orders.length) {
    html += `<div class="friends-section-title">Their go-to orders</div>`;
    html += orders.slice(0, 6).map(p => `<div class="friends-overlap-item"><strong>${escHtml(p.n)}</strong>: get the ${p.g.map(escHtml).join(', ')}${p.s?.length ? ` · skip the ${p.s.map(escHtml).join(', ')}` : ''}</div>`).join('');
  }
  const myCraves = new Set();
  state.restaurants.forEach(r => dishesOf(r).forEach(d => { if (d.verdict === 'want') myCraves.add(dishKey(d.name)); }));
  const bothCrave = (friendData.w || []).filter(x => myCraves.has(dishKey(x.d)));
  if (bothCrave.length) {
    html += `<div class="friends-section-title">You both want to try</div>`;
    html += bothCrave.map(x => `<div class="friends-overlap-item">${escHtml(x.d)}${x.at ? ` · ${escHtml(x.at)}` : ''}</div>`).join('');
  } else if ((friendData.w || []).length) {
    html += `<div class="friends-section-title">On their Crave List</div>`;
    html += friendData.w.slice(0, 5).map(x => `<div class="friends-overlap-item">${escHtml(x.d)}${x.at ? ` · ${escHtml(x.at)}` : ''}</div>`).join('');
  }

  // Overlap section
  if (overlap.length) {
    html += `<div class="friends-overlap">
      <div class="friends-overlap-title">❤ You both love these (${overlap.length})</div>
      ${overlap.map(p => `<div class="friends-overlap-item">${cuisineEmoji(p.c)} ${escHtml(p.n)} · you: ${'★'.repeat(p.r)}</div>`).join('')}
    </div>`;
  } else {
    html += `<div class="friends-overlap"><div class="friends-overlap-title">Hmm, no direct overlap yet · time to branch out!</div></div>`;
  }

  // Shared cuisines
  if (sharedCuisines.length) {
    html += `<div class="friends-section-title">Shared Cuisine Love</div>`;
    html += sharedCuisines.map(c => `<div class="friends-overlap-item">${cuisineEmoji(c)} ${c.charAt(0).toUpperCase()+c.slice(1)}</div>`).join('');
  }

  // Friend's exclusive picks you haven't tried
  if (onlyFriend.length) {
    html += `<div class="friends-section-title">Their Picks You Haven't Tried (${onlyFriend.length})</div>`;
    html += onlyFriend.slice(0,6).map(p => `
      <div class="friends-pick-item">
        <span style="font-size:1.2rem">${cuisineEmoji(p.c)}</span>
        <div class="friends-pick-name">${escHtml(p.n)}<br><span style="font-size:.72rem;color:var(--text-dim)">${escHtml(p.c||'')}</span></div>
        <div class="friends-pick-stars">${'★'.repeat(p.r)}</div>
        <button class="btn-sm btn-orange" onclick="openAddModalPreFilled('${escJsArg(p.n)}','${escJsArg(p.c||'')}')">Add +</button>
      </div>`).join('');
  }
  html += '</div>';

  const resultEl = document.getElementById('friends-result');
  resultEl.innerHTML = html;
  resultEl.classList.remove('hidden');
  resultEl.querySelector('.friend-follow-btn')?.addEventListener('click', e => {
    if (followFriend(friendData)) { e.target.textContent = 'Following'; e.target.disabled = true; renderFriendsList(); }
  });
}

function openAddModalPreFilled (name, cuisine, prefill = null) {
  closeFoodieFriends();
  openAddModal();
  _pendingAddPrefill = (prefill && typeof prefill === 'object') ? { ...prefill } : null;
  setTimeout(() => {
    document.getElementById('form-name').value = name;
    if (cuisine) document.getElementById('form-cuisine').value = cuisine;
    if (_pendingAddPrefill?.address) document.getElementById('form-address').value = String(_pendingAddPrefill.address || '').trim();
    if (_pendingAddPrefill?.website) document.getElementById('form-website').value = String(_pendingAddPrefill.website || '').trim();
    if (_pendingAddPrefill?.photo) document.getElementById('form-photo').value = String(_pendingAddPrefill.photo || '').trim();
    if (_pendingAddPrefill?.quickDish) { const d = document.getElementById('form-dish'); if (d) d.value = String(_pendingAddPrefill.quickDish).slice(0, 80); }
  }, 100);
}

/* ── Usernames (api/handle.js) ───────────────────────────────
   Opt-in: you're findable only once you pick a username. Search is an exact
   match, so nobody can browse who's on the app. */
const HANDLE_RE = /^[a-z0-9_]{3,20}$/;
let _myHandle = null;
let _myHandleFor = '';

async function handleApi (method, { query = '', body = null } = {}) {
  const headers = { 'Content-Type': 'application/json', ...(typeof ftbApiHeaders === 'function' ? await ftbApiHeaders() : {}) };
  const resp = await fetch(`/api/handle${query}`, { method, headers, body: body ? JSON.stringify(body) : undefined });
  const data = await resp.json().catch(() => ({}));
  return { ok: resp.ok, status: resp.status, data };
}

// The link printed on share images: your public page when it's on, else the site.
async function myShareLink () {
  const site = 'feed-the-bear.com';
  const uid = window._ftbUid;
  const generation = _dataGeneration;
  if (!uid) return site;
  if (_myHandleFor !== uid || _myHandle === null) {
    try {
      const { ok, data } = await handleApi('GET', { query: '?mine=1' });
      if (uid !== window._ftbUid || generation !== _dataGeneration) return site;
      if (ok) {
        _myHandleFor = uid;
        _myHandle = data.handle || '';
        _myPage = { public: !!data.public, views: Number(data.views) || 0, joins: Number(data.joins) || 0, votes: Number(data.votes) || 0, earnedCents: Number(data.earnedCents) || 0, owedCents: Number(data.owedCents) || 0 };
      }
    } catch { /* offline: the site */ }
  }
  return _myHandle && _myPage?.public ? `${site}/@${_myHandle}` : site;
}
window.myShareLink = myShareLink;

// The signed-in user's own handle ('' while signed out or until
// they pick one), for surfaces like Settings that say who you are.
window.myHandle = async () => { await myShareLink(); return _myHandle || ''; };

// Your username and public page show in Friends and in Settings (Account).
async function renderMyHandle () {
  const uid = window._ftbUid;
  const generation = _dataGeneration;
  const isCurrent = () => uid === window._ftbUid && generation === _dataGeneration;
  const boxes = ['friends-handle', 'settings-handle'].map(id => document.getElementById(id)).filter(Boolean);
  if (!boxes.length) return;
  if (!window._ftbUid) {
    boxes.forEach(box => { box.innerHTML = '<div class="my-page"><strong>Sign in to pick your username</strong><span>Your username and public page belong to your account.</span></div>'; });
    return;
  }
  if (_myHandleFor !== window._ftbUid) { _myHandle = null; _myHandleFor = window._ftbUid; }
  let failed = '';
  if (_myHandle === null) {
    boxes.forEach(box => { if (!box.innerHTML.trim()) box.innerHTML = '<span class="my-handle-loading">Loading your username…</span>'; });
    try {
      const { ok, status, data } = await handleApi('GET', { query: '?mine=1' });
      if (!isCurrent()) return;
      if (!ok) throw new Error(data.error || `error ${status}`);
      _myHandle = data.handle || '';
      _myPage = { public: !!data.public, views: Number(data.views) || 0, joins: Number(data.joins) || 0, votes: Number(data.votes) || 0, earnedCents: Number(data.earnedCents) || 0, owedCents: Number(data.owedCents) || 0 };
    } catch (err) { if (!isCurrent()) return; failed = err.message || 'no connection'; }
  }
  if (!isCurrent()) return;
  boxes.forEach(box => {
    if (failed) {
      box.innerHTML = `<div class="friends-load-error">Your username didn't load (${escHtml(failed)}). <button type="button" class="link-btn my-handle-retry">Try again</button></div>`;
      box.querySelector('.my-handle-retry').onclick = () => renderMyHandle();
      return;
    }
    box.innerHTML = (_myHandle
      ? `Friends can find you as <strong>@${escHtml(_myHandle)}</strong> · <button type="button" class="link-btn friends-handle-edit">Change</button>`
      : `<button type="button" class="btn-sm btn-orange friends-handle-edit">Pick your username</button> <span class="my-handle-hint">so friends can find you and you get a page link for TikTok.</span>`)
      + myPageHtml();
    box.querySelector('.friends-handle-edit').onclick = () => editMyHandle(box);
    wireMyPage(box);
  });
}

/* ── Your public page (api/creator.js): feed-the-bear.com/@you ──
   For a TikTok or Instagram bio. Off until you turn it on. */
let _myPage = { public: false, views: 0, joins: 0, votes: 0 };
function myPageUrl () { return `https://www.feed-the-bear.com/@${_myHandle}`; }

/* ── "My Cave" header button: go to your own cave page ──
   Signed in with a live page → open your cave (/ @you).
   Signed in but no username yet, or the page is off → open the cave setup
   (pick a username, turn the page on, decorate).
   Not signed in → sign in first. */
async function openMyCave () {
  if (!window._ftbUid) {
    if (typeof openAuthModal === 'function') openAuthModal();
    return;
  }
  // Make sure the username / page state is loaded before deciding.
  if (_myHandleFor !== window._ftbUid) { _myHandle = null; _myHandleFor = window._ftbUid; }
  if (_myHandle === null) {
    try {
      const { ok, data } = await handleApi('GET', { query: '?mine=1' });
      if (ok) {
        _myHandle = data.handle || '';
        _myPage = { public: !!data.public, views: Number(data.views) || 0, joins: Number(data.joins) || 0, votes: Number(data.votes) || 0, earnedCents: Number(data.earnedCents) || 0, owedCents: Number(data.owedCents) || 0 };
      }
    } catch { /* offline: fall through to the setup, which shows the state */ }
  }
  if (!_myHandle || !_myPage?.public) {
    if (typeof openHandleSettings === 'function') openHandleSettings();
    return;
  }
  window.open(myPageUrl(), '_blank', 'noopener');
}
window.openMyCave = openMyCave;
function myPageHtml () {
  const intro = '<strong>Your public page</strong><span>Put a link in your TikTok or Instagram bio. Anyone can see your top spots and what to order, then join free and follow you. When someone who joined goes Grizzly, you get a free month.</span>';
  if (!_myHandle) return `<div class="my-page">${intro}<span class="my-page-note">Pick your username first (button above), then you can turn your page on.</span></div>`;
  if (!_myPage.public) {
    return `<div class="my-page">${intro}
      <button type="button" class="btn-sm btn-orange my-page-on">Turn on my page</button></div>`;
  }
  const n = (x, one, many) => `${x} ${x === 1 ? one : many}`;
  const votes = _myPage.votes ? ` · ❤️ ${n(_myPage.votes, 'person loves', 'people love')} your cave` : '';
  const cavePts = (typeof cavePoints === 'function' ? cavePoints().total : 0);
  const points = ` · ⭐ ${cavePts} cave point${cavePts === 1 ? '' : 's'}`;
  return `<div class="my-page is-on">
      <strong>Your public page is on</strong>
      <a class="my-page-link" href="${escHtml(myPageUrl())}" target="_blank" rel="noopener">feed-the-bear.com/@${escHtml(_myHandle)}</a>
      <span class="my-page-stats">${n(_myPage.views, 'visit', 'visits')} · ${n(_myPage.joins, 'person joined', 'people joined')}${votes}${points}</span>
      <span class="my-page-earn">${_myPage.earnedCents
        ? `💰 You've earned <b>$${(_myPage.earnedCents / 100).toFixed(2)}</b>${_myPage.owedCents ? ` ($${(_myPage.owedCents / 100).toFixed(2)} on its way)` : ''}`
        : '💰 Earn 20% of what anyone who joins from your link pays for Grizzly, for as long as they stay.'}</span>
      <div class="my-page-actions">
        <button type="button" class="btn-sm btn-orange my-page-copy">Copy link</button>
        <button type="button" class="btn-sm btn-ghost my-page-share">Share</button>
        <button type="button" class="btn-sm btn-ghost my-page-decorate">🎨 Decorate my cave</button>
        <button type="button" class="btn-sm btn-ghost my-page-off">Turn off</button>
      </div>
    </div>`;
}
function wireMyPage (box) {
  const setPublic = async on => {
    if (on) {
      if (!ensureInviteName()) return;
      // The page shows your live profile, so it needs to be published.
      startSharingLive();
      if (typeof fbPublishFriendProfile === 'function') await fbPublishFriendProfile();
    }
    const { ok, data } = await handleApi('POST', { body: { action: 'publicPage', on } });
    if (!ok) { showToast('Could not do that', data.error || 'Please try again.', 'error'); return; }
    _myPage.public = !!data.public;
    trackProductEvent(on ? 'public_page_on' : 'public_page_off');
    if (on) showToast('Your page is live', 'Copy the link and put it in your bio.', 'success');
    renderMyHandle();
  };
  box.querySelector('.my-page-on')?.addEventListener('click', () => setPublic(true));
  box.querySelector('.my-page-off')?.addEventListener('click', () => setPublic(false));
  box.querySelector('.my-page-decorate')?.addEventListener('click', () => { if (typeof openHandleSettings === 'function') openHandleSettings(); });
  box.querySelector('.my-page-copy')?.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(myPageUrl());
      // Sharing your cave is +10 cave points, once a day — the cave is
      // the thing you show off, so showing it off pays.
      const res = (typeof awardCaveFun === 'function') ? awardCaveFun(CAVE_FUN_AWARDS.caveShare, 'caveShare') : { ok: false };
      showToast('Link copied', res.ok ? 'Paste it in your TikTok or Instagram bio. +10 cave points for sharing your cave.' : 'Paste it in your TikTok or Instagram bio.', 'success');
    }
    catch { window.prompt('Copy your page link:', myPageUrl()); }
    trackProductEvent('public_page_copied');
  });
  box.querySelector('.my-page-share')?.addEventListener('click', async () => {
    trackProductEvent('public_page_shared');
    if (!navigator.share) { box.querySelector('.my-page-copy')?.click(); return; }
    try {
      await navigator.share({ title: 'My food spots', text: 'Where I eat and what to order:', url: myPageUrl() });
      const res = (typeof awardCaveFun === 'function') ? awardCaveFun(CAVE_FUN_AWARDS.caveShare, 'caveShare') : { ok: false };
      if (res.ok && typeof showToast === 'function') showToast('Shared!', '+10 cave points for sharing your cave.', 'success');
    }
    catch { /* closed the share sheet */ }
  });
}

function editMyHandle (box = document.getElementById('friends-handle')) {
  box.innerHTML = `<form class="friends-find-row friends-handle-form">
      <input class="form-input" placeholder="your_name" value="${escHtml(_myHandle || '')}" maxlength="20" autocomplete="off" autocapitalize="none" spellcheck="false" aria-label="Your username" />
      <button type="submit" class="btn-sm btn-orange">Save</button>
    </form><div class="friends-handle-msg"></div>`;
  const input = box.querySelector('input');
  input.focus();
  box.querySelector('form').onsubmit = async e => {
    e.preventDefault();
    const handle = input.value.trim().replace(/^@/, '').toLowerCase();
    const msg = box.querySelector('.friends-handle-msg');
    if (!HANDLE_RE.test(handle)) { msg.textContent = 'Use 3 to 20 letters, numbers or _.'; return; }
    if (!ensureInviteName()) return;
    // Your username points at your live profile, so followers get your picks.
    startSharingLive();
    const me = (typeof loadUserProfile === 'function' && loadUserProfile()) || {};
    const { ok, data } = await handleApi('POST', { body: { action: 'claim', handle, id: getProfileShareId(), name: me.name || '' } });
    if (!ok) { msg.textContent = data.error || 'Could not save that. Please try again.'; return; }
    _myHandle = data.handle;
    trackProductEvent('username_claimed');
    showToast('Username saved', `Friends can find you as @${_myHandle}.`, 'success');
    renderMyHandle();
  };
}

async function findFriendByHandle (raw) {
  const box = document.getElementById('friends-find-result');
  const handle = String(raw || '').trim().replace(/^@/, '').toLowerCase();
  if (!box) return;
  if (!HANDLE_RE.test(handle)) { box.textContent = 'Usernames are 3 to 20 letters, numbers or _.'; return; }
  box.textContent = 'Looking…';
  const { ok, data } = await handleApi('GET', { query: `?q=${encodeURIComponent(handle)}` });
  if (!ok) { box.textContent = data.error || 'Could not look that up right now.'; return; }
  if (!data.found) { box.textContent = data.self ? "That's you!" : `No one is using @${handle} yet. Check the spelling, or send them your QR code.`; return; }
  const friend = { id: data.id, u: data.u, picks: [], w: [] };
  const already = isFollowing(friend);
  box.innerHTML = `<div class="friends-find-hit"><strong>${escHtml(data.u)}</strong> <span>@${escHtml(handle)}</span>
    <button type="button" class="btn-sm btn-primary friends-find-follow"${already ? ' disabled' : ''}>${already ? 'Following' : 'Follow'}</button></div>`;
  box.querySelector('.friends-find-follow').onclick = e => {
    if (followFriend(friend)) {
      e.target.textContent = 'Following';
      e.target.disabled = true;
      trackProductEvent('friend_found_by_username');
      renderFriendsList();
      refreshFriendsLive(true);
    }
  };
}

/* ── Food fight ──
   Throw a pie (or taco, donut...) at a friend you follow. They get a push,
   and next time they open the app it lands on their screen with a splat;
   they can throw one back. A running score per pair of friends; a few
   throws a day (api/foodfight.js keeps it fair). */
const FF_FOODS = [['pie', '🥧', 'Pie'], ['taco', '🌮', 'Taco'], ['spaghetti', '🍝', 'Spaghetti'], ['donut', '🍩', 'Donut'], ['pizza', '🍕', 'Pizza'], ['cake', '🎂', 'Cake'], ['burger', '🍔', 'Burger'], ['hotdog', '🌭', 'Hot Dog'], ['sushi', '🍣', 'Sushi'], ['ramen', '🍜', 'Ramen'], ['icecream', '🍦', 'Ice Cream'], ['cupcake', '🧁', 'Cupcake'], ['cookie', '🍪', 'Cookie'], ['popcorn', '🍿', 'Popcorn'], ['fries', '🍟', 'Fries'], ['sandwich', '🥪', 'Sandwich'], ['burrito', '🌯', 'Burrito'], ['pancake', '🥞', 'Pancake'], ['waffle', '🧇', 'Waffle'], ['cheese', '🧀', 'Cheese'], ['egg', '🍳', 'Egg'], ['bacon', '🥓', 'Bacon'], ['corn', '🌽', 'Corn'], ['apple', '🍎', 'Apple'], ['pretzel', '🥨', 'Pretzel']];
const FF_WHAT = { pie: 'a pie', taco: 'a taco', spaghetti: 'spaghetti', donut: 'a donut', pizza: 'pizza', cake: 'cake', burger: 'a burger', hotdog: 'a hot dog', sushi: 'sushi', ramen: 'ramen', icecream: 'an ice cream', cupcake: 'a cupcake', cookie: 'a cookie', popcorn: 'popcorn', fries: 'fries', sandwich: 'a sandwich', burrito: 'a burrito', pancake: 'a pancake', waffle: 'a waffle', cheese: 'cheese', egg: 'an egg', bacon: 'bacon', corn: 'corn', apple: 'an apple', pretzel: 'a pretzel' };

// Wet splat sound when food lands (Web Audio, no file needed).
let _ffSplatAudioCtx = null;
function playSplatSfx () {
  const ACtx = window.AudioContext || window.webkitAudioContext;
  if (!ACtx) return;
  try {
    if (!_ffSplatAudioCtx) _ffSplatAudioCtx = new ACtx();
    const ctx = _ffSplatAudioCtx;
    if (ctx.state === 'suspended') ctx.resume().catch(() => {});
    const now = ctx.currentTime;
    const duration = 0.22;
    const noiseBuffer = ctx.createBuffer(1, Math.floor(ctx.sampleRate * duration), ctx.sampleRate);
    const data = noiseBuffer.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / data.length);
    const noise = ctx.createBufferSource();
    noise.buffer = noiseBuffer;
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(900, now);
    filter.frequency.exponentialRampToValueAtTime(140, now + duration);
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.5, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + duration);
    noise.connect(filter).connect(gain).connect(ctx.destination);
    noise.start(now);
    // Low thump underneath.
    const thump = ctx.createOscillator();
    thump.type = 'sine';
    thump.frequency.setValueAtTime(160, now);
    thump.frequency.exponentialRampToValueAtTime(55, now + 0.16);
    const thumpGain = ctx.createGain();
    thumpGain.gain.setValueAtTime(0.35, now);
    thumpGain.gain.exponentialRampToValueAtTime(0.001, now + 0.18);
    thump.connect(thumpGain).connect(ctx.destination);
    thump.start(now);
    thump.stop(now + 0.2);
  } catch { /* sound is a bonus, never break the game */ }
}

// Blobs of the food drip down the overlay and fade away.
function ffDrips (ov, emoji, n = 7) {
  if (!ov || !ov.isConnected) return;
  for (let i = 0; i < n; i++) {
    const d = document.createElement('span');
    d.className = 'fft-drip';
    d.textContent = emoji;
    d.setAttribute('aria-hidden', 'true');
    d.style.left = `${4 + Math.random() * 88}%`;
    d.style.fontSize = `${1.1 + Math.random() * 1.1}rem`;
    d.style.animationDelay = `${Math.random() * 0.45}s`;
    d.style.animationDuration = `${1.1 + Math.random() * 0.9}s`;
    ov.appendChild(d);
    setTimeout(() => d.remove(), 2600);
  }
}
let _ffScores = {};
let _ffLive = new Set();
const FFT_LAST_KEY = 'ftb_foodfight_last_v1';
// The last food thrown at you that you haven't answered (3 days at most).
function ffLastHit () {
  try {
    const h = JSON.parse(localStorage.getItem(FFT_LAST_KEY));
    if (!h || h.uid !== window._ftbUid || Date.now() - Date.parse(h.at) > 3 * 864e5) return null;
    return h;
  } catch { return null; }
}
function ffSetLastHit (h) {
  try { if (h) localStorage.setItem(FFT_LAST_KEY, JSON.stringify({ ...h, uid: window._ftbUid })); else localStorage.removeItem(FFT_LAST_KEY); } catch { /* storage full */ }
  if (typeof renderFriendsFeedHome === 'function') renderFriendsFeedHome();
}
async function ffApi (body) {
  const headers = { 'Content-Type': 'application/json', ...(typeof ftbApiHeaders === 'function' ? await ftbApiHeaders() : {}) };
  const resp = await fetch('/api/foodfight', { method: 'POST', headers, body: JSON.stringify(body) });
  const data = await resp.json().catch(() => ({}));
  return { ok: resp.ok, status: resp.status, data };
}
function ffScoreLine (s, first) {
  return s && (s.me || s.them) ? `🥧 Food fight: You ${s.me} · ${escHtml(first)} ${s.them}` : '';
}
async function loadFoodFightScores () {
  if (!window._ftbUid) return;
  const ids = getFriends().map(f => f.data?.id).filter(Boolean);
  if (!ids.length) return;
  try {
    const { ok, data } = await ffApi({ action: 'scores', ids });
    if (!ok) return;
    _ffScores = data.scores || {};
    _ffLive = new Set(data.live || []);
    document.querySelectorAll('.fx-throw[data-id]').forEach(b => { b.hidden = !_ffLive.has(b.dataset.id); });
    document.querySelectorAll('.fft-score[data-id]').forEach(el => {
      const f = getFriends().find(x => x.data?.id === el.dataset.id);
      el.innerHTML = ffScoreLine(_ffScores[el.dataset.id], String(f?.name || 'Friend').split(/\s+/)[0]);
    });
  } catch { /* offline: scores just don't show */ }
}
window.loadFoodFightScores = loadFoodFightScores;

function closeFriendThrow () {
  document.querySelector('.fft-overlay')?.remove();
}
// Pick a food and throw it. `to` is a friend's share id; `pair` throws back.
function openFriendThrow ({ to = '', pair = '', name = 'Friend', av = '' } = {}) {
  if (!window._ftbUid) { showToast('Sign in first', 'Food fights need an account so your friend knows who threw it.', 'info'); return; }
  closeFriendThrow();
  const first = String(name || 'Friend').split(/\s+/)[0];
  const ov = document.createElement('div');
  ov.className = 'fft-overlay';
  ov.setAttribute('role', 'dialog');
  ov.setAttribute('aria-modal', 'true');
  ov.setAttribute('aria-label', `Food fight with ${first}`);
  ov.innerHTML = `<div class="fft-card">
    <button type="button" class="fft-close icon-btn" aria-label="Close">✕</button>
    <h3 class="fft-title">Throw something at ${escHtml(first)}!</h3>
    <div class="fft-target" aria-hidden="true"><span class="fft-face">${av && typeof avatarSvg === 'function' ? avatarSvg(av) : '🐻'}</span></div>
    <p class="fft-status" aria-live="polite">Pick your food:</p>
    <div class="fft-foods">${FF_FOODS.map(([k, e, l]) => {
      // Pantry stock shows as a small count badge; when you own none of a
      // food (or never bought any) the food is still throwable as today.
      const stocked = pantryCount(k);
      const badge = stocked > 0 ? `<b class="fft-pantry-count">×${stocked}</b>` : '';
      return `<button type="button" class="fft-food" data-food="${k}" aria-label="Throw ${l.toLowerCase()}"><span aria-hidden="true">${e}</span><small>${l}</small>${badge}</button>`;
    }).join('')}</div>
  </div>`;
  document.body.appendChild(ov);
  ov.addEventListener('click', e => { if (e.target === ov) closeFriendThrow(); });
  ov.querySelector('.fft-close').addEventListener('click', closeFriendThrow);
  const status = ov.querySelector('.fft-status');
  ov.querySelectorAll('.fft-food').forEach(b => b.addEventListener('click', async () => {
    if (ov.dataset.busy) return;
    ov.dataset.busy = '1';
    const food = b.dataset.food;
    const emoji = FF_FOODS.find(x => x[0] === food)[1];
    ffFly(ov, b, emoji);
    if (typeof hapticTap === 'function') hapticTap('medium');
    let res;
    try { res = await ffApi({ action: 'throw', food, name: shownName() || 'A friend', ...(pair ? { pair } : { to }) }); }
    catch { res = { ok: false, data: { error: 'No connection. Try again in a bit.' } }; }
    if (!document.body.contains(ov)) return;
    if (!res.ok) {
      ov.querySelector('.fft-target').classList.remove('fft-hit');
      status.textContent = res.data?.error || 'Missed! Try again in a bit.';
      delete ov.dataset.busy;
      return;
    }
    const d = res.data;
    // A successful throw uses one pantry food, when you own it. An empty
    // pantry changes nothing — the throw still goes ahead as today.
    usePantryFood(food);
    if (to) _ffScores[to] = { pair: d.pair, me: d.me, them: d.them };
    if (ffLastHit()?.pair === d.pair) ffSetLastHit(null);
    status.innerHTML = `<strong>Splat! 🎯</strong> You ${d.me} · ${escHtml(first)} ${d.them}`;
    trackProductEvent('food_fight_throw', { food, back: !!pair });
    setTimeout(() => {
      closeFriendThrow();
      showToast(`Direct hit on ${first}!`, `${d.pushed ? 'They will get a ping.' : 'They will see it next time they open the app.'} Score: You ${d.me} · ${first} ${d.them}`, 'success');
      if (document.getElementById('friends-list')?.offsetParent) renderFriendsList();
    }, 1300);
  }));
}
window.openFriendThrow = openFriendThrow;

// The food arcs from the button to the target, then splats.
function ffFly (ov, from, emoji) {
  const target = ov.querySelector('.fft-target');
  const a = from.getBoundingClientRect();
  const t = target.getBoundingClientRect();
  const el = document.createElement('span');
  el.className = 'fft-flying';
  el.textContent = emoji;
  el.style.left = `${a.left + a.width / 2}px`;
  el.style.top = `${a.top + a.height / 2}px`;
  el.style.setProperty('--dx', `${t.left + t.width / 2 - (a.left + a.width / 2)}px`);
  el.style.setProperty('--dy', `${t.top + t.height / 2 - (a.top + a.height / 2)}px`);
  ov.appendChild(el);
  setTimeout(() => {
    el.remove();
    target.classList.add('fft-hit');
    target.dataset.splat = emoji;
    playSplatSfx();
    ffDrips(ov, emoji);
  }, 520);
}

// Food thrown at you lands on your screen. Checked after sign-in, when the
// app comes back to the front, and from the push.
let _ffChecking = false;
let _ffCheckedAt = 0;
async function checkFoodFight ({ force = false } = {}) {
  if (!window._ftbUid || _ffChecking || (!force && Date.now() - _ffCheckedAt < 60000)) return;
  _ffChecking = true;
  _ffCheckedAt = Date.now();
  try {
    const { ok, data } = await ffApi({ action: 'inbox' });
    if (ok && data.hits?.length) ffSplat(data.hits);
  } catch { /* try again later */ } finally { _ffChecking = false; }
}
window.checkFoodFight = checkFoodFight;
document.addEventListener('visibilitychange', () => { if (!document.hidden) checkFoodFight(); });

function ffSplat (hits) {
  const h = hits[hits.length - 1];
  ffSetLastHit(h);
  const first = String(h.name || 'A friend').split(/\s+/)[0];
  const others = hits.length - 1;
  const what = FF_WHAT[h.food] || 'food';
  closeFriendThrow();
  const ov = document.createElement('div');
  ov.className = 'fft-overlay fft-incoming';
  ov.setAttribute('role', 'dialog');
  ov.setAttribute('aria-modal', 'true');
  ov.setAttribute('aria-label', `${first} threw food at you`);
  ov.innerHTML = `<div class="fft-splat" aria-hidden="true"><span>${h.emoji}</span></div>
  <div class="fft-card">
    <h3 class="fft-title">${escHtml(first)} threw ${what} at you! ${h.emoji}</h3>
    ${others ? `<p class="fft-more">And ${others} more came flying while you were away.</p>` : ''}
    <p class="fft-status">Food fight: You ${h.me} · ${escHtml(first)} ${h.them}</p>
    <div class="fft-btns">
      <button type="button" class="btn-primary fft-back">Throw one back</button>
      <button type="button" class="btn-ghost fft-wipe">Wipe it off</button>
    </div>
  </div>`;
  document.body.appendChild(ov);
  playSplatSfx();
  ffDrips(ov, h.emoji, 9);
  if (typeof hapticTap === 'function') hapticTap('heavy');
  ov.querySelector('.fft-wipe').addEventListener('click', () => {
    closeFriendThrow();
    setTimeout(() => showToast('Ha! 😂', `You still have a little ${h.food} on your face.`, 'info'), 300);
  });
  ov.querySelector('.fft-back').addEventListener('click', () => openFriendThrow({ pair: h.pair, name: h.name }));
  trackProductEvent('food_fight_hit', { food: h.food });
}
