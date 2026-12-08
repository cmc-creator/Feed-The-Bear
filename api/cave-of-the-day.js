/* ════════════════════════════════════════════════════════════
   Feed The Bear - Vercel Serverless: Cave of the Day
   ════════════════════════════════════════════════════════════
   The daily featured cave for the app home screen: a daily
   ROTATION through every public cave, friends first (Connie's
   pick, 2026-12-08). The pool is ordered - the asking viewer's
   friends' caves first when the app says who is asking
   (?for=<their handle>), then everyone else, each group in
   handle order - and the day number picks the slot
   (dayNumber % poolSize), so the featured cave changes daily,
   every cave gets its turn before any cave repeats, and the
   same cave shows all day. Computed on load from the handles
   data - no cron, no stored winner. Short cache (5 min;
   per-viewer answers are private, never shared-cached).

   "Love this cave" votes no longer pick the winner. They stay
   the love signal on caves, and the response still carries the
   featured cave's recent vote count for the card to show.

   No public caves at all -> Connie's own cave (feedthebear32)
   fills the slot, with her real name, cave name, theme and
   points read from her data, so the slot is never empty and
   never wears a hardcoded look.
     GET  -> { handle, name, caveName, theme, themeLabel, scene, points, votes, url }

   Environment: FIREBASE_SERVICE_ACCOUNT (same as verify-session.js)
   ════════════════════════════════════════════════════════════ */

const admin = require('firebase-admin');

const CONNIE_HANDLE = 'feedthebear32';
const CONNIE_NAME = 'Connie';
const DAY_MS = 24 * 60 * 60 * 1000;
const HANDLE_RE = /^[a-z0-9_]{3,20}$/;

// Theme -> scene image (mirrors api/creator.js CAVE_PHOTOS). 3D scenes
// for the base + seasonal themes, the graded photo for shop themes.
const CAVE_SCENES = {
  cozy: 'scene-cozy-3d.jpg', forest: 'scene-forest-3d.jpg', neon: 'scene-neon-3d.jpg',
  pastel: 'scene-pastel-3d.jpg', witchy: 'scene-witchy-3d.jpg', elf: 'scene-elf-3d.jpg',
  cute: 'scene-cute-3d.jpg', mancave: 'scene-mancave-3d.jpg', beach: 'scene-beach-3d.jpg',
  winter: 'scene-winter-3d.jpg', cosmic: 'scene-cosmic-3d.jpg', jungle: 'scene-jungle-3d.jpg',
  den: 'scene-den-3d.jpg', grotto: 'scene-grotto-3d.jpg', lookout: 'scene-lookout-3d.jpg',
  arch: 'scene-arch-3d.jpg', midnight: 'theme-forest.jpg', golden: 'theme-arch.jpg',
  misty: 'theme-grotto.jpg', ember: 'theme-den.jpg', aurora: 'theme-cosmic.jpg',
  royal: 'theme-cozy.jpg', halloween: 'scene-halloween-3d.jpg', christmas: 'scene-christmas-bear-3d.jpg',
};
const CAVE_THEME_LABELS = {
  cozy: 'Cozy Cave', forest: 'Forest Cave', neon: 'Neon Cave', pastel: 'Pastel Cave',
  witchy: 'Witchy Cave', elf: 'Elf Cave', cute: 'Cute Cave', mancave: 'Man Cave',
  beach: 'Beach Cave', winter: 'Winter Cave', cosmic: 'Cosmic Cave', jungle: 'Jungle Cave',
  den: 'Bear Den', grotto: 'Grotto', lookout: 'Mountain Lookout', arch: 'Stone Arch',
  midnight: 'Midnight Den', golden: 'Golden Hour Cave', misty: 'Misty Hollow',
  ember: 'Ember Grotto', aurora: 'Aurora Cave', royal: 'Royal Bear Suite',
  halloween: 'Halloween Cave', christmas: 'Christmas Cave',
};

function getAdmin () {
  if (!admin.apps.length) {
    const raw = process.env.FIREBASE_SERVICE_ACCOUNT;
    if (!raw) throw new Error('FIREBASE_SERVICE_ACCOUNT env var is not set');
    admin.initializeApp({ credential: admin.credential.cert(JSON.parse(raw)) });
  }
  return admin;
}

// The theme from a cave value ({theme} or the short link form {t}).
// Unknown themes fall back to cozy.
function caveThemeOf (cave) {
  const t = cave && (cave.theme || cave.t);
  return CAVE_SCENES[t] ? t : 'cozy';
}

// A cave's own name (full form `name`, short link form `n`), cleaned
// the way the app cleans it. '' while the owner has not set one.
function caveNameOf (cave) {
  return String((cave && (cave.name ?? cave.n)) ?? '').replace(/\s+/g, ' ').trim().slice(0, 40);
}

// The parts of a cave value this endpoint reads, from either stored
// form ({theme, decor, furniture, name} or the short {t, d, f, n}).
function caveParts (cave) {
  const src = cave && typeof cave === 'object' ? cave : {};
  return {
    theme: caveThemeOf(src),
    decor: Array.isArray(src.decor) ? src.decor : (Array.isArray(src.d) ? src.d : []),
    furniture: Array.isArray(src.furniture) ? src.furniture : (Array.isArray(src.f) ? src.f : []),
    name: caveNameOf(src),
  };
}
// The untouched starter cave (mirrors api/creator.js isDefaultCave).
function isDefaultCave (c) {
  return c.theme === 'cozy' && c.decor.length === 2 && c.decor[0] === 'lights' && c.decor[1] === 'plant' && !c.furniture.length;
}

// A cave's display details: the owner's name, the cave's own name,
// its theme and its points. Read exactly the way the public cave
// page reads them (api/creator.js): the saved profile
// (users/{uid}/meta/profile, the merge-written source of truth)
// wins whenever it carries a real cave; the live profile is the
// fallback, so this card and the cave page always agree.
async function caveDetails (db, h) {
  let name = String(h.u || h.handle || CONNIE_NAME).slice(0, 30);
  let caveName = '';
  let theme = 'cozy';
  let points = 0;
  try {
    const profile = (await db.doc(`profiles/${h.id}`).get()).data() || {};
    if (typeof profile.u === 'string' && profile.u.trim()) name = profile.u.trim().slice(0, 30);
    points = Math.max(0, Math.floor(Number(profile.profile?.pts) || 0));
    let saved = {};
    try { saved = (await db.doc(`users/${h.uid}/meta/profile`).get()).data() || {}; } catch { saved = {}; }
    const live = caveParts(profile.profile?.cave);
    const savedCave = caveParts(saved.cave);
    const chosen = !isDefaultCave(savedCave) ? savedCave : live;
    theme = chosen.theme;
    caveName = chosen.name || live.name || savedCave.name;
    points = Math.max(points, Math.max(0, Math.floor(Number(saved.pts) || 0)));
  } catch { /* live-only fallback: cozy theme, handle name */ }
  return { name, caveName, theme, points };
}

// Recent love for one cave (the last 24 hours) - the count the home
// card shows. An owner's vote never counts: you can't love your own
// cave into the spotlight (the vote endpoint rejects it and stores
// the uid when the voter is signed in, so this is the backstop).
// Votes without a timestamp predate it and count as recent.
async function recentVotes (db, h, cutoff) {
  try {
    const snap = await db.collection(`caveVotes/${h.id}/votes`).get();
    return (snap.docs || []).filter(d => {
      const data = d.data() || {};
      if (data.uid && data.uid === h.uid) return false;
      const at = data.at;
      if (!at) return true;
      const t = new Date(at).getTime();
      return Number.isFinite(t) && t >= cutoff;
    }).length;
  } catch { return 0; }
}

function answer (res, h, d, votes, extra = {}) {
  return res.status(200).json({
    handle: h.handle, name: d.name, caveName: d.caveName, theme: d.theme,
    themeLabel: CAVE_THEME_LABELS[d.theme] || 'Cozy Cave',
    scene: CAVE_SCENES[d.theme] || CAVE_SCENES.cozy,
    points: d.points, votes, url: `/@${h.handle}`, ...extra,
  });
}

module.exports = async function handler (req, res) {
  if (req.method !== 'GET') { res.setHeader('Allow', 'GET'); return res.status(405).json({ error: 'Method not allowed' }); }
  // Friends first is per-viewer, so a personalized answer is never
  // shared-cached; the shared rotation keeps the short public cache.
  const viewer = String(req.query?.for || '').trim().toLowerCase();
  const personalized = HANDLE_RE.test(viewer);
  res.setHeader('Cache-Control', personalized ? 'private, max-age=300' : 'public, max-age=300');
  let db;
  try { db = getAdmin().firestore(); } catch (err) {
    console.error('[FTB] cave of the day init failed:', err.message);
    return res.status(503).json({ error: 'Cave of the Day is not available right now.' });
  }

  try {
    const handlesSnap = await db.collection('handles').get();
    const handles = (handlesSnap.docs || [])
      .map(d => ({ handle: d.id, ...(d.data() || {}) }))
      .filter(h => h.public && h.uid && h.id)
      .sort((a, b) => String(a.handle).localeCompare(String(b.handle)));
    if (!handles.length) {
      // No public caves at all: Connie's cave fills the slot, read
      // from her real data - her actual theme and cave name, never a
      // hardcoded look. (The last-resort literal below only fires
      // when even her handle doc is gone; cozy is the app's own
      // starter theme.)
      const mine = (await db.doc(`handles/${CONNIE_HANDLE}`).get()).data();
      if (mine?.uid && mine?.id) {
        const h = { handle: CONNIE_HANDLE, ...mine };
        const d = await caveDetails(db, h);
        const votes = await recentVotes(db, h, Date.now() - DAY_MS);
        return answer(res, h, d, votes, { fallback: true });
      }
      return res.status(200).json({
        handle: CONNIE_HANDLE, name: CONNIE_NAME, caveName: '', theme: 'cozy',
        themeLabel: CAVE_THEME_LABELS.cozy, scene: CAVE_SCENES.cozy,
        points: 0, votes: 0, url: `/@${CONNIE_HANDLE}`, fallback: true,
      });
    }

    // Friends first: when the app says who is asking, the caves of
    // the people they follow lead the rotation. Follows live on the
    // viewer's saved profile (users/{uid}/meta/profile, the same doc
    // the app syncs its friends list to), keyed by share id; the pool
    // maps them back to handles. Name-only follows (no share id) and
    // the viewer's own cave never lead.
    let friendHandles = new Set();
    if (personalized) {
      try {
        const vdoc = (await db.doc(`handles/${viewer}`).get()).data();
        if (vdoc?.uid) {
          const meta = (await db.doc(`users/${vdoc.uid}/meta/profile`).get()).data() || {};
          const ids = new Set((Array.isArray(meta.friends) ? meta.friends : [])
            .map(f => String(f?.data?.id || '')).filter(Boolean));
          handles.forEach(h => { if (ids.has(h.id) && h.handle !== viewer) friendHandles.add(h.handle); });
        }
      } catch { friendHandles = new Set(); }
    }
    const ordered = [
      ...handles.filter(h => friendHandles.has(h.handle)),
      ...handles.filter(h => !friendHandles.has(h.handle)),
    ];

    // The rotation: one slot per day, cycling the ordered pool, so
    // every cave gets its turn before any cave repeats.
    const day = Math.floor(Date.now() / DAY_MS);
    const winner = ordered[day % ordered.length];
    const d = await caveDetails(db, winner);
    const votes = await recentVotes(db, winner, Date.now() - DAY_MS);
    return answer(res, winner, d, votes);
  } catch (err) {
    console.error('[FTB] cave of the day error:', err.message);
    return res.status(500).json({ error: 'That did not work. Please try again.' });
  }
};
