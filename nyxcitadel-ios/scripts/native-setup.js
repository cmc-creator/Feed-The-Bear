// Applies NyxCitadel's native feature setup to the iOS project that
// `npx cap add ios` just generated. The Xcode project is not kept in the
// repo (CI generates it on every run), so everything the three native
// features need beyond the Capacitor plugins themselves is patched in
// here, after `cap add ios` and `cap sync`:
//
//   1. Info.plist permission text, in plain words, for the camera, the
//      photo library, and Face ID, plus the remote-notification
//      background mode push needs.
//   2. An App.entitlements file carrying aps-environment (production),
//      wired into both build configurations through
//      CODE_SIGN_ENTITLEMENTS.
//
// The script is idempotent (safe to run twice) and fails loudly when an
// anchor it expects is missing, so a Capacitor template change breaks
// the build here instead of shipping a shell without the native pieces.
//
// Usage: node scripts/native-setup.js [ios-project-dir]
// Default ios-project-dir: ./ios/App (run from the pack root).
const fs = require('fs');
const path = require('path');

const projectDir = path.resolve(process.argv[2] || path.join(__dirname, '..', 'ios', 'App'));
const infoPlistPath = path.join(projectDir, 'App', 'Info.plist');
const entitlementsPath = path.join(projectDir, 'App', 'App.entitlements');
const pbxprojPath = path.join(projectDir, 'App.xcodeproj', 'project.pbxproj');

function fail(message) {
  console.error(`[native-setup] ${message}`);
  process.exit(1);
}

for (const p of [infoPlistPath, pbxprojPath]) {
  if (!fs.existsSync(p)) fail(`Missing ${p}. Run npx cap add ios first.`);
}

// ---------------------------------------------------------------------
// 1. Info.plist: permission text and the push background mode.
// ---------------------------------------------------------------------
const USAGE_STRINGS = {
  NSCameraUsageDescription:
    'NyxCitadel uses the camera so staff can take photos of incidents, survey findings, and inspection items and attach them as evidence.',
  NSPhotoLibraryUsageDescription:
    'NyxCitadel lets staff pick existing photos to attach as evidence to incidents, inspections, and surveys.',
  NSFaceIDUsageDescription:
    'NyxCitadel uses Face ID or Touch ID to let you sign in quickly and keep your facility account protected.',
};

let plist = fs.readFileSync(infoPlistPath, 'utf8');

let insert = '';
for (const [key, text] of Object.entries(USAGE_STRINGS)) {
  if (plist.includes(`<key>${key}</key>`)) {
    console.log(`[native-setup] ${key} already present, leaving it.`);
  } else {
    insert += `\t<key>${key}</key>\n\t<string>${text}</string>\n`;
  }
}

if (plist.includes('<key>UIBackgroundModes</key>')) {
  if (!plist.includes('<string>remote-notification</string>')) {
    plist = plist.replace(
      /(<key>UIBackgroundModes<\/key>\s*<array>)/,
      '$1\n\t\t<string>remote-notification</string>'
    );
    console.log('[native-setup] Added remote-notification to existing UIBackgroundModes.');
  } else {
    console.log('[native-setup] UIBackgroundModes already covers remote-notification.');
  }
} else {
  insert += '\t<key>UIBackgroundModes</key>\n\t<array>\n\t\t<string>remote-notification</string>\n\t</array>\n';
}

if (insert) {
  const anchor = '</dict>\n</plist>';
  if (!plist.includes(anchor)) fail('Info.plist does not end with the expected </dict></plist>; refusing to guess.');
  plist = plist.replace(anchor, `${insert}</dict>\n</plist>`);
  console.log('[native-setup] Added permission text and background mode to Info.plist.');
}
fs.writeFileSync(infoPlistPath, plist);

// ---------------------------------------------------------------------
// 2. Entitlements: aps-environment for push notifications.
// ---------------------------------------------------------------------
const entitlements = `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
\t<key>aps-environment</key>
\t<string>production</string>
</dict>
</plist>
`;
if (fs.existsSync(entitlementsPath) && !fs.readFileSync(entitlementsPath, 'utf8').includes('aps-environment')) {
  fail('App.entitlements already exists without aps-environment; refusing to overwrite it.');
}
fs.writeFileSync(entitlementsPath, entitlements);
console.log('[native-setup] Wrote App.entitlements with aps-environment = production.');

// ---------------------------------------------------------------------
// 3. project.pbxproj: file reference, group entry, build settings.
// ---------------------------------------------------------------------
let pbx = fs.readFileSync(pbxprojPath, 'utf8');
const ENT_ID = 'C17ADE1000000000000000E1';

if (!pbx.includes('App.entitlements')) {
  const refAnchor = '\t\t504EC3131FED79650016851F /* Info.plist */ = {isa = PBXFileReference;';
  if (!pbx.includes(refAnchor)) fail('Could not find the Info.plist file reference in project.pbxproj; refusing to guess.');
  pbx = pbx.replace(
    refAnchor,
    `\t\t${ENT_ID} /* App.entitlements */ = {isa = PBXFileReference; lastKnownFileType = text.plist.entitlements; path = App.entitlements; sourceTree = "<group>"; };\n${refAnchor}`
  );

  const groupAnchor = '\t\t\t\t504EC3131FED79650016851F /* Info.plist */,\n';
  if (!pbx.includes(groupAnchor)) fail('Could not find the App group children in project.pbxproj; refusing to guess.');
  pbx = pbx.replace(groupAnchor, `${groupAnchor}\t\t\t\t${ENT_ID} /* App.entitlements */,\n`);
  console.log('[native-setup] Added App.entitlements to the Xcode project.');
} else {
  console.log('[native-setup] App.entitlements already referenced in project.pbxproj.');
}

if (!pbx.includes('CODE_SIGN_ENTITLEMENTS')) {
  const settingsAnchor = 'INFOPLIST_FILE = App/Info.plist;';
  const occurrences = pbx.split(settingsAnchor).length - 1;
  if (occurrences === 0) fail('Could not find INFOPLIST_FILE in project.pbxproj; refusing to guess.');
  pbx = pbx.split(settingsAnchor).join(`${settingsAnchor}\n\t\t\t\tCODE_SIGN_ENTITLEMENTS = App/App.entitlements;`);
  console.log(`[native-setup] Set CODE_SIGN_ENTITLEMENTS in ${occurrences} build configuration(s).`);
} else {
  console.log('[native-setup] CODE_SIGN_ENTITLEMENTS already set.');
}
fs.writeFileSync(pbxprojPath, pbx);

console.log('[native-setup] Done. Native features wired: push notifications, camera, Face ID / Touch ID.');
