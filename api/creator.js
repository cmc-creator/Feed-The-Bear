/* ════════════════════════════════════════════════════════════
   Feed The Bear - Vercel Serverless: public creator pages
   ════════════════════════════════════════════════════════════
   feed-the-bear.com/@connie (vercel.json rewrite → /api/creator?h=connie)
   A member who picked a username and turned on "Public page" (handle.js
   publicPage) gets a page anyone can open, no account needed: their top
   spots and what to order. Made for a TikTok or Instagram bio.
   One button: join free, follow them, and add their spots. It carries
   ?ref=<their uid> (the friend's 30-day trial, and a free month for the
   creator when that friend pays: _referral.js) and ?src=<handle> (counted
   as a join on their page: handle.js pageJoined).
   Off, or no such username: a plain "not found" page (never says which).
   ════════════════════════════════════════════════════════════ */

const { createAdminGetter  } = require('./_firebase');
const getAdmin = createAdminGetter(require('firebase-admin'));
const { overLimit } = require('./_limit');

const HANDLE_RE = /^[a-z0-9_]{3,20}$/;
const SITE = 'https://www.feed-the-bear.com';


const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const str = (v, n) => String(v ?? '').slice(0, n);
const httpUrl = v => (/^https:\/\/[^\s"'<>]+$/i.test(String(v || '')) ? String(v).slice(0, 300) : '');

const EMOJI = { mexican: '🌮', pizza: '🍕', italian: '🍝', japanese: '🍣', sushi: '🍣', chinese: '🥡', thai: '🍜', burgers: '🍔', burger: '🍔', bbq: '🍖', barbecue: '🍖', indian: '🍛', coffee: '☕', cafe: '☕', bakery: '🥐', breakfast: '🥞', seafood: '🦞', vietnamese: '🍜', korean: '🍲', mediterranean: '🥙', dessert: '🍨', american: '🍔', vegan: '🥗' };
// Map tags ("steak_house", "regional", "mexican;pizza") read like a person wrote them.
function niceCuisine (raw) {
  const first = String(raw ?? '').split(';')[0].replace(/[_-]+/g, ' ').replace(/\s+/g, ' ').trim().toLowerCase();
  if (!first || ['regional', 'restaurant', 'food', 'fast food', 'local', 'yes', 'other'].includes(first)) return '';
  const fixed = { 'steak house': 'steakhouse', 'coffee shop': 'coffee', 'ice cream': 'ice cream', 'bubble tea': 'bubble tea' }[first] || first;
  return fixed.replace(/\b\w/g, c => c.toUpperCase()).slice(0, 40);
}
const EMOJI_WORDS = [[/steak/, '🥩'], [/brew|pub|bar|beer/, '🍺'], [/sandwich|sub|deli/, '🥪'], [/chicken|wing/, '🍗'],
  [/taco|mexican|tex mex/, '🌮'], [/pizza/, '🍕'], [/burger|american|diner/, '🍔'], [/noodle|ramen|pho/, '🍜'], [/donut/, '🍩'], [/ice cream|gelato|frozen/, '🍦']];
const emojiFor = c => { const k = String(c || '').toLowerCase().trim(); return EMOJI[k] || EMOJI_WORDS.find(([re]) => re.test(k))?.[1] || '🍽️'; };

// Bear Cave decor: the same themes and decorations the app offers in
// Username & public page (friends.js). The cave rides in the live profile
// (profile.cave, short form {t, d}); anything unknown falls back to cozy.
const CAVE_THEMES = { cozy: '🧸', forest: '🐻', neon: '⚡', pastel: '🌸', witchy: '🔮', elf: '🧚', cute: '💖', mancave: '🛋️', beach: '🏖️', winter: '❄️', cosmic: '🌌', jungle: '🌿', den: '🐾', grotto: '💧', lookout: '⛰️', arch: '🪨', midnight: '🌙', golden: '🌅', misty: '🌫️', ember: '🔥', aurora: '🌌', royal: '👑', halloween: '🎃', christmas: '🎄' };
const CAVE_DECOR = { lights: '✨', rug: '🧶', posters: '🖼️', plant: '🪴', trophy: '🏆', candle: '🕯️', fireplace: '🔥', shelf: '📚', barcart: '🍷', lantern: '🏮', honeypot: '🍯', picnic: '🧺', mushroom: '🍄', campfire: '🔥', crystal: '💎', chandelier: '✨', throne: '🪑', christmastree: '🎄', gifts: '🎁', snowman: '☃️', goldenbear: '🐻', marblehearth: '🏛️', candelabra: '🕯️', jeweledrug: '🧶' };
const CAVE_THEME_LABELS = { cozy: 'Cozy Cave', forest: 'Forest Cave', neon: 'Neon Cave', pastel: 'Pastel Cave', witchy: 'Witchy Cave', elf: 'Elf Cave', cute: 'Cute Cave', mancave: 'Man Cave', beach: 'Beach Cave', winter: 'Winter Cave', cosmic: 'Cosmic Cave', jungle: 'Jungle Cave', den: 'Bear Den', grotto: 'Grotto', lookout: 'Mountain Lookout', arch: 'Stone Arch', midnight: 'Midnight Den', golden: 'Golden Hour Cave', misty: 'Misty Hollow', ember: 'Ember Grotto', aurora: 'Aurora Cave', royal: 'Royal Bear Suite', halloween: 'Halloween Cave', christmas: 'Christmas Cave' };
// Real cave photos (assets/caves/): each theme is a real photo, colour-graded
// to fit the theme, and each decoration is a real photo tile. The emoji is
// kept in the image alt text so the look is real but the name still reads.
// Shop themes reuse a real photo with a colour-grade tint (no new files).
// The 16 base themes and the 2 seasonal themes are single 3D-rendered
// furnished cave scenes (scene-*.jpg): the whole room in one picture.
// Pasting decor or furniture on top of a 3D scene recreates the collage
// look, so CAVE_3D_SCENES themes render with NO placed pieces — just the
// scene image. The graded shop themes have no 3D scene and still show
// placed decor and furniture.
const CAVE_PHOTOS = { cozy: 'scene-cozy-3d.jpg', forest: 'scene-forest-3d.jpg', neon: 'scene-neon-3d.jpg', pastel: 'scene-pastel-3d.jpg', witchy: 'scene-witchy-3d.jpg', elf: 'scene-elf-3d.jpg', cute: 'scene-cute-3d.jpg', mancave: 'scene-mancave-3d.jpg', beach: 'scene-beach-3d.jpg', winter: 'scene-winter-3d.jpg', cosmic: 'scene-cosmic-3d.jpg', jungle: 'scene-jungle-3d.jpg', den: 'scene-den-3d.jpg', grotto: 'scene-grotto-3d.jpg', lookout: 'scene-lookout-3d.jpg', arch: 'scene-arch-3d.jpg', midnight: 'theme-forest.jpg', golden: 'theme-arch.jpg', misty: 'theme-grotto.jpg', ember: 'theme-den.jpg', aurora: 'theme-cosmic.jpg', royal: 'theme-cozy.jpg', halloween: 'scene-halloween-3d.jpg', christmas: 'scene-christmas-bear-3d.jpg' };
// Real pixel sizes of the CAVE_PHOTOS files, for the share preview's
// og:image:width/height: a cave shared to Facebook or a bio link shows
// the cave's own scene, so the size tags must tell the truth about it.
const CAVE_PHOTO_DIMS = { 'scene-cozy-3d.jpg': [1920, 1280], 'scene-forest-3d.jpg': [1920, 1280], 'scene-neon-3d.jpg': [1920, 1280], 'scene-pastel-3d.jpg': [1920, 1280], 'scene-witchy-3d.jpg': [1920, 1280], 'scene-elf-3d.jpg': [1920, 1280], 'scene-cute-3d.jpg': [1920, 1280], 'scene-mancave-3d.jpg': [1920, 1280], 'scene-beach-3d.jpg': [1920, 1280], 'scene-winter-3d.jpg': [1920, 1280], 'scene-cosmic-3d.jpg': [1920, 1280], 'scene-jungle-3d.jpg': [1920, 1280], 'scene-den-3d.jpg': [1920, 1280], 'scene-grotto-3d.jpg': [1920, 1280], 'scene-lookout-3d.jpg': [1920, 1280], 'scene-arch-3d.jpg': [1920, 1280], 'theme-forest.jpg': [960, 669], 'theme-arch.jpg': [625, 960], 'theme-grotto.jpg': [960, 352], 'theme-den.jpg': [675, 585], 'theme-cosmic.jpg': [335, 550], 'theme-cozy.jpg': [675, 900], 'scene-halloween-3d.jpg': [1920, 1280], 'scene-christmas-bear-3d.jpg': [1920, 1280] };
const CAVE_3D_SCENES = new Set(Object.keys(CAVE_PHOTOS).filter(id => CAVE_PHOTOS[id].startsWith('scene-')));
const CAVE_DECOR_PHOTOS = { lights: 'decor-lights.jpg', rug: 'decor-rug.jpg', posters: 'decor-posters.jpg', plant: 'decor-plant.jpg', trophy: 'decor-trophy.jpg', candle: 'decor-candle.jpg', fireplace: 'decor-fireplace.jpg', shelf: 'decor-shelf.jpg', barcart: 'decor-barcart.jpg', lantern: 'decor-lantern.jpg', honeypot: 'decor-honeypot.jpg', picnic: 'decor-picnic.jpg', mushroom: 'decor-mushroom.jpg', campfire: 'decor-campfire.jpg', crystal: 'decor-crystal.jpg', chandelier: 'decor-chandelier.jpg', throne: 'decor-throne.jpg', christmastree: 'decor-christmastree.jpg', gifts: 'decor-gifts.jpg', snowman: 'decor-snowman.jpg', goldenbear: 'decor-lux-goldenbear.jpg', marblehearth: 'decor-lux-marblehearth.jpg', candelabra: 'decor-lux-candelabra.jpg', jeweledrug: 'decor-lux-jeweledrug.jpg' };
const CAVE_DECOR_LABELS = { lights: 'Fairy lights', rug: 'Rug', posters: 'Posters', plant: 'Plant', trophy: 'Trophy shelf', candle: 'Candles', fireplace: 'Stone fireplace', shelf: 'Cookbook shelf', barcart: 'Bar cart', lantern: 'Lantern glow', honeypot: 'Honey pot', picnic: 'Picnic basket', mushroom: 'Mushroom patch', campfire: 'Campfire', crystal: 'Crystal cluster', chandelier: 'Crystal chandelier', throne: 'Bear throne', christmastree: 'Christmas Tree', gifts: 'Wrapped Gifts', snowman: 'Snowman', goldenbear: 'Golden Bear Statue', marblehearth: 'Marble Hearth', candelabra: 'Golden Candelabra', jeweledrug: 'Jeweled Rug' };
// Furniture (Cave Shop): real photos of furniture, placed in the scene like
// decor. The photo/label maps mirror friends.js CAVE_SHOP_FURNITURE.
const CAVE_FURNITURE_PHOTOS = { couch: 'furn-couch.jpg', bed: 'furn-bed.jpg', table: 'furn-table.jpg', lamp: 'furn-lamp.jpg', fridge: 'furn-fridge.jpg', sink: 'furn-sink.jpg' };
const CAVE_FURNITURE_LABELS = { couch: 'Couch', bed: 'Bed', table: 'Table', lamp: 'Lamp', fridge: 'Fridge', sink: 'Sink' };
// Add-on rooms (Cave Shop): each room is one full 3D scene, like a theme.
// The photo/label map mirrors friends.js CAVE_SHOP_ROOMS.
const CAVE_ROOMS = { kitchen: { label: 'Kitchen', photo: 'scene-room-kitchen-3d.jpg' }, bedroom: { label: 'Bedroom', photo: 'scene-room-bedroom-3d.jpg' }, pantry: { label: 'Pantry', photo: 'scene-room-pantry-3d.jpg' }, games: { label: 'Game Room', photo: 'scene-room-games-3d.jpg' }, bath: { label: 'Bathroom', photo: 'scene-room-bath-3d.jpg' }, library: { label: 'Library', photo: 'scene-room-library-3d.jpg' }, royal: { label: 'Royal Suite', photo: 'scene-room-royal-3d.jpg' }, spa: { label: 'Spa Retreat', photo: 'scene-room-spa-3d.jpg' }, wine: { label: 'Wine Cellar', photo: 'scene-room-wine-3d.jpg' }, observatory: { label: 'Observatory', photo: 'scene-room-observatory-3d.jpg' } };
function normalizeCave (raw) {
  const src = raw && typeof raw === 'object' ? raw : {};
  const theme = CAVE_THEMES[src.theme || src.t] ? (src.theme || src.t) : 'cozy';
  const list = Array.isArray(src.decor) ? src.decor : (Array.isArray(src.d) ? src.d : null);
  const decor = list === null ? ['lights', 'plant']
    : [...new Set(list.map(x => String(x)).filter(id => CAVE_DECOR[id]))].slice(0, 4);
  const flist = Array.isArray(src.furniture) ? src.furniture : (Array.isArray(src.f) ? src.f : []);
  const furniture = [...new Set(flist.map(x => String(x)).filter(id => CAVE_FURNITURE_PHOTOS[id]))].slice(0, 3);
  const out = { theme, decor, furniture };
  // A cave can carry its own name (full form `name`, short form
  // `n`), set in the app's cave setup. Kept only when set.
  const nm = String(src.name ?? src.n ?? '').replace(/\s+/g, ' ').trim().slice(0, 40);
  if (nm) out.name = nm;
  return out;
}

// I Made This: the owner's home cooking, synced on their profile doc
// (users/{uid}/meta/profile, the `makes` field) by the app. Shown only
// on this public page, in its own section, clearly home cooking - a
// make is not a restaurant spot and never joins the picks above.
// Photos follow the header photo's rule: a small data URL or nothing
// (dish photos are never hosted, so there is no https form to allow).
function cleanMakes (raw) {
  const photo = v => {
    const p = String(v || '');
    if (/^data:image\/(jpeg|png|webp|gif);base64,[A-Za-z0-9+/=]+$/.test(p) && p.length <= 500000) return p;
    return '';
  };
  return (Array.isArray(raw) ? raw : []).slice(0, 12).map(m => ({
    n: str(m?.name, 80),
    again: !!m?.again,
    notes: str(m?.notes, 300),
    link: /^https:\/\//i.test(httpUrl(m?.link)) ? httpUrl(m.link) : '',
    p: photo(m?.photo),
  })).filter(m => m.n);
}

// The same shape the app's profile links use (friends.js sanitizeFriendData).
function cleanPicks (raw) {
  const list = (v, n, len) => (Array.isArray(v) ? v : []).slice(0, n).map(x => str(x, len)).filter(Boolean);
  return (Array.isArray(raw) ? raw : []).slice(0, 15).map(p => ({
    n: str(p?.n, 80), c: niceCuisine(str(p?.c, 60)), a: str(p?.a, 60),
    r: Math.max(0, Math.min(5, Math.round(Number(p?.r) || 0))),
    p: httpUrl(p?.p), g: list(p?.g, 3, 40), s: list(p?.s, 2, 40),
  })).filter(p => p.n);
}

// Want to Try: places the owner has NOT been to yet, published with the
// live profile (friends.js buildProfileWants). They are shown as wants
// and only as wants - a want never joins the picks above and is never
// dressed up as a recommendation, which is a place she has been to and
// liked. Same cleaning as a pick, minus the rating and the orders.
function cleanWants (raw) {
  return (Array.isArray(raw) ? raw : []).slice(0, 40).map(w => ({
    n: str(w?.n, 80), c: niceCuisine(str(w?.c, 60)), a: str(w?.a, 60), p: httpUrl(w?.p),
  })).filter(w => w.n);
}

function page (res, status, { title, description, body, url = SITE, theme = 'cozy', image = '', imageUrl = '', jsonld = null }) {
  // A real cave page passes its own scene photo, so a shared link
  // previews the cave itself; anything else (the not-found page)
  // keeps the generic app card. A place share passes the place's own
  // photo as an absolute URL instead - its pixel size is not known
  // here, so the width and height tags are left off rather than
  // guessed at.
  const ogImage = imageUrl || (image ? `${SITE}/assets/caves/${image}` : `${SITE}/og-share.jpg`);
  const [ogW, ogH] = imageUrl ? [0, 0] : (image ? (CAVE_PHOTO_DIMS[image] || [1200, 630]) : [1200, 630]);
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  return res.status(status).send(`<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0, viewport-fit=cover" />
  <title>${esc(title)}</title>
  <meta name="description" content="${esc(description)}" />
  <link rel="canonical" href="${esc(url)}" />
  <meta property="og:title" content="${esc(title)}" />
  <meta property="og:description" content="${esc(description)}" />
  <meta property="og:type" content="profile" />
  <meta property="og:url" content="${esc(url)}" />
  <meta property="og:image" content="${ogImage}" />
${ogW ? `  <meta property="og:image:width" content="${ogW}" />\n  <meta property="og:image:height" content="${ogH}" />\n` : ''}  <meta name="twitter:card" content="summary_large_image" />
  <meta name="twitter:image" content="${ogImage}" />
  <meta name="theme-color" content="#1b241c" />
  <link rel="icon" href="/feedbear-sm.jpg" />
  ${jsonld ? `<script type="application/ld+json">${JSON.stringify(jsonld).replace(/</g, '\\u003c')}</script>` : ''}
  <style>
    :root { --bg: #1b241c; --card: #26322a; --text: #f6ecdc; --dim: #c9bfae; --accent: #ff8a3d; --gold: #ffd98a; }
    /* Realistic cave scenes: warm light pooling from above and below, a
       grainy wall (SVG turbulence, no external assets), and a vignette,
       so the page feels like a real room instead of a flat color block. */
    body[data-cave-theme="cozy"] { --bg: #241a12; --card: #33261a; --accent: #ff8a3d; --gold: #ffd98a; --glow: rgba(255, 150, 60, .30); --glow2: rgba(255, 190, 90, .16); --wood: #4a3220; }
    body[data-cave-theme="forest"] { --bg: #0e1f14; --card: #1a2e1e; --accent: #8fd07a; --gold: #e8d98a; --glow: rgba(222, 232, 120, .20); --glow2: rgba(120, 200, 110, .12); --wood: #3a2c1c; }
    body[data-cave-theme="neon"] { --bg: #1c1030; --card: #2a1848; --accent: #ff5da2; --gold: #ffd166; --glow: rgba(255, 93, 162, .26); --glow2: rgba(120, 180, 255, .15); --wood: #3a2060; }
    body[data-cave-theme="pastel"] { --bg: #2b2430; --card: #3a3040; --accent: #ffb3d9; --gold: #ffe3a3; --glow: rgba(255, 190, 220, .22); --glow2: rgba(255, 230, 170, .13); --wood: #54405e; }
    body[data-cave-theme="witchy"] { --bg: #150e22; --card: #241839; --accent: #b57edc; --gold: #d8c8ff; --glow: rgba(150, 90, 220, .30); --glow2: rgba(90, 60, 160, .15); --wood: #2e1f3d; }
    body[data-cave-theme="elf"] { --bg: #10241a; --card: #1d3a2a; --accent: #a8e063; --gold: #f2e6a0; --glow: rgba(170, 230, 100, .22); --glow2: rgba(120, 220, 160, .12); --wood: #2f3d24; }
    body[data-cave-theme="cute"] { --bg: #331e2a; --card: #452c3c; --accent: #ff8fc7; --gold: #ffd6ea; --glow: rgba(255, 150, 200, .28); --glow2: rgba(255, 200, 220, .14); --wood: #5a3a4a; }
    body[data-cave-theme="mancave"] { --bg: #1d150f; --card: #2e2118; --accent: #e0a050; --gold: #ffcf8a; --glow: rgba(230, 160, 70, .28); --glow2: rgba(180, 120, 50, .14); --wood: #4a2f1a; }
    body[data-cave-theme="beach"] { --bg: #12303a; --card: #1d4552; --accent: #5ec8d8; --gold: #ffe9a8; --glow: rgba(120, 210, 230, .26); --glow2: rgba(255, 220, 140, .14); --wood: #8a6b45; }
    body[data-cave-theme="winter"] { --bg: #101c26; --card: #1b2c3a; --accent: #9fd8ff; --gold: #ffd98a; --glow: rgba(150, 205, 255, .24); --glow2: rgba(255, 195, 105, .20); --wood: #3d4a55; }
    body[data-cave-theme="cosmic"] { --bg: #0a0e26; --card: #171a42; --accent: #8fb8ff; --gold: #d9e4ff; --glow: rgba(140, 110, 255, .30); --glow2: rgba(70, 140, 255, .16); --wood: #241a3d; }
    body[data-cave-theme="jungle"] { --bg: #0d2410; --card: #17351c; --accent: #7ee081; --gold: #ffe08a; --glow: rgba(120, 230, 120, .22); --glow2: rgba(255, 190, 120, .14); --wood: #2e3d1e; }
    body[data-cave-theme="den"] { --bg: #221610; --card: #2e2118; --accent: #ffb35c; --gold: #ffe0a8; --glow: rgba(255, 170, 80, .30); --glow2: rgba(255, 200, 120, .14); --wood: #4a3220; }
    body[data-cave-theme="grotto"] { --bg: #0f2422; --card: #173632; --accent: #7fd8cf; --gold: #d8f2e8; --glow: rgba(110, 210, 200, .26); --glow2: rgba(90, 180, 220, .14); --wood: #2e3d3a; }
    body[data-cave-theme="lookout"] { --bg: #1a2430; --card: #26344a; --accent: #a8c8e8; --gold: #ffe9a8; --glow: rgba(160, 200, 240, .24); --glow2: rgba(255, 220, 140, .14); --wood: #3d4a55; }
    body[data-cave-theme="arch"] { --bg: #241d16; --card: #332a20; --accent: #e8b878; --gold: #ffe0a8; --glow: rgba(230, 180, 110, .28); --glow2: rgba(255, 200, 120, .14); --wood: #4a3a28; }
    /* Cave Shop themes: the same real photos, colour-graded with a tint. */
    body[data-cave-theme="midnight"] { --bg: #0c0c24; --card: #181838; --accent: #8fa8ff; --gold: #d9e4ff; --glow: rgba(90, 110, 255, .30); --glow2: rgba(60, 80, 200, .16); --wood: #241a3d; }
    body[data-cave-theme="golden"] { --bg: #2a1a08; --card: #3a2810; --accent: #ffb35c; --gold: #ffe0a8; --glow: rgba(255, 170, 60, .32); --glow2: rgba(255, 200, 120, .16); --wood: #4a3220; }
    body[data-cave-theme="misty"] { --bg: #1c2424; --card: #2a3434; --accent: #b8d8d8; --gold: #e8f2f2; --glow: rgba(200, 220, 220, .26); --glow2: rgba(160, 190, 190, .14); --wood: #3a4444; }
    body[data-cave-theme="ember"] { --bg: #22100a; --card: #331a10; --accent: #ff7a3d; --gold: #ffd98a; --glow: rgba(255, 90, 20, .32); --glow2: rgba(255, 150, 60, .16); --wood: #4a2010; }
    body[data-cave-theme="aurora"] { --bg: #0a1a24; --card: #122e2a; --accent: #7fe8b8; --gold: #d9ffe8; --glow: rgba(80, 255, 170, .28); --glow2: rgba(140, 110, 255, .16); --wood: #1a2e3d; }
    body[data-cave-theme="royal"] { --bg: #241a08; --card: #33260f; --accent: #ffd76a; --gold: #fff0c0; --glow: rgba(255, 215, 120, .32); --glow2: rgba(255, 190, 90, .16); --wood: #4a3410; }
    body[data-cave-theme="halloween"] { --bg: #1a0e06; --card: #2a180c; --accent: #ff8a3d; --gold: #ffb35c; --glow: rgba(255, 140, 40, .30); --glow2: rgba(255, 180, 80, .14); --wood: #3a2410; }
    body[data-cave-theme="christmas"] { --bg: #0f1c22; --card: #1a2c30; --accent: #ff5a5a; --gold: #ffd98a; --glow: rgba(255, 200, 120, .28); --glow2: rgba(150, 205, 255, .14); --wood: #3d2c1c; }
    /* The cave itself is a real photo now: the theme picks the photo, shown
       on the page background (dimmed) and on the cave scene (bright). */
    body[data-cave-theme="cozy"] .cave-scene { background-image: radial-gradient(85% 95% at 50% 108%, var(--glow), transparent 72%), linear-gradient(180deg, rgba(0,0,0,.15), rgba(0,0,0,.55)), url(/assets/caves/scene-cozy-3d.jpg); }
    body[data-cave-theme="forest"] .cave-scene { background-image: radial-gradient(85% 95% at 50% 108%, var(--glow), transparent 72%), linear-gradient(180deg, rgba(0,0,0,.15), rgba(0,0,0,.55)), url(/assets/caves/scene-forest-3d.jpg); }
    body[data-cave-theme="neon"] .cave-scene { background-image: radial-gradient(85% 95% at 50% 108%, var(--glow), transparent 72%), linear-gradient(180deg, rgba(0,0,0,.15), rgba(0,0,0,.55)), url(/assets/caves/scene-neon-3d.jpg); }
    body[data-cave-theme="pastel"] .cave-scene { background-image: radial-gradient(85% 95% at 50% 108%, var(--glow), transparent 72%), linear-gradient(180deg, rgba(0,0,0,.15), rgba(0,0,0,.55)), url(/assets/caves/scene-pastel-3d.jpg); }
    body[data-cave-theme="witchy"] .cave-scene { background-image: radial-gradient(85% 95% at 50% 108%, var(--glow), transparent 72%), linear-gradient(180deg, rgba(0,0,0,.15), rgba(0,0,0,.55)), url(/assets/caves/scene-witchy-3d.jpg); }
    body[data-cave-theme="elf"] .cave-scene { background-image: radial-gradient(85% 95% at 50% 108%, var(--glow), transparent 72%), linear-gradient(180deg, rgba(0,0,0,.15), rgba(0,0,0,.55)), url(/assets/caves/scene-elf-3d.jpg); }
    body[data-cave-theme="cute"] .cave-scene { background-image: radial-gradient(85% 95% at 50% 108%, var(--glow), transparent 72%), linear-gradient(180deg, rgba(0,0,0,.15), rgba(0,0,0,.55)), url(/assets/caves/scene-cute-3d.jpg); }
    body[data-cave-theme="mancave"] .cave-scene { background-image: radial-gradient(85% 95% at 50% 108%, var(--glow), transparent 72%), linear-gradient(180deg, rgba(0,0,0,.15), rgba(0,0,0,.55)), url(/assets/caves/scene-mancave-3d.jpg); }
    body[data-cave-theme="beach"] .cave-scene { background-image: radial-gradient(85% 95% at 50% 108%, var(--glow), transparent 72%), linear-gradient(180deg, rgba(0,0,0,.15), rgba(0,0,0,.55)), url(/assets/caves/scene-beach-3d.jpg); }
    body[data-cave-theme="winter"] .cave-scene { background-image: radial-gradient(85% 95% at 50% 108%, var(--glow), transparent 72%), linear-gradient(180deg, rgba(0,0,0,.15), rgba(0,0,0,.55)), url(/assets/caves/scene-winter-3d.jpg); }
    body[data-cave-theme="cosmic"] .cave-scene { background-image: radial-gradient(85% 95% at 50% 108%, var(--glow), transparent 72%), linear-gradient(180deg, rgba(0,0,0,.15), rgba(0,0,0,.55)), url(/assets/caves/scene-cosmic-3d.jpg); }
    body[data-cave-theme="jungle"] .cave-scene { background-image: radial-gradient(85% 95% at 50% 108%, var(--glow), transparent 72%), linear-gradient(180deg, rgba(0,0,0,.15), rgba(0,0,0,.55)), url(/assets/caves/scene-jungle-3d.jpg); }
    body[data-cave-theme="den"] .cave-scene { background-image: radial-gradient(85% 95% at 50% 108%, var(--glow), transparent 72%), linear-gradient(180deg, rgba(0,0,0,.15), rgba(0,0,0,.55)), url(/assets/caves/scene-den-3d.jpg); }
    body[data-cave-theme="grotto"] .cave-scene { background-image: radial-gradient(85% 95% at 50% 108%, var(--glow), transparent 72%), linear-gradient(180deg, rgba(0,0,0,.15), rgba(0,0,0,.55)), url(/assets/caves/scene-grotto-3d.jpg); }
    body[data-cave-theme="lookout"] .cave-scene { background-image: radial-gradient(85% 95% at 50% 108%, var(--glow), transparent 72%), linear-gradient(180deg, rgba(0,0,0,.15), rgba(0,0,0,.55)), url(/assets/caves/scene-lookout-3d.jpg); }
    body[data-cave-theme="arch"] .cave-scene { background-image: radial-gradient(85% 95% at 50% 108%, var(--glow), transparent 72%), linear-gradient(180deg, rgba(0,0,0,.15), rgba(0,0,0,.55)), url(/assets/caves/scene-arch-3d.jpg); }
    body[data-cave-theme="midnight"] .cave-scene { background-image: radial-gradient(85% 95% at 50% 108%, var(--glow), transparent 72%), linear-gradient(180deg, rgba(15,15,50,.45), rgba(5,5,20,.60)), url(/assets/caves/theme-forest.jpg); }
    body[data-cave-theme="golden"] .cave-scene { background-image: radial-gradient(85% 95% at 50% 108%, var(--glow), transparent 72%), linear-gradient(180deg, rgba(255,170,60,.30), rgba(120,60,0,.45)), url(/assets/caves/theme-arch.jpg); }
    body[data-cave-theme="misty"] .cave-scene { background-image: radial-gradient(85% 95% at 50% 108%, var(--glow), transparent 72%), linear-gradient(180deg, rgba(200,220,220,.30), rgba(120,140,140,.45)), url(/assets/caves/theme-grotto.jpg); }
    body[data-cave-theme="ember"] .cave-scene { background-image: radial-gradient(85% 95% at 50% 108%, var(--glow), transparent 72%), linear-gradient(180deg, rgba(255,90,20,.30), rgba(80,20,0,.50)), url(/assets/caves/theme-den.jpg); }
    body[data-cave-theme="aurora"] .cave-scene { background-image: radial-gradient(85% 95% at 50% 108%, var(--glow), transparent 72%), linear-gradient(180deg, rgba(80,255,170,.22), rgba(40,20,90,.50)), url(/assets/caves/theme-cosmic.jpg); }
    body[data-cave-theme="royal"] .cave-scene { background-image: radial-gradient(85% 95% at 50% 108%, var(--glow), transparent 72%), linear-gradient(180deg, rgba(255,215,120,.30), rgba(90,60,0,.45)), url(/assets/caves/theme-cozy.jpg); }
    body[data-cave-theme="halloween"] .cave-scene { background-image: radial-gradient(85% 95% at 50% 108%, var(--glow), transparent 72%), linear-gradient(180deg, rgba(0,0,0,.15), rgba(0,0,0,.55)), url(/assets/caves/scene-halloween-3d.jpg); }
    body[data-cave-theme="christmas"] .cave-scene { background-image: radial-gradient(85% 95% at 50% 108%, var(--glow), transparent 72%), linear-gradient(180deg, rgba(0,0,0,.15), rgba(0,0,0,.55)), url(/assets/caves/scene-christmas-bear-3d.jpg); }
    /* Add-on rooms: one full 3D scene each, shown when a room tab is
       active. A room never shows pasted decor or furniture. */
    body[data-cave-room="kitchen"] .cave-scene { background-image: radial-gradient(85% 95% at 50% 108%, var(--glow), transparent 72%), linear-gradient(180deg, rgba(0,0,0,.15), rgba(0,0,0,.55)), url(/assets/caves/scene-room-kitchen-3d.jpg); }
    body[data-cave-room="bedroom"] .cave-scene { background-image: radial-gradient(85% 95% at 50% 108%, var(--glow), transparent 72%), linear-gradient(180deg, rgba(0,0,0,.15), rgba(0,0,0,.55)), url(/assets/caves/scene-room-bedroom-3d.jpg); }
    body[data-cave-room="pantry"] .cave-scene { background-image: radial-gradient(85% 95% at 50% 108%, var(--glow), transparent 72%), linear-gradient(180deg, rgba(0,0,0,.15), rgba(0,0,0,.55)), url(/assets/caves/scene-room-pantry-3d.jpg); }
    body[data-cave-room="games"] .cave-scene { background-image: radial-gradient(85% 95% at 50% 108%, var(--glow), transparent 72%), linear-gradient(180deg, rgba(0,0,0,.15), rgba(0,0,0,.55)), url(/assets/caves/scene-room-games-3d.jpg); }
    body[data-cave-room="bath"] .cave-scene { background-image: radial-gradient(85% 95% at 50% 108%, var(--glow), transparent 72%), linear-gradient(180deg, rgba(0,0,0,.15), rgba(0,0,0,.55)), url(/assets/caves/scene-room-bath-3d.jpg); }
    body[data-cave-room="library"] .cave-scene { background-image: radial-gradient(85% 95% at 50% 108%, var(--glow), transparent 72%), linear-gradient(180deg, rgba(0,0,0,.15), rgba(0,0,0,.55)), url(/assets/caves/scene-room-library-3d.jpg); }
    /* Luxury rooms: same one-image rule, gold-leaning glow each. */
    body[data-cave-room="royal"] .cave-scene { background-image: radial-gradient(85% 95% at 50% 108%, var(--glow), transparent 72%), linear-gradient(180deg, rgba(0,0,0,.15), rgba(0,0,0,.55)), url(/assets/caves/scene-room-royal-3d.jpg); }
    body[data-cave-room="spa"] .cave-scene { background-image: radial-gradient(85% 95% at 50% 108%, var(--glow), transparent 72%), linear-gradient(180deg, rgba(0,0,0,.15), rgba(0,0,0,.55)), url(/assets/caves/scene-room-spa-3d.jpg); }
    body[data-cave-room="wine"] .cave-scene { background-image: radial-gradient(85% 95% at 50% 108%, var(--glow), transparent 72%), linear-gradient(180deg, rgba(0,0,0,.15), rgba(0,0,0,.55)), url(/assets/caves/scene-room-wine-3d.jpg); }
    body[data-cave-room="observatory"] .cave-scene { background-image: radial-gradient(85% 95% at 50% 108%, var(--glow), transparent 72%), linear-gradient(180deg, rgba(0,0,0,.15), rgba(0,0,0,.55)), url(/assets/caves/scene-room-observatory-3d.jpg); }
    body[data-cave-room] .cave-decor { display: none; }
    body[data-cave-theme="cozy"] { background-image: linear-gradient(180deg, rgba(20,12,6,.45), rgba(10,8,6,.85)), url(/assets/caves/scene-cozy-3d.jpg); background-size: cover; background-position: center 25%; background-attachment: fixed; background-color: var(--bg); }
    body[data-cave-theme="forest"] { background-image: linear-gradient(180deg, rgba(10,20,12,.45), rgba(8,10,8,.85)), url(/assets/caves/scene-forest-3d.jpg); background-size: cover; background-position: center 25%; background-attachment: fixed; background-color: var(--bg); }
    body[data-cave-theme="neon"] { background-image: linear-gradient(180deg, rgba(20,12,40,.45), rgba(10,8,14,.85)), url(/assets/caves/scene-neon-3d.jpg); background-size: cover; background-position: center 25%; background-attachment: fixed; background-color: var(--bg); }
    body[data-cave-theme="pastel"] { background-image: linear-gradient(180deg, rgba(30,25,35,.45), rgba(12,10,14,.85)), url(/assets/caves/scene-pastel-3d.jpg); background-size: cover; background-position: center 25%; background-attachment: fixed; background-color: var(--bg); }
    body[data-cave-theme="witchy"] { background-image: linear-gradient(180deg, rgba(18,12,30,.45), rgba(8,8,14,.85)), url(/assets/caves/scene-witchy-3d.jpg); background-size: cover; background-position: center 25%; background-attachment: fixed; background-color: var(--bg); }
    body[data-cave-theme="elf"] { background-image: linear-gradient(180deg, rgba(12,26,18,.45), rgba(8,12,10,.85)), url(/assets/caves/scene-elf-3d.jpg); background-size: cover; background-position: center 25%; background-attachment: fixed; background-color: var(--bg); }
    body[data-cave-theme="cute"] { background-image: linear-gradient(180deg, rgba(35,20,30,.45), rgba(14,10,12,.85)), url(/assets/caves/scene-cute-3d.jpg); background-size: cover; background-position: center 25%; background-attachment: fixed; background-color: var(--bg); }
    body[data-cave-theme="mancave"] { background-image: linear-gradient(180deg, rgba(22,16,10,.45), rgba(10,8,6,.85)), url(/assets/caves/scene-mancave-3d.jpg); background-size: cover; background-position: center 25%; background-attachment: fixed; background-color: var(--bg); }
    body[data-cave-theme="beach"] { background-image: linear-gradient(180deg, rgba(14,32,38,.45), rgba(8,12,14,.85)), url(/assets/caves/scene-beach-3d.jpg); background-size: cover; background-position: center 25%; background-attachment: fixed; background-color: var(--bg); }
    body[data-cave-theme="winter"] { background-image: linear-gradient(180deg, rgba(12,22,30,.45), rgba(8,10,14,.85)), url(/assets/caves/scene-winter-3d.jpg); background-size: cover; background-position: center 25%; background-attachment: fixed; background-color: var(--bg); }
    body[data-cave-theme="cosmic"] { background-image: linear-gradient(180deg, rgba(10,12,30,.45), rgba(6,8,14,.85)), url(/assets/caves/scene-cosmic-3d.jpg); background-size: cover; background-position: center 25%; background-attachment: fixed; background-color: var(--bg); }
    body[data-cave-theme="jungle"] { background-image: linear-gradient(180deg, rgba(10,26,12,.45), rgba(8,12,8,.85)), url(/assets/caves/scene-jungle-3d.jpg); background-size: cover; background-position: center 25%; background-attachment: fixed; background-color: var(--bg); }
    body[data-cave-theme="den"] { background-image: linear-gradient(180deg, rgba(24,16,10,.45), rgba(10,8,6,.85)), url(/assets/caves/scene-den-3d.jpg); background-size: cover; background-position: center 25%; background-attachment: fixed; background-color: var(--bg); }
    body[data-cave-theme="grotto"] { background-image: linear-gradient(180deg, rgba(12,26,24,.45), rgba(8,12,12,.85)), url(/assets/caves/scene-grotto-3d.jpg); background-size: cover; background-position: center 25%; background-attachment: fixed; background-color: var(--bg); }
    body[data-cave-theme="lookout"] { background-image: linear-gradient(180deg, rgba(20,26,32,.45), rgba(8,10,14,.85)), url(/assets/caves/scene-lookout-3d.jpg); background-size: cover; background-position: center 25%; background-attachment: fixed; background-color: var(--bg); }
    body[data-cave-theme="arch"] { background-image: linear-gradient(180deg, rgba(26,20,14,.45), rgba(10,8,6,.85)), url(/assets/caves/scene-arch-3d.jpg); background-size: cover; background-position: center 25%; background-attachment: fixed; background-color: var(--bg); }
    body[data-cave-theme="midnight"] { background-image: linear-gradient(180deg, rgba(15,15,50,.45), rgba(5,5,20,.85)), url(/assets/caves/theme-forest.jpg); background-size: cover; background-position: center 25%; background-attachment: fixed; background-color: var(--bg); }
    body[data-cave-theme="golden"] { background-image: linear-gradient(180deg, rgba(255,170,60,.35), rgba(120,60,0,.80)), url(/assets/caves/theme-arch.jpg); background-size: cover; background-position: center 25%; background-attachment: fixed; background-color: var(--bg); }
    body[data-cave-theme="misty"] { background-image: linear-gradient(180deg, rgba(200,220,220,.35), rgba(120,140,140,.80)), url(/assets/caves/theme-grotto.jpg); background-size: cover; background-position: center 25%; background-attachment: fixed; background-color: var(--bg); }
    body[data-cave-theme="ember"] { background-image: linear-gradient(180deg, rgba(255,90,20,.35), rgba(80,20,0,.80)), url(/assets/caves/theme-den.jpg); background-size: cover; background-position: center 25%; background-attachment: fixed; background-color: var(--bg); }
    body[data-cave-theme="aurora"] { background-image: linear-gradient(180deg, rgba(80,255,170,.25), rgba(40,20,90,.80)), url(/assets/caves/theme-cosmic.jpg); background-size: cover; background-position: center 25%; background-attachment: fixed; background-color: var(--bg); }
    body[data-cave-theme="royal"] { background-image: linear-gradient(180deg, rgba(255,215,120,.35), rgba(90,60,0,.80)), url(/assets/caves/theme-cozy.jpg); background-size: cover; background-position: center 25%; background-attachment: fixed; background-color: var(--bg); }
    body[data-cave-theme="halloween"] { background-image: linear-gradient(180deg, rgba(26,14,6,.45), rgba(10,6,4,.85)), url(/assets/caves/scene-halloween-3d.jpg); background-size: cover; background-position: center 25%; background-attachment: fixed; background-color: var(--bg); }
    body[data-cave-theme="christmas"] { background-image: linear-gradient(180deg, rgba(15,28,34,.45), rgba(8,12,14,.85)), url(/assets/caves/scene-christmas-bear-3d.jpg); background-size: cover; background-position: center 25%; background-attachment: fixed; background-color: var(--bg); }
    * { box-sizing: border-box; }
    body { margin: 0; color: var(--text); font: 500 1rem/1.45 system-ui, -apple-system, sans-serif;
      background:
        radial-gradient(120% 55% at 50% 0%, rgba(243, 206, 138, .12), transparent 62%),
        linear-gradient(180deg, rgba(16, 11, 7, .82), rgba(10, 7, 4, .94)),
        url('/assets/textures/wood.jpg') center top / 680px auto repeat;
      background-color: #120c07;
    }
    body::before { content: ""; position: fixed; inset: 0; pointer-events: none; z-index: 0;
      box-shadow: inset 0 0 140px rgba(0,0,0,.65);
    }
    main { max-width: 540px; margin: 0 auto; padding: 24px 16px 120px; position: relative; z-index: 1; }
    header {
      text-align: center; margin-bottom: 18px; padding: 20px 16px 16px; border-radius: 20px;
      background: linear-gradient(160deg, rgba(46, 30, 20, .92), rgba(22, 14, 9, .96)), url('/assets/textures/wood.jpg') center/cover;
      border: 1px solid rgba(243, 206, 138, .36);
      box-shadow: 0 16px 36px rgba(0,0,0,.48), inset 0 1px 0 rgba(255,225,175,.14);
    }
    .bear { width: 72px; height: 72px; border-radius: 50%; object-fit: cover; box-shadow: 0 0 0 3px rgba(243, 206, 138, .55), 0 10px 22px rgba(0,0,0,.5); }
    h1 { font-size: 1.6rem; line-height: 1.2; margin: 12px 0 4px; overflow-wrap: anywhere; color: #fff5e1; }
    .handle { color: var(--gold); font-weight: 700; }
    .lead { color: var(--dim); margin: 6px 0 0; }
    body[data-cave-theme] {
      background-image:
        radial-gradient(120% 55% at 50% 0%, rgba(243, 206, 138, .12), transparent 62%),
        linear-gradient(180deg, rgba(16, 11, 7, .82), rgba(10, 7, 4, .94)),
        url('/assets/textures/wood.jpg');
      background-size: auto, auto, 680px auto;
      background-repeat: no-repeat, no-repeat, repeat;
      background-attachment: scroll;
    }
    .cave-scene { position: relative; aspect-ratio: 4 / 3; margin-top: 16px; border-radius: 16px; overflow: hidden;
      background: var(--card);
      background-size: cover; background-position: center 30%;
      border: 1px solid rgba(243, 206, 138, .44);
      box-shadow: inset 0 0 0 1px rgba(255,255,255,.07), inset 0 -40px 80px rgba(0,0,0,.45), 0 14px 34px rgba(0,0,0,.45);
    }
    .cave-scene::after { content: ""; position: absolute; inset: 0; pointer-events: none; z-index: 2;
      background: radial-gradient(75% 70% at 50% 85%, var(--glow, rgba(255,150,60,.26)), transparent 70%);
      animation: cave-ambient-pulse 4.2s ease-in-out infinite alternate;
    }
    @keyframes cave-ambient-pulse { from { opacity: .45; } to { opacity: .95; } }
    @media (prefers-reduced-motion: reduce) { .cave-scene::after { animation: none; } }
    .cave-scene-video { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; object-position: center 30%; z-index: 1; }
    body[data-cave-room] .cave-scene-video { display: none; }
    @media (prefers-reduced-motion: reduce) { .cave-scene-video { display: none; } }
    .cave-decor { position: absolute; inset: 0; pointer-events: none; z-index: 3; }
    .cave-room-tabs { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 12px; }
    .cave-room-tab { border: 1px solid rgba(243,206,138,.28); background: rgba(28,18,11,.72); color: var(--text); border-radius: 999px; padding: 7px 14px; font-size: .85rem; cursor: pointer; }
    .cave-room-tab.on { background: linear-gradient(180deg, #ffedb5, #f5b942); border-color: transparent; color: #2a180a; font-weight: 800; }
    .cave-decor-item, .cave-cutout-item { position: absolute; object-fit: contain; border-radius: 0; box-shadow: none; background: transparent; filter: drop-shadow(0 6px 12px rgba(0,0,0,.72)) brightness(.94) contrast(1.04); }
    .decor-lights { left: 4%; top: 0; width: 92%; height: 22%; object-fit: cover; z-index: 4; mix-blend-mode: screen; filter: drop-shadow(0 0 8px rgba(255,200,90,.65)); }
    .decor-chandelier { left: 38%; top: 0; width: 24%; height: 22%; z-index: 4; }
    .decor-lantern { left: 44%; top: 1%; width: 12%; aspect-ratio: 1; z-index: 4; }
    .decor-shelf { right: 4%; top: 16%; width: 24%; aspect-ratio: 1; z-index: 1; }
    .decor-posters { left: 4%; top: 16%; width: 22%; aspect-ratio: 1; z-index: 1; }
    .decor-trophy { right: 4%; bottom: 32%; width: 20%; aspect-ratio: 1; z-index: 1; }
    .decor-plant { left: 2%; bottom: 2%; width: 16%; aspect-ratio: 1; z-index: 3; }
    .decor-fireplace { left: 2%; bottom: 6%; width: 26%; aspect-ratio: 1; z-index: 1; }
    .decor-throne { left: 36%; bottom: 8%; width: 26%; aspect-ratio: 1; z-index: 1; }
    .decor-barcart { right: 3%; bottom: 3%; width: 20%; aspect-ratio: 1; z-index: 2; }
    .decor-campfire { left: 72%; bottom: 2%; width: 16%; aspect-ratio: 1; z-index: 3; }
    .decor-crystal { left: 86%; bottom: 1%; width: 12%; aspect-ratio: 1; z-index: 3; }
    .decor-candle { left: 63%; bottom: 1%; width: 9%; aspect-ratio: 1; z-index: 3; }
    .decor-honeypot { left: 19%; bottom: 1%; width: 11%; aspect-ratio: 1; z-index: 3; }
    .decor-mushroom { left: 3%; bottom: 1%; width: 12%; aspect-ratio: 1; z-index: 3; }
    .decor-picnic { left: 72%; bottom: 1%; width: 22%; height: 14%; z-index: 3; }
    .decor-rug { left: 18%; bottom: 0; width: 64%; height: 11%; z-index: 0; }
    .furn-couch { left: 35%; bottom: 4%; width: 28%; aspect-ratio: 4 / 3; z-index: 2; }
    .furn-bed { right: 2%; bottom: 4%; width: 28%; aspect-ratio: 4 / 3; z-index: 2; }
    .furn-table { left: 40%; bottom: 1%; width: 20%; aspect-ratio: 4 / 3; z-index: 3; }
    .furn-lamp { right: 6%; bottom: 28%; width: 14%; aspect-ratio: 1; z-index: 4; }
    .furn-fridge { right: 2%; bottom: 4%; width: 18%; aspect-ratio: 3 / 4; z-index: 2; }
    .furn-sink { left: 3%; bottom: 3%; width: 20%; aspect-ratio: 4 / 3; z-index: 2; }
    .cave-caption { display: flex; justify-content: space-between; align-items: center; gap: 10px; margin-top: 10px; flex-wrap: wrap; }
    .cave-theme { color: var(--dim); font-size: .85rem; }
    .cave-points { color: var(--gold); font-weight: 800; font-size: .9rem; text-shadow: 0 2px 8px rgba(0,0,0,.5); }
    .cave-3d-btn { padding: 7px 14px; border-radius: 999px; border: 1.5px solid #4d2c12; background: linear-gradient(180deg, #ffe4a3 0%, #efb34a 52%, #c98526 100%); color: #241306; font: inherit; font-size: .8rem; font-weight: 800; cursor: pointer; box-shadow: 0 3px 0 #4d2c12, 0 5px 14px rgba(0,0,0,.48), inset 0 1px 0 rgba(255,255,255,.65); transition: transform .12s ease, box-shadow .12s ease, filter .12s ease; }
    .cave-3d-btn:hover { transform: translateY(-1px); filter: brightness(1.06); }
    .cave-3d-btn:active { transform: translateY(2px); box-shadow: 0 1px 0 #4d2c12, 0 2px 6px rgba(0,0,0,.4); }
    #cave-feed-btn { background: linear-gradient(180deg, #529c4a 0%, #326e2d 54%, #204a1c 100%); color: #fff8ea; border-color: #153312; box-shadow: 0 3px 0 #153312, 0 5px 14px rgba(0,0,0,.5), inset 0 1px 0 rgba(255,255,255,.35); }
    #cave-feed-btn:active { box-shadow: 0 1px 0 #153312, 0 2px 6px rgba(0,0,0,.4); }
    .cave3d-canvas { position: absolute; inset: 0; width: 100% !important; height: 100% !important; z-index: 4; display: block; cursor: grab; }
    .cave3d-canvas:active { cursor: grabbing; }
    .cave-vote { text-align: center; margin-top: 14px; }
    .cave-vote button { border: 1px solid #4d2c12; border-radius: 999px; padding: 10px 20px; background: linear-gradient(180deg, #f3ce8a, #d89e4e); color: #2a180a; font-weight: 800; font-size: .95rem; cursor: pointer; box-shadow: 0 4px 12px rgba(0,0,0,.35); }
    .cave-vote-count { color: var(--dim); font-size: .82rem; margin-top: 6px; }
    .cave-gift { text-align: center; margin-top: 14px; }
    .cave-gift h2 { font-size: 1rem; margin: 0 0 4px; }
    .cave-gift p { color: var(--dim); font-size: .85rem; margin: 0 0 10px; }
    .cave-gift-row { display: flex; flex-wrap: wrap; gap: 8px; justify-content: center; }
    .cave-gift-chip { border: 1px solid rgba(243,206,138,.28); background: linear-gradient(160deg, rgba(48,31,20,.90), rgba(24,15,10,.95)), url('/assets/textures/wood.jpg') center/cover; color: var(--text); border-radius: 999px; padding: 5px 12px 5px 5px; font-size: .85rem; cursor: pointer; display: inline-flex; align-items: center; gap: 6px; }
    .cave-gift-chip img { width: 28px; height: 28px; object-fit: cover; border-radius: 8px; }
    .cave-gift-chip:disabled { opacity: .55; cursor: default; }
    .cave-gift-note { color: var(--dim); font-size: .82rem; margin-top: 8px; }
    .cave-picks-filters { display: flex; flex-wrap: wrap; gap: 6px; margin: 0 0 12px; grid-column: 1 / -1; }
    .cave-filter-pill { flex-shrink: 0; border: 1px solid rgba(243,206,138,.28); background: rgba(28,18,11,.78); color: var(--dim); border-radius: 999px; padding: 6px 12px; font-size: .8rem; font-weight: 700; cursor: pointer; }
    .cave-filter-pill.on { background: linear-gradient(180deg, #f3ce8a, #d89e4e); color: #2a180a; border-color: #4d2c12; font-weight: 800; }
    .makes { margin-top: 26px; }
    .makes h2 { font-size: 1.25rem; margin: 0 0 2px; }
    .makes-sub { color: var(--dim); font-size: .88rem; margin: 0 0 12px; }
    .wants { margin-top: 26px; }
    .wants h2 { font-size: 1.25rem; margin: 0 0 2px; }
    .wants-sub { color: var(--dim); font-size: .88rem; margin: 0 0 12px; }
    .want-add, .pick-save { display: inline-block; margin-top: 8px; padding: 7px 14px; border: 1px solid var(--gold); border-radius: 999px; color: var(--gold); font-weight: 700; font-size: .84rem; text-decoration: none; }
    .spot-claim { display: inline-block; margin-top: 8px; font-size: .78rem; color: var(--dim); text-decoration: underline; text-underline-offset: 3px; }
    .want-add + .spot-claim, .pick-save + .spot-claim { margin-left: 10px; }
    .owner-add-row { margin: 2px 0 12px; grid-column: 1 / -1; }
    .owner-add-btn { display: inline-block; padding: 7px 14px; border: 1px solid var(--gold); border-radius: 999px; color: var(--gold); font-weight: 700; font-size: .84rem; text-decoration: none; }
    .owner-add-btn:active { transform: translateY(1px); }
    .owner-edit-row { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 10px; }
    .owner-edit-btn { display: inline-block; padding: 6px 12px; border: 1px solid var(--gold); border-radius: 999px; color: var(--gold); font-weight: 700; font-size: .8rem; text-decoration: none; }
    .owner-edit-btn:active { transform: translateY(1px); }
    .owner-edit-danger { border-color: var(--dim); color: var(--dim); }
    .want-add:active, .pick-save:active { transform: translateY(1px); }
    .make-again { display: inline-block; background: var(--gold); color: #1b130b; font-weight: 800; font-size: .72rem; border-radius: 999px; padding: 2px 9px; margin-left: 6px; vertical-align: 2px; }
    .make-notes { font-size: .84rem; margin-top: 3px; white-space: pre-wrap; overflow-wrap: anywhere; }
    .make-link { font-size: .84rem; font-weight: 700; color: var(--gold); }
    .spots { display: grid; gap: 10px; }
    .spot { display: flex; gap: 12px; align-items: center; background: linear-gradient(160deg, rgba(46,30,20,.90), rgba(22,14,9,.95)), url('/assets/textures/wood.jpg') center/cover; border: 1px solid rgba(243,206,138,.26); border-radius: 14px; padding: 12px; box-shadow: 0 6px 16px rgba(0,0,0,.32); }
    .ph { width: 64px; height: 64px; flex-shrink: 0; border-radius: 10px; background: rgba(243,206,138,.10); border: 1px solid rgba(243,206,138,.28); color: var(--gold); display: grid; place-items: center; overflow: hidden; }
    .ph img { width: 100%; height: 100%; object-fit: cover; }
    .body { min-width: 0; flex: 1; }
    .name { font-weight: 800; overflow-wrap: anywhere; }
    .meta { font-size: .8rem; color: var(--dim); }
    .stars { color: var(--gold); letter-spacing: 1px; }
    .get { font-size: .84rem; margin-top: 3px; }
    .get b { color: var(--gold); }
    .skip { font-size: .8rem; color: var(--dim); }
    .empty { background: linear-gradient(160deg, rgba(46,30,20,.90), rgba(22,14,9,.95)), url('/assets/textures/wood.jpg') center/cover; border: 1px solid rgba(243,206,138,.26); border-radius: 14px; padding: 16px; text-align: center; color: var(--dim); }
    .cta { position: fixed; left: 0; right: 0; bottom: 0; z-index: 50; padding: 14px 16px calc(12px + env(safe-area-inset-bottom, 0px)); background: linear-gradient(transparent, rgba(12, 8, 5, .96) 36%); }
    .cta a { display: block; max-width: 520px; margin: 0 auto; padding: 14px 16px; border-radius: 14px; background: linear-gradient(180deg, #f3ce8a, #d89e4e); color: #2a180a; border: 1px solid #4d2c12; font-weight: 800; font-size: 1rem; text-align: center; text-decoration: none; box-shadow: 0 8px 20px rgba(0,0,0,.45), inset 0 1px 0 rgba(255,244,214,.45); }
    .cta small { display: block; text-align: center; color: var(--dim); font-size: .78rem; margin-top: 6px; }
    .home { display: block; text-align: center; margin-top: 24px; color: var(--gold); }
    .cave-home-row { text-align: left; padding-top: calc(14px + env(safe-area-inset-top, 0px)); margin-bottom: 14px; }
    .cave-home { display: inline-flex; align-items: center; min-height: 44px; box-sizing: border-box; padding: 10px 20px; border-radius: 999px; background: linear-gradient(180deg, #f3ce8a, #d89e4e); color: #2a180a; border: 1px solid #4d2c12; font-weight: 800; font-size: .96rem; text-decoration: none; box-shadow: 0 6px 16px rgba(0,0,0,.4), inset 0 1px 0 rgba(255,244,214,.45); }
    html { scroll-behavior: smooth; }
    @media (prefers-reduced-motion: reduce) { html { scroll-behavior: auto; } }
    .cave-jump { display: flex; gap: 10px; margin: 2px 0 16px; }
    .cave-jump a { position: relative; overflow: hidden; flex: 1 1 0; display: flex; align-items: center; justify-content: center; min-height: 48px; padding: 10px 8px; border-radius: 14px; text-decoration: none; text-align: center; font-weight: 800; font-size: .95rem; color: #fff5e1; white-space: nowrap;
      background: linear-gradient(160deg, rgba(64, 38, 18, .94), rgba(34, 20, 10, .96)), url('/assets/textures/wood.jpg') center/cover;
      border: 1px solid rgba(243, 206, 138, .44);
      box-shadow: inset 0 1px 0 rgba(255, 225, 175, .18), 0 6px 16px rgba(0,0,0,.38); }
    .cave-jump a:active { transform: translateY(1px); }
    .cave-jump.three a { font-size: .88rem; padding: 10px 4px; }
    #where-i-ate, #want-to-try, #what-i-cooked { scroll-margin-top: 20px; }
    .cave-share { margin: 0 0 18px; }
    .cave-share-btn { position: relative; overflow: hidden; width: 100%; min-height: 48px; padding: 12px 14px; border: 1px solid #4d2c12; border-radius: 14px; font: inherit; font-weight: 800; font-size: 1rem; color: #2a180a; cursor: pointer;
      background: linear-gradient(180deg, #f3ce8a 0%, #d89e4e 100%);
      box-shadow: inset 0 1px 0 rgba(255,244,214,.55), 0 8px 20px rgba(0,0,0,.4); }
    .cave-share-btn:active { transform: translateY(1px); }
    .cave-share-note { text-align: center; color: var(--dim); font-size: .82rem; margin-top: 8px; }
    .cave-share-note:empty { margin-top: 0; }
    .follow-top { margin: 0 0 18px; }
    .follow-top-btn { display: block; padding: 14px 16px; border-radius: 14px; text-align: center; text-decoration: none;
      font-weight: 800; font-size: 1.04rem; color: #2a180a; border: 1px solid #4d2c12;
      background: linear-gradient(180deg, #f3ce8a 0%, #d89e4e 100%);
      box-shadow: inset 0 1px 0 rgba(255,244,214,.55), 0 8px 20px rgba(0,0,0,.4); }
    .follow-top-btn:active { transform: translateY(1px); }
    @media (min-width: 860px) {
      main { max-width: 960px; }
      header, .follow-top, .cave-jump, .cave-share, .cave-vote, .cave-gift { max-width: 580px; margin-left: auto; margin-right: auto; }
      .spots { grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px; }
    }
  </style>
</head>
<body data-cave-theme="${esc(theme)}">
${body}
</body>
</html>`);
}

function notFound (res) {
  return page(res, 404, {
    title: 'Feed The Bear',
    description: 'Save the places you want to eat and what to order there.',
    body: `<main><header><img class="bear" src="/feedbear-sm.jpg" alt="" /><h1>This page isn't here</h1>
      <p class="lead">The username may have changed, or its page isn't public.</p></header>
      <a class="home" href="/?about=1">What is Feed The Bear?</a></main>`,
  });
}

module.exports = async function handler (req, res) {
  if (req.method !== 'GET') { res.setHeader('Allow', 'GET'); return res.status(405).send('Method not allowed'); }
  const handle = String(req.query?.h || '').trim().replace(/^@/, '').toLowerCase();
  if (!HANDLE_RE.test(handle)) return notFound(res);
  const ip = String(req.headers?.['x-forwarded-for'] || '').split(',')[0].trim() || 'unknown';
  try {
    if (await overLimit(`creator:${ip}`, 60, 600)) {
      res.setHeader('Retry-After', '600');
      return res.status(429).send('Slow down a little and try again soon.');
    }
    const db = getAdmin().firestore();
    const ref = db.doc(`handles/${handle}`);
    const h = (await ref.get()).data();
    if (!h?.public || !h.uid || !h.id) return notFound(res);
    const profile = (await db.doc(`profiles/${h.id}`).get()).data();
    if (!profile || profile.uid !== h.uid) return notFound(res);
    // Counted for the creator ("120 visits"). Approximate is fine.
    ref.set({ ...h, views: (Number(h.views) || 0) + 1 }).catch(() => {});

    const name = str(profile.u || h.u || handle, 30);
    const picks = cleanPicks(profile.profile?.picks);
    // Wants ride the published payload (profile.wants, built by the app
    // from the same list). Until a phone on the build that publishes
    // them republishes, the field is simply absent - so when it is, fall
    // back to her synced restaurant list, the way the saved profile
    // already stands in for the cave below. The two sources are the
    // same list, so they agree; a failed read must never break the page.
    let wants = cleanWants(profile.profile?.wants);
    if (!wants.length) {
      try {
        const snap = await db.collection(`users/${h.uid}/restaurants`).get();
        const synced = snap.docs.map(d => d.data())
          .filter(r => r && r.status === 'want-to-try')
          .sort((a, b) => String(b.dateAdded || '').localeCompare(String(a.dateAdded || '')))
          .map(r => ({ n: r.name, c: r.cuisine, a: r.address, p: r.photo }));
        wants = cleanWants(synced);
      } catch { wants = []; }
    }
    const orders = picks.reduce((n, p) => n + p.g.length, 0);
    // The cave (theme + decorations) rides in the live profile — but that
    // doc is published with a full overwrite from whatever the phone had
    // at the time, so one publish from a device that hadn't loaded the
    // saved cave yet wipes it back to the cozy default (and the points
    // with it), and the page then shows the default until a good publish
    // lands. The profile under users/{uid}/meta/profile is the source of
    // truth: it is merge-written, keyed by the stable uid (not the share
    // id, which can change), and it carries the saved cave, the points
    // total, and the photo. Read it and let it win whenever the live
    // profile has fallen back to the default. A failed read must never
    // break the page: live-only is the fallback.
    let saved = {};
    try { saved = (await db.doc(`users/${h.uid}/meta/profile`).get()).data() || {}; } catch { saved = {}; }
    const liveCave = normalizeCave(profile.profile?.cave);
    const savedCave = normalizeCave(saved.cave);
    const isDefaultCave = c => c.theme === 'cozy' && c.decor.length === 2 && c.decor[0] === 'lights' && c.decor[1] === 'plant' && !(c.furniture && c.furniture.length);
    const cave = !isDefaultCave(savedCave) ? savedCave : liveCave;
    // The heading is the cave's own name when the owner set one
    // (whichever copy carries it), else the classic "{name}'s cave".
    const caveName = cave.name || liveCave.name || savedCave.name || '';
    const pageTitle = caveName || `${name}'s cave`;
    // Add-on rooms: the union of the saved profile (source of truth) and
    // the live profile publish — rooms are only ever added, never removed,
    // so the union is safe when one publish is stale. Unknown ids drop out.
    const rooms = [...new Set([
      ...(Array.isArray(saved.caveRooms) ? saved.caveRooms : []),
      ...(Array.isArray(profile.profile?.rooms) ? profile.profile.rooms : []),
    ].map(x => String(x)).filter(id => CAVE_ROOMS[id]))];
    // 3D-scene themes show just the one scene image — pasting decor or
    // furniture on top would rebuild the collage. Graded shop themes
    // still show the placed pieces.
    const is3dScene = CAVE_3D_SCENES.has(cave.theme);
    const cutoutSrc = f => '/assets/caves/cutouts/' + String(f || '').replace(/\.jpg$/i, '.png');
    const decorRow = is3dScene ? '' : cave.decor.map(id => `<img class="cave-decor-item decor-${id}" src="${cutoutSrc(CAVE_DECOR_PHOTOS[id])}" alt="${esc(CAVE_DECOR_LABELS[id])}" onerror="this.remove()" />`).join('');
    const furnitureRow = is3dScene ? '' : (cave.furniture || []).map(id => `<img class="cave-decor-item furn-${id}" src="${cutoutSrc(CAVE_FURNITURE_PHOTOS[id])}" alt="${esc(CAVE_FURNITURE_LABELS[id])}" onerror="this.remove()" />`).join('');
    // Christmas only: the hero scene comes alive as a muted looping
    // video laid over the still scene photo. The still stays in place
    // underneath (the theme's background-image) and doubles as the
    // poster, so a visitor whose browser cannot play the video sees
    // exactly the page as it was. No other theme gets the video, and
    // the page backdrop stays the still for every theme.
    const sceneVideo = cave.theme === 'christmas'
      ? '<video class="cave-scene-video" autoplay muted loop playsinline poster="/assets/caves/scene-christmas-bear-3d.jpg" aria-hidden="true"><source src="/assets/caves/scene-christmas-bear-live.mp4" type="video/mp4" /></video>'
      : '';
    const livePts = Math.max(0, Math.floor(Number(profile.profile?.pts) || 0));
    const savedPts = Math.max(0, Math.floor(Number(saved.pts) || 0));
    const cavePts = livePts > 0 ? livePts : savedPts;
    const pointsRow = cavePts > 0 ? `<span class="cave-points">${cavePts} cave point${cavePts === 1 ? '' : 's'}</span>` : '';
    // The header shows the creator's own photo when the saved profile has
    // one (a compressed data URL or an https link); otherwise the bear.
    const photoSrc = (() => {
      const p = String(saved.photo || '');
      if (/^https:\/\//i.test(p) && p.length <= 300) return p;
      if (/^data:image\/(jpeg|png|webp|gif);base64,[A-Za-z0-9+/=]+$/.test(p) && p.length <= 300000) return p;
      return '/feedbear-sm.jpg';
    })();
    const voteBox = `<div class="cave-vote">
  <button type="button" id="cave-vote-btn" data-share="${esc(h.id)}">Love this cave?</button>
  <div id="cave-vote-count" class="cave-vote-count"></div>
</div>
<script>
(function () {
  // The cave owner viewing their own page: no vote button, no gift
  // section, no follow CTA — you can't vote for, gift, or follow your
  // own cave. The page is server-rendered and doesn't know who the
  // viewer is, so the signed-in uid comes from localStorage (the same
  // keys the app uses) and the owner uid is embedded in the page.
  var ownerUid = ${JSON.stringify(h.uid)};
  window.__ftbOwnerUid = ownerUid;
  function signedInUid () {
    try { return localStorage.getItem('ftb_data_owner_v1') || localStorage.getItem('ftb_uid_v1') || ''; } catch (e) { return ''; }
  }
  window.__ftbSignedInUid = signedInUid;
  function isOwner () { var uid = signedInUid(); return !!uid && uid === ownerUid; }
  window.__ftbIsOwner = isOwner;
  // +2 cave points for loving a cave (once per cave per day, only if
  // you're signed into the app on this device). Verified server-side
  // against the vote itself (api/cave-points.js). The gift script below
  // reuses this.
  window.awardCavePoints = function (action, shareId, voterId) {
    try {
      var uid = signedInUid();
      if (!uid) return;
      fetch('/api/cave-points', { method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: action, share: shareId, voter: voterId, uid: uid }) }).catch(function () {});
    } catch (e) { /* private mode */ }
  };
  var btn = document.getElementById('cave-vote-btn');
  var count = document.getElementById('cave-vote-count');
  if (!btn || !count) return;
  var share = btn.getAttribute('data-share');
  var voter = 'anon';
  try {
    voter = localStorage.getItem('ftb_voter_id') || '';
    if (!voter) {
      voter = Array.from(crypto.getRandomValues(new Uint8Array(12)), function (b) { return b.toString(16).padStart(2, '0'); }).join('');
      localStorage.setItem('ftb_voter_id', voter);
    }
  } catch (e) { voter = 'anon'; }
  var voted = false;
  // The owner sees no vote button at all — hide it right away, before
  // the count loads, so it never flashes.
  if (isOwner()) { btn.style.display = 'none'; count.textContent = 'This is your cave'; }
  function render (state) {
    voted = !!state.voted;
    var n = Number(state.count) || 0;
    if (isOwner()) {
      btn.style.display = 'none';
      count.textContent = n === 0 ? 'This is your cave' : 'This is your cave — ' + n + (n === 1 ? ' person loves' : ' people love') + ' this cave';
      return;
    }
    count.textContent = n === 1 ? '1 person loves this cave' : n + ' people love this cave';
    btn.textContent = voted ? 'You love this cave — tap to undo' : 'Love this cave?';
  }
  function load () {
    fetch('/api/cave-vote?share=' + encodeURIComponent(share) + '&voter=' + encodeURIComponent(voter))
      .then(function (r) { return r.json(); }).then(render).catch(function () { if (!isOwner()) count.textContent = ''; });
  }
  btn.addEventListener('click', function () {
    var wasVote = !voted;
    fetch('/api/cave-vote', { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: voted ? 'unvote' : 'vote', share: share, voter: voter, uid: signedInUid() }) })
      .then(function (r) { return r.json(); }).then(function (d) { render(d); if (wasVote && d.voted) awardCavePoints('vote', share, voter); }).catch(function () {});
  });
  load();
})();
</script>`;
    // Leave a gift: a visitor picks one small gift for the cave owner —
    // a food for their pantry or a decor piece for their cave. One gift
    // per visitor per day, free, no account needed (api/cave-gift.js).
    const GIFT_OPTIONS = [
      { kind: 'food', id: 'pie', label: 'Pie', img: '/assets/food/pie.jpg' },
      { kind: 'food', id: 'taco', label: 'Taco', img: '/assets/food/tacos.jpg' },
      { kind: 'food', id: 'donut', label: 'Donut', img: '/assets/food/donut.jpg' },
      { kind: 'food', id: 'pizza', label: 'Pizza', img: '/assets/food/pizza.jpg' },
      { kind: 'decor', id: 'lantern', label: 'Lantern glow', img: '/assets/caves/decor-lantern.jpg' },
      { kind: 'decor', id: 'honeypot', label: 'Honey pot', img: '/assets/caves/decor-honeypot.jpg' },
    ];
    const giftBox = `<div class="cave-gift">
  <h2>Leave a gift</h2>
  <p>Pick one small gift for ${esc(name)} — a food for their pantry or a decor piece for their cave. One gift a day, free.</p>
  <div class="cave-gift-row">${GIFT_OPTIONS.map(g => `<button type="button" class="cave-gift-chip" data-gift-kind="${g.kind}" data-gift-id="${g.id}"><img src="${g.img}" alt="" loading="lazy" onerror="this.style.display='none'" />${esc(g.label)}</button>`).join('')}</div>
  <div id="cave-gift-note" class="cave-gift-note"></div>
</div>
<script>
(function () {
  var chips = document.querySelectorAll('.cave-gift-chip');
  var note = document.getElementById('cave-gift-note');
  if (!chips.length || !note) return;
  var share = ${JSON.stringify(h.id)};
  var voter = 'anon';
  try {
    voter = localStorage.getItem('ftb_voter_id') || '';
    if (!voter) {
      voter = Array.from(crypto.getRandomValues(new Uint8Array(12)), function (b) { return b.toString(16).padStart(2, '0'); }).join('');
      localStorage.setItem('ftb_voter_id', voter);
    }
  } catch (e) { voter = 'anon'; }
  function disable (msg) {
    chips.forEach(function (c) { c.disabled = true; });
    if (msg) note.textContent = msg;
  }
  // The owner can't gift their own cave — gifts come from visitors.
  if (typeof window.__ftbIsOwner === 'function' && window.__ftbIsOwner()) { disable('This is your cave — gifts come from your visitors.'); return; }
  fetch('/api/cave-gift?share=' + encodeURIComponent(share) + '&voter=' + encodeURIComponent(voter))
    .then(function (r) { return r.json(); })
    .then(function (d) { if (d.giftedToday) disable('You already left a gift today — come back tomorrow.'); })
    .catch(function () {});
  chips.forEach(function (chip) {
    chip.addEventListener('click', function () {
      var kind = chip.getAttribute('data-gift-kind');
      var id = chip.getAttribute('data-gift-id');
      fetch('/api/cave-gift', { method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ share: share, voter: voter, uid: (typeof window.__ftbSignedInUid === 'function' ? window.__ftbSignedInUid() : ''), gift: { kind: kind, id: id } }) })
        .then(function (r) { return r.json().then(function (d) { return { status: r.status, d: d }; }); })
        .then(function (res) {
          if (res.status === 200 && res.d.ok) { disable('Gift sent — thanks for making their day!'); if (typeof window.awardCavePoints === 'function') window.awardCavePoints('giftGiven', share, voter); }
          else if (res.d && res.d.error) note.textContent = res.d.error;
          else note.textContent = 'That did not go through. Try again in a moment.';
        })
        .catch(function () { note.textContent = 'That did not go through. Try again in a moment.'; });
    });
  });
})();
</script>`;
    // Room tabs: Living Room (the theme scene) plus every room the owner
    // has earned. Tapping one swaps the scene to that room's 3D picture
    // and the caption to the room's name. No rooms, no tabs.
    const roomTabs = rooms.length ? `<div class="cave-room-tabs"><button type="button" class="cave-room-tab on" data-room="">Living Room</button>${rooms.map(id => `<button type="button" class="cave-room-tab" data-room="${id}">${esc(CAVE_ROOMS[id].label)}</button>`).join('')}</div>
<script>
// The caption sits below the tabs in the page, so wait for the whole
// document before wiring the tabs up — running at parse time would find
// no caption and bail out before attaching anything.
document.addEventListener('DOMContentLoaded', function () {
  var tabs = document.querySelectorAll('.cave-room-tab');
  var label = document.getElementById('cave-caption-label');
  var mainLabel = ${JSON.stringify(CAVE_THEME_LABELS[cave.theme] || 'Cozy Cave')};
  var roomLabels = ${JSON.stringify(Object.fromEntries(rooms.map(id => [id, CAVE_ROOMS[id].label])))};
  if (!tabs.length) return;
  tabs.forEach(function (tab) {
    tab.addEventListener('click', function () {
      var room = tab.getAttribute('data-room');
      if (room) document.body.setAttribute('data-cave-room', room);
      else document.body.removeAttribute('data-cave-room');
      tabs.forEach(function (t) { t.classList.toggle('on', t === tab); });
      if (label) label.textContent = room ? roomLabels[room] : mainLabel;
    });
  });
});
</script>` : '';
    // The app's own profile-link format, so tapping Join follows them with these spots.
    const link = { v: 2, id: str(h.id, 40), u: name, picks, w: [], ts: Date.now() };
    const hash = Buffer.from(JSON.stringify(link), 'utf8').toString('base64');
    const ref2 = /^[A-Za-z0-9]{10,64}$/.test(h.uid) ? `&ref=${encodeURIComponent(h.uid)}` : '';
    const join = `/app.html?accept=1${ref2}&src=${encodeURIComponent(handle)}#profile=${hash}`;

    // Claim this spot: the quiet door for the restaurant itself, on
    // every place card (been and want alike). It carries the place and
    // this cave's handle into the shared claim form (claim.html),
    // locked to this spot. Claiming is free and promises nothing - it
    // is how a business confirms the spot is theirs.
    const claimHref = (n, a) => `/claim.html?from=cave&cave=${encodeURIComponent(handle)}&place=${encodeURIComponent(n)}${a ? `&addr=${encodeURIComponent(a)}` : ''}`;
    const claimLink = (n, a) => `<a class="spot-claim" href="${esc(claimHref(n, a))}">Is this your restaurant? Claim it</a>`;

    // Owner-only edit controls (ftb-v239): one row per place card,
    // rendered hidden and revealed by the same owner script as the
    // add rows - visitors never see them. Each routes into the app
    // with a launch action, where the edit form, the list move and
    // the delete run through the exact functions Lists uses; the
    // cave page never writes data itself. The card's name (and its
    // address when it has one) is the key, because the published
    // picks and wants carry no ids.
    const ownerEditHref = (action, list, n, a) => `/app.html?action=${action}&list=${list}&name=${encodeURIComponent(n)}${a ? `&addr=${encodeURIComponent(a)}` : ''}`;
    const ownerEditRow = (list, n, a) => `<div class="owner-edit-row" style="display:none"><a class="owner-edit-btn" href="${esc(ownerEditHref('edit', list, n, a))}">Edit</a><a class="owner-edit-btn" href="${esc(ownerEditHref('move', list, n, a))}">${list === 'been' ? 'Move to Want to Try' : 'Move to Been There'}</a><a class="owner-edit-btn owner-edit-danger" href="${esc(ownerEditHref('remove', list, n, a))}">Remove</a></div>`;

    const panSvg = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="22" height="22" aria-hidden="true"><circle cx="10" cy="12" r="7"/><path d="m15 17 5 5"/></svg>';
    const FALLBACK_FOODS = ['steak.jpg', 'italian_pasta.jpg', 'salmon.jpg', 'tacos.jpg', 'pizza.jpg', 'fried_chicken.jpg', 'caesar_salad.jpg', 'ramen.jpg', 'seafood.jpg', 'eggs_benedict.jpg'];
    const foodPhotoFor = (c, n) => {
      const s = `${c || ''} ${n || ''}`.toLowerCase();
      if (/taco|mexican|burrito|enchilada|quesadilla|tex|salsa|cantina|agave/.test(s)) return '/assets/food/tacos.jpg';
      if (/pizza|pizzeria|pie/.test(s)) return '/assets/food/pizza.jpg';
      if (/sushi|japanese|omakase|poke/.test(s)) return '/assets/food/sushi.jpg';
      if (/ramen|noodle|udon|pho|vietnamese|buddha|wok|asian/.test(s)) return '/assets/food/ramen.jpg';
      if (/steak|chophouse|grill|texas roadhouse|longhorn|tinder box/.test(s)) return '/assets/food/steak.jpg';
      if (/mediterranean|greek|shawarma|kebab|falafel|gyro|theos/.test(s)) return '/assets/food/shawarma.jpg';
      if (/italian|pasta|lasagna|gnocchi/.test(s)) return '/assets/food/italian_pasta.jpg';
      if (/thai|pad thai/.test(s)) return '/assets/food/pad_thai.jpg';
      if (/indian|curry|tikka|biryani|dosa/.test(s)) return '/assets/food/tikka_masala.jpg';
      if (/korean|bbq|bibimbap/.test(s)) return '/assets/food/korean_bbq.jpg';
      if (/chinese|dumpling|chow/.test(s)) return '/assets/food/dumplings.jpg';
      if (/seafood|fish|salmon|shrimp|crab|lobster/.test(s)) return '/assets/food/seafood.jpg';
      if (/breakfast|brunch|pancake|waffle|egg|benedict|first watch|diner|cafe/.test(s)) return '/assets/food/eggs_benedict.jpg';
      if (/chicken|wing|raising|chick-fil/.test(s)) return '/assets/food/fried_chicken.jpg';
      if (/sub|sandwich|deli|subway|portillo|hot dog/.test(s)) return '/assets/food/hotdog.jpg';
      if (/ice cream|gelato|donut|bakery|dessert|cookie|cake/.test(s)) return '/assets/food/gelato.jpg';
      if (/salad|vegan|green/.test(s)) return '/assets/food/caesar_salad.jpg';
      if (/winery|wine|cooper|bistro/.test(s)) return '/assets/food/pasta.jpg';
      if (/brew|tap room|pub|bar|tavern/.test(s)) return '/assets/food/pretzel.jpg';
      if (/picnic/.test(s)) return '/assets/food/fried_chicken.jpg';
      let h = 0;
      for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0;
      return '/assets/food/' + FALLBACK_FOODS[h % FALLBACK_FOODS.length];
    };
    const cuisines = [...new Set(picks.map(p => p.c).filter(Boolean))].slice(0, 12);
    const filterPills = cuisines.length >= 2
      ? `<div class="cave-picks-filters" id="cave-picks-filters"><button type="button" class="cave-filter-pill on" data-cuisine="">All (${picks.length})</button>${cuisines.map(c => `<button type="button" class="cave-filter-pill" data-cuisine="${esc(c)}">${esc(c)}</button>`).join('')}</div>`
      : '';
    const pickSaveHref = (n, a) => `/app.html?share-target=1&title=${encodeURIComponent(n)}${a ? `&addr=${encodeURIComponent(a)}` : ''}&src=${encodeURIComponent(handle)}${ref2}`;
    const spots = picks.length
      ? filterPills + picks.map(p => `<div class="spot" data-cuisine="${esc(p.c || '')}">
          <div class="ph"><img src="${esc(p.p || foodPhotoFor(p.c, p.n))}" alt="" loading="lazy" /></div>
          <div class="body">
            <div class="name">${esc(p.n)}</div>
            <div class="meta">${esc([p.c, p.a].filter(Boolean).join(' · '))}${p.r ? ` <span class="stars">${'★'.repeat(p.r)}</span>` : ''}</div>
            ${p.g.length ? `<div class="get"><b>Get:</b> ${p.g.map(esc).join(', ')}</div>` : ''}
            ${p.s.length ? `<div class="skip">Skip: ${p.s.map(esc).join(', ')}</div>` : ''}
            <a class="pick-save" href="${esc(pickSaveHref(p.n, p.a))}">Save to my Bear</a>
            ${claimLink(p.n, p.a)}
            ${ownerEditRow('been', p.n, p.a)}
          </div>
        </div>`).join('')
      : `<div class="empty">${esc(name)} is just getting started. Follow along and their spots show up as they add them.</div>`;

    // Want to Try, shared on purpose: each card carries one place into
    // the app in the same profile-link shape the join button uses, so a
    // visitor lands on the guest sheet with that place in front of them
    // and adds it through the app's own save-from-a-friend path - no
    // second way of writing a want is invented here. The payload rides
    // as `wants`, never as picks: the app labels it a want end to end.
    const wantLink = w => {
      const payload = { v: 2, id: str(h.id, 40), u: name, picks: [], w: [], wants: [w], ts: Date.now() };
      const wh = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64');
      return `/app.html?src=${encodeURIComponent(handle)}${ref2}#profile=${wh}`;
    };
    // Owner-only add actions (v233): one per section, in the
    // section's header area, rendered hidden and revealed by the
    // owner script at the end of the page for the cave's owner
    // alone - visitors never see them. They route into the app's
    // own forms: the restaurant Add flow with the section's list
    // picked, and the makes form for a dish.
    const ownerAdd = {
      been: `<div class="owner-add-row" style="display:none"><a class="owner-add-btn" href="${esc('/app.html?action=add&list=been')}">Add a place</a></div>`,
      want: `<div class="owner-add-row" style="display:none"><a class="owner-add-btn" href="${esc('/app.html?action=add&list=want')}">Add a place</a></div>`,
      make: `<div class="owner-add-row" style="display:none"><a class="owner-add-btn" href="/app.html?action=make">Add a dish</a></div>`,
    };

    const wantsSection = wants.length ? `
  <section class="wants" id="want-to-try">
    <h2>Want to Try</h2>
    <p class="wants-sub">Places ${esc(name)} wants to try - they have not been to these yet. Tap one to put it on your own Want to Try list.</p>
    ${ownerAdd.want}
    <div class="spots">${wants.map(w => `<div class="spot">
          <div class="ph"><img src="${esc(w.p || foodPhotoFor(w.c, w.n))}" alt="" loading="lazy" /></div>
          <div class="body">
            <div class="name">${esc(w.n)}</div>
            <div class="meta">${esc([w.c, w.a].filter(Boolean).join(' · '))}</div>
            <a class="want-add" href="${esc(wantLink(w))}">Add to my Want to Try</a>
            ${claimLink(w.n, w.a)}
            ${ownerEditRow('want', w.n, w.a)}
          </div>
        </div>`).join('')}</div>
  </section>` : '';

    // Home cooking rides on the saved profile (the merge-written
    // source of truth), never on the live profile, so a stale publish
    // can neither leak it into friend data nor wipe it from the page.
    const makes = cleanMakes(saved.makes);
    const makesSection = makes.length ? `
  <section class="makes" id="what-i-cooked">
    <h2>I Made This</h2>
    <p class="makes-sub">Home cooking from ${esc(name)}'s own kitchen. Made at home, not a restaurant.</p>
    ${ownerAdd.make}
    <div class="spots">${makes.map(m => `<div class="spot">
          <div class="ph">${m.p ? `<img src="${esc(m.p)}" alt="" loading="lazy" />` : panSvg}</div>
          <div class="body">
            <div class="name">${esc(m.n)}${m.again ? '<span class="make-again">Would make again</span>' : ''}</div>
            <div class="meta">Made at home</div>
            ${m.notes ? `<div class="make-notes">${esc(m.notes)}</div>` : ''}
            ${m.link ? `<a class="make-link" href="${esc(m.link)}" target="_blank" rel="noopener">Recipe link</a>` : ''}
          </div>
        </div>`).join('')}</div>
  </section>` : '';

    // The shiny doors under the header: each shows only when its
    // section is on the page (spots she has been to, places she wants
    // to try, or her makes), and each jumps straight to that section.
    // None of them, no row.
    const jumpParts = [
      picks.length ? '<a href="#where-i-ate">Where I Ate</a>' : '',
      wants.length ? '<a href="#want-to-try">Want to Try</a>' : '',
      makes.length ? '<a href="#what-i-cooked">What I Cooked</a>' : '',
    ].filter(Boolean);
    const jumpRow = jumpParts.length ? `<nav class="cave-jump${jumpParts.length === 3 ? ' three' : ''}">${jumpParts.join('')}</nav>` : '';

    // Share this cave: the button sits with the gold doors under the
    // header, on every cave, doors or no doors - the owner shares her
    // page from the page itself instead of hunting for the link, and a
    // visitor can pass the cave on the same way. The script at the end
    // of the page flips the label to "Share my cave" for the owner
    // (the same localStorage check the vote and gift scripts use).
    const shareBox = `<div class="cave-share"><button type="button" class="cave-share-btn" id="cave-share-btn">Share this cave</button><div class="cave-share-note" id="cave-share-note" role="status"></div></div>`;

    // Follow, at the top: the bottom bar's follow, offered again
    // right under the header where a visitor lands - the very same
    // join link, so it follows and saves in exactly the same way.
    // First name only on the button: it is a doorbell, not a bio.
    // The owner never sees it (the script at the end of the page
    // hides it for her, like the bottom bar).
    const firstName = name.trim().split(/\s+/)[0] || name;
    const followTop = `<div class="follow-top"><a class="follow-top-btn" href="${esc(join)}">Follow ${esc(firstName)}</a></div><div style="text-align:center;margin:-10px 0 18px"><a class="pick-save" href="/app.html?action=swipe">Swipe Together</a></div>`;

    const description = picks.length
      ? `${picks.length} spots${orders ? ` and ${orders} go-to orders` : ''} from ${name}. Save them to your own list on Feed The Bear, free.`
      : `Follow ${name} on Feed The Bear to see where they eat and what they order.`;
    // A place share (/@handle?spot=<place name>, built by the app's
    // Share button, ftb-v264) previews THAT place, not the whole cave:
    // Facebook and friends scrape this URL, so its preview title,
    // description and photo are the place's own. The published picks
    // and wants carry no ids, so the name is the key, the same key the
    // owner edit links above use. A want is framed as a want here
    // exactly as everywhere else - checked first, and never dressed
    // up as a recommendation. No match, and the cave card stands.
    // ftb-v265: the match key is letters and digits only. The exact
    // match shipped in v264 broke on punctuation drift between her
    // phone and the published cave - her published list carries
    // "Cooper’s Hawk" with a curly apostrophe while a share built
    // from her phone sends "Cooper's", and that place fell back to
    // the cave card. Case, apostrophes, hyphens, extra spaces and
    // trailing punctuation now all key the same on both sides; the
    // want-first order above still decides what a match means.
    const normSpot = s => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
    const spotQuery = normSpot(str(req.query?.spot, 80));
    let spotOg = null;
    if (spotQuery) {
      const want = wants.find(w => normSpot(w.n) === spotQuery);
      const pick = want ? null : picks.find(p => normSpot(p.n) === spotQuery);
      if (want) {
        spotOg = {
          title: `${want.n} - on ${name}'s want to try list`,
          description: `${name} has not been to ${want.n} yet - it is on their want to try list on Feed The Bear${want.c ? ` (${want.c})` : ''}${want.a ? ` - ${want.a}` : ''}. See it in ${name}'s cave and add it to your own list, free.`,
          url: `${SITE}/@${handle}?spot=${encodeURIComponent(want.n)}`,
          imageUrl: want.p || '',
        };
      } else if (pick) {
        spotOg = {
          title: `${pick.n} - one of ${name}'s spots`,
          description: `One of ${name}'s spots on Feed The Bear${pick.r ? `, rated ${'★'.repeat(pick.r)} by ${name}` : ''}${pick.g.length ? `. Get: ${pick.g.join(', ')}` : ''}. See it in ${name}'s cave and save it to your own list, free.`,
          url: `${SITE}/@${handle}?spot=${encodeURIComponent(pick.n)}`,
          imageUrl: pick.p || '',
        };
      }
    }
    const jsonld = {
      '@context': 'https://schema.org',
      '@type': 'ProfilePage',
      name: pageTitle,
      url: `${SITE}/@${handle}`,
      description,
      mainEntity: {
        '@type': 'Person',
        name,
        alternateName: `@${handle}`,
        url: `${SITE}/@${handle}`,
      },
      ...(picks.length ? {
        hasPart: {
          '@type': 'ItemList',
          name: `${name}'s Favorite Spots`,
          itemListElement: picks.slice(0, 15).map((p, i) => ({
            '@type': 'ListItem',
            position: i + 1,
            item: {
              '@type': 'Restaurant',
              name: p.n,
              ...(p.c ? { servesCuisine: p.c } : {}),
              ...(p.a ? { address: p.a } : {}),
            },
          })),
        },
      } : {}),
    };
    return page(res, 200, {
      title: spotOg?.title || pageTitle,
      description: spotOg?.description || description,
      url: spotOg?.url || `${SITE}/@${handle}`,
      theme: cave.theme,
      image: spotOg?.imageUrl ? '' : CAVE_PHOTOS[cave.theme],
      imageUrl: spotOg?.imageUrl || '',
      jsonld,
      body: `<main>
  <div class="cave-home-row"><a class="cave-home" href="/app.html">Home</a></div>
  <header>
    <img class="bear" src="${esc(photoSrc)}" alt="" />
    <h1>${caveName ? esc(caveName) : `${esc(name)}'s cave`}</h1>
    <div class="handle">@${esc(handle)}</div>
    <div class="cave-scene">${sceneVideo}<div class="cave-decor" aria-hidden="true">${decorRow}${furnitureRow}</div></div>
    ${roomTabs}
    <div class="cave-caption"><span class="cave-theme" id="cave-caption-label">${esc(CAVE_THEME_LABELS[cave.theme])}</span><button type="button" id="cave-3d-btn" class="cave-3d-btn">View 3D</button><select id="cave-food-select" aria-label="Choose food" class="cave-3d-btn" style="padding:4px 8px"><option value="cheeseburger">Cheeseburger</option><option value="pizza">Pizza</option><option value="taco">Taco</option><option value="honeycomb">Honeycomb</option><option value="salmon">Salmon</option></select><button type="button" id="cave-feed-btn" class="cave-3d-btn">Feed the Bear</button><button type="button" class="cave-3d-btn cave-mood-chip" data-cave-mood="roar">Roar</button><button type="button" class="cave-3d-btn cave-mood-chip" data-cave-mood="nap">Nap</button><button type="button" class="cave-3d-btn cave-mood-chip" data-cave-mood="yawn">Yawn</button><button type="button" class="cave-3d-btn cave-mood-chip" data-cave-mood="pet">Pet</button>${pointsRow}</div>
    <p class="lead">Where ${esc(name)} eats and exactly what to order.</p>
  </header>
  ${followTop}
  ${jumpRow}
  ${shareBox}
  ${voteBox}
  ${giftBox}
  <section class="spots" id="where-i-ate">${ownerAdd.been}${spots}</section>
  ${wantsSection}
  ${makesSection}
  <a class="home" href="/?about=1">What is Feed The Bear?</a>
</main>
<div class="cta">
  <a href="${esc(join)}">Follow ${esc(name)} &amp; save these spots</a>
  <small>Free · You also get 14 days of Grizzly free</small>
</div>
<script>
// You can't follow your own cave: hide the follow CTA when the viewer
// is the owner (same localStorage uid check as the vote/gift scripts).
// The Want to Try add buttons hide too - those places are already on
// the owner's own list, so the buttons would go nowhere.
(function () {
  try {
    var owner = window.__ftbOwnerUid || ${JSON.stringify(h.uid)};
    var uid = localStorage.getItem('ftb_data_owner_v1') || localStorage.getItem('ftb_uid_v1') || '';
    if (owner && uid && uid === owner) {
      var cta = document.querySelector('.cta');
      if (cta) cta.style.display = 'none';
      var followTop = document.querySelector('.follow-top');
      if (followTop) followTop.style.display = 'none';
      document.querySelectorAll('.want-add, .pick-save').forEach(function (b) { b.style.display = 'none'; });
      document.querySelectorAll('.owner-add-row, .owner-edit-row').forEach(function (row) { row.style.display = ''; });
    }
  } catch (e) { /* private mode */ }
})();
</script>
<script>
// Share this cave: the share sheet where the device offers one, and a
// copied link everywhere else, confirmed in the note under the button
// (the same pattern as the gift note). The owner gets the "my cave"
// wording.
(function () {
  var btn = document.getElementById('cave-share-btn');
  var note = document.getElementById('cave-share-note');
  if (!btn) return;
  var mine = typeof window.__ftbIsOwner === 'function' && window.__ftbIsOwner();
  if (mine) btn.textContent = 'Share my cave';
  var url = ${JSON.stringify(`${SITE}/@${handle}`)};
  var title = ${JSON.stringify(pageTitle)};
  var text = title + ' on Feed The Bear - where they eat and exactly what to order.';
  function copied () { note.textContent = mine ? 'Link copied - paste it anywhere to share your cave.' : 'Link copied - paste it anywhere to share this cave.'; }
  function fallbackCopy () {
    try {
      var ta = document.createElement('textarea');
      ta.value = url;
      ta.setAttribute('readonly', '');
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      var ok = document.execCommand('copy');
      ta.remove();
      if (ok) { copied(); return; }
    } catch (e) { /* fall through to showing the link */ }
    note.textContent = 'Copy this link: ' + url;
  }
  btn.addEventListener('click', function () {
    if (navigator.share) {
      navigator.share({ title: title, text: text, url: url }).catch(function () {});
    } else if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(url).then(copied, fallbackCopy);
    } else {
      fallbackCopy();
    }
  });
})();
(function () {
  var bar = document.getElementById('cave-picks-filters');
  if (!bar) return;
  bar.addEventListener('click', function (e) {
    var pill = e.target.closest('[data-cuisine]');
    if (!pill) return;
    var want = pill.getAttribute('data-cuisine') || '';
    bar.querySelectorAll('.cave-filter-pill').forEach(function (b) { b.classList.toggle('on', b === pill); });
    document.querySelectorAll('#where-i-ate .spot[data-cuisine]').forEach(function (card) {
      card.style.display = (!want || card.getAttribute('data-cuisine') === want) ? '' : 'none';
    });
  });
})();
(function () {
  var btn = document.getElementById('cave-3d-btn');
  var feedBtn = document.getElementById('cave-feed-btn');
  var scene = document.querySelector('.cave-scene');
  if (!btn || !scene) return;
  var cfg = ${JSON.stringify({ theme: cave.theme, decor: cave.decor, furniture: cave.furniture || [] })};
  btn.addEventListener('click', function () {
    var existing = scene.querySelector('.cave3d-canvas');
    if (existing) {
      if (window.Cave3D && typeof window.Cave3D.unmount === 'function') window.Cave3D.unmount(scene);
      else existing.remove();
      btn.textContent = 'View 3D';
      return;
    }
    if (window.Cave3D && typeof window.Cave3D.mount === 'function') {
      btn.textContent = 'Loading 3D…';
      window.Cave3D.mount(scene, cfg).then(function (ok) {
        btn.textContent = ok ? '2D View' : 'View 3D';
      });
    }
  });
  if (feedBtn) {
    feedBtn.addEventListener('click', function () {
      if (!window.Cave3D) return;
      var foodEl = document.getElementById('cave-food-select');
      var food = (foodEl && foodEl.value) ? foodEl.value : 'cheeseburger';
      if (scene.querySelector('.cave3d-canvas')) {
        if (typeof window.Cave3D.feed === 'function') window.Cave3D.feed(scene, food);
        return;
      }
      if (typeof window.Cave3D.mount === 'function') {
        btn.textContent = 'Loading 3D…';
        window.Cave3D.mount(scene, cfg).then(function (ok) {
          btn.textContent = ok ? '2D View' : 'View 3D';
          if (ok && typeof window.Cave3D.feed === 'function') window.Cave3D.feed(scene, food);
        });
      }
    });
  }
  document.querySelectorAll('[data-cave-mood]').forEach(function (mb) {
    mb.addEventListener('click', function () {
      if (!window.Cave3D) return;
      var mood = mb.getAttribute('data-cave-mood');
      if (!mood) return;
      if (scene.querySelector('.cave3d-canvas')) {
        if (typeof window.Cave3D.mood === 'function') window.Cave3D.mood(scene, mood);
        return;
      }
      if (typeof window.Cave3D.mount === 'function') {
        btn.textContent = 'Loading 3D…';
        window.Cave3D.mount(scene, cfg).then(function (ok) {
          btn.textContent = ok ? '2D View' : 'View 3D';
          if (ok && typeof window.Cave3D.mood === 'function') window.Cave3D.mood(scene, mood);
        });
      }
    });
  });
})();
</script>
<script defer src="/cave3d.js"></script>`,
    });
  } catch (err) {
    console.error('[FTB] creator page error:', err.message);
    return notFound(res);
  }
};
