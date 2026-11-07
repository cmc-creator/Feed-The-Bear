/* ════════════════════════════════════════════════════════════
   Feed The Bear - Firebase Admin in the shape the API files use
   firebase-admin 14 dropped the old `admin.firestore()` style for
   separate modules. This puts the few parts we use back under one
   object, so every API file keeps calling admin.auth(),
   admin.firestore() and admin.messaging().
   (Leading underscore: Vercel treats this as a helper, not a route.)
   ════════════════════════════════════════════════════════════ */

const core = require('firebase-admin');

function build () {
  const { getAuth } = require('firebase-admin/auth');
  const { getFirestore, FieldValue } = require('firebase-admin/firestore');
  const { getMessaging } = require('firebase-admin/messaging');
  return {
    get apps () { return core.getApps(); },
    initializeApp: core.initializeApp,
    credential: { cert: core.cert },
    auth: () => getAuth(),
    firestore: Object.assign(() => getFirestore(), { FieldValue }),
    messaging: () => getMessaging(),
  };
}

// The tests hand in a stand-in that already has the old shape.
module.exports = typeof core.getApps === 'function' ? build() : core;
