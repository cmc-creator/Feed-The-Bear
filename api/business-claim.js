/* ════════════════════════════════════════════════════════════
   Feed The Bear - Vercel Serverless: restaurant claims
   ════════════════════════════════════════════════════════════
   A restaurant that members saved on Feed The Bear can claim its
   spot (claim.html, linked from the app's place page and from the
   place cards on public cave pages). Claiming is free: it is how a
   business confirms the spot is theirs and hears what members are
   doing with it. No accounts, no billing, no placement - the claim
   is a lead, nothing more.
     POST { placeName, placeId, address, source, caveHandle,
            claimantName, role, email, phone, attestation }
       -> { ok: true }   saved at businessClaims/{auto id}
   The owner reads the leads in owner.html (api/owner.js GET).
   Place identity rides in from the entry point: the Google place
   id when the app has one, plus the cave handle when the claim
   started on a cave page.

   Environment: FIREBASE_SERVICE_ACCOUNT (same as verify-session.js)
   ════════════════════════════════════════════════════════════ */

const admin = require('firebase-admin');
const { overLimit, clientIp } = require('./_limit');

const EMAIL_RE = /^[^\s@]{1,64}@[^\s@]{1,190}\.[a-z]{2,}$/i;
const HANDLE_RE = /^[a-z0-9_]{3,20}$/;
const PLACE_ID_RE = /^[A-Za-z0-9_-]{1,120}$/;
const ROLES = ['owner', 'manager', 'other'];

// One line of text: no control characters, no angle brackets (the
// leads are shown back in owner.html), whitespace tidied, capped.
const clean = (v, n) => String(v ?? '').replace(/[\u0000-\u001f<>]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, n);

function getAdmin () {
  if (!admin.apps.length) {
    const raw = process.env.FIREBASE_SERVICE_ACCOUNT;
    if (!raw) throw new Error('FIREBASE_SERVICE_ACCOUNT env var is not set');
    admin.initializeApp({ credential: admin.credential.cert(JSON.parse(raw)) });
  }
  return admin;
}

module.exports = async function handler (req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'POST') { res.setHeader('Allow', 'POST'); return res.status(405).json({ error: 'Method not allowed' }); }
  if (await overLimit(`bizclaim:${clientIp(req)}`, 10, 3600)) return res.status(429).json({ error: 'Slow down a little and try again soon.' });

  const body = typeof req.body === 'string' ? (() => { try { return JSON.parse(req.body); } catch { return {}; } })() : (req.body || {});
  const placeName = clean(body.placeName, 80);
  const address = clean(body.address, 120);
  const claimantName = clean(body.claimantName, 60);
  const email = clean(body.email, 200).toLowerCase();
  const phone = clean(body.phone, 30);
  const role = String(body.role || '').trim().toLowerCase();
  const source = body.source === 'cave' ? 'cave' : 'app';
  // Identity the entry point carried: kept only when it is shaped
  // like the real thing, dropped quietly otherwise.
  const placeId = PLACE_ID_RE.test(String(body.placeId || '')) ? String(body.placeId) : '';
  const caveHandleRaw = String(body.caveHandle || '').trim().toLowerCase().replace(/^@/, '');
  const caveHandle = source === 'cave' && HANDLE_RE.test(caveHandleRaw) ? caveHandleRaw : '';

  if (!placeName) return res.status(400).json({ error: 'Tell us which restaurant you are claiming.' });
  if (!claimantName) return res.status(400).json({ error: 'Add your name.' });
  if (!EMAIL_RE.test(email)) return res.status(400).json({ error: 'Add an email we can reach you at.' });
  if (!ROLES.includes(role)) return res.status(400).json({ error: 'Pick the role that fits you.' });
  if (body.attestation !== true) return res.status(400).json({ error: 'Tick the box to confirm this is your business to claim.' });

  try {
    const db = getAdmin().firestore();
    await db.collection('businessClaims').add({
      placeName, placeId, address, source, caveHandle,
      claimantName, role, email, phone,
      attestation: true, at: new Date().toISOString(),
    });
    return res.status(200).json({ ok: true });
  } catch (err) {
    console.error('[FTB] business claim failed:', err.message);
    return res.status(500).json({ error: 'That did not go through. Please try again.' });
  }
};
