# NyxCitadel iOS build pack

This folder is uploaded, as-is, to the cmc-creator/Feed-The-Bear repo at
`nyxcitadel-ios/` (through the GitHub web UI, because the connector cannot
push binary files like icon-1024.png, and the workflow file also has to
go through the web UI). The matching workflow is
`.github/workflows/nyxcitadel-ios.yml` in that repo; a ready-to-paste copy
is in ../workflows-ready/ in this prep folder.

Why the Feed-The-Bear repo: its GitHub secrets already hold the working
App Store Connect key ("GitHub builds", key CSV5ZTC68U). The .p8 cannot
be re-downloaded, so every new iOS pack lives there.

Signing: the workflow restores the SHARED distribution key and
certificate from the `ios-signing-store` branch (folder `ios-signing/`,
fingerprint checked) and NEVER mints a certificate (Apple caps the
account at 3, and all 3 slots are in use; never revoke the Feed the Bear
or Munchling certificates while those apps are in review). NyxCitadel's
own App Store provisioning profile for bundle ID
com.nyxcollective.nyxcitadel lives in a separate folder on the same
branch, `ios-signing-nyxcitadel/`; the first run mints only that profile
against the shared certificate and saves it there.

Before the first run, in App Store Connect (browser task):
1. Register the bundle ID com.nyxcollective.nyxcitadel.
2. Create the NyxCitadel app record (name NyxCitadel, bundle
   com.nyxcollective.nyxcitadel). The signing script refuses to make a
   profile for an unregistered bundle ID, and the upload needs the app
   record to land on.

The app is a server.url shell: www/ is only the placeholder Capacitor
requires, and the app loads https://nyxcitadel.com/?shell=store live. The
?shell=store flag makes the web app hide every purchase entry point
(subscriptions are sold on the web only); the live shell flag is already
implemented (middleware cookie plus layout data-shell attribute).

Review note: reviewers sign in with the sealed demo facility account
(Riverside General Hospital (Demo)); see the build pass record for the
exact reviewer account constraints. The live Destiny Springs facility is
never used for review.

## Native features (added for the 1.0 resubmission, December 2026)

The shell carries three real native features, called from the live web
app through the Capacitor bridge (window.Capacitor.Plugins), the same
pattern Feed the Bear uses. Browser visitors never see any of it.

- Push notifications (@capacitor/push-notifications): compliance
  alerts and overdue items. The web app registers the device token with
  POST /api/devices and the server sends through APNs when it creates a
  notification (src/lib/notifications/push.ts in the NyxCitadel repo).
- Camera evidence capture (@capacitor/camera): the attachment form on
  incidents, inspections, and surveys gains a Take Photo button inside
  the app; photos upload through the existing /api/upload and
  /api/attachments flow and land as evidence attachments.
- Face ID / Touch ID sign-in (@capgo/capacitor-native-biometric):
  after a normal password sign-in in the app, the user can turn on
  biometric sign-in; the sign-in details are kept in the iOS Keychain
  and a fingerprint or face check fills them in next time.

Build wiring: the workflow runs scripts/native-setup.js after cap sync.
It writes the camera, photo library, and Face ID permission text into
Info.plist, adds the remote-notification background mode, and creates
App.entitlements with aps-environment (production) wired through
CODE_SIGN_ENTITLEMENTS. The signing step checks the saved profile for
aps-environment: a profile saved before push existed is not reused;
asc-sign.js turns on the Push Notifications capability on the App ID
and mints a fresh profile, which the save step then stores.

Server side, push sending needs three Vercel environment variables on
the NyxCitadel project (APNS_KEY_ID, APNS_AUTH_KEY, APNS_TEAM_ID). The
APNs key is a one-time download from the Apple Developer portal, so
Connie creates and pastes it herself; without the variables the server
skips sending and everything else still works.
