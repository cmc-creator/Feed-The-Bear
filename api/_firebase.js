/* ════════════════════════════════════════════════════════════
   Feed The Bear - Shared Firebase Admin & verification helpers
   (Leading underscore: Vercel treats this as a helper, not a route.)
   ════════════════════════════════════════════════════════════ */

const admin = require('firebase-admin');

// Email verification (2026-11-10): accounts created after this must confirm
// their inbox before paid lookups and cloud spot sync. Google accounts and
// older accounts are unaffected. Keep in sync with firebase.js EMAIL_VERIFY_CUTOFF.
const EMAIL_VERIFY_CUTOFF = Date.parse('2026-11-10T21:00:00Z');

function getAdmin () {
  if (!admin.apps.length) {
    const raw = process.env.FIREBASE_SERVICE_ACCOUNT;
    if (!raw) throw new Error('FIREBASE_SERVICE_ACCOUNT env var is not set');
    admin.initializeApp({ credential: admin.credential.cert(JSON.parse(raw)) });
  }
  return admin;
}

// True when the account has a verified email (e.g. Google or confirmed email)
// OR was created before EMAIL_VERIFY_CUTOFF (grandfathered).
async function isEmailVerifiedOrGrandfathered (decoded) {
  if (!decoded) return false;
  if (decoded.email_verified !== false) return true;
  try {
    const rec = await getAdmin().auth().getUser(decoded.uid);
    const created = Date.parse(rec.metadata?.creationTime || '') || 0;
    return created < EMAIL_VERIFY_CUTOFF;
  } catch {
    // Can't tell: fail open so a transient Auth hiccup doesn't lock out a signed-in member.
    return true;
  }
}

module.exports = { getAdmin, EMAIL_VERIFY_CUTOFF, isEmailVerifiedOrGrandfathered };
