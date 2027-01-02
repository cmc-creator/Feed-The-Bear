// Sharded CI runner for the curated Playwright suite (keeps going past
// failures inside a shard so every regression is reported in one run).
//   node ci-browser.js --shard=1/4
const path = require('path');
const { spawnSync } = require('child_process');

const SUITE = [
  'smoke.test.js',
  'flows.test.js',
  'friends.test.js',
  'photos.test.js',
  'swipe.test.js',
  'money.test.js',
  'cub.test.js',
  'simple-add.test.js',
  'media-collection.test.js',
  'profile-persistence.test.js',
  'video.test.js',
  'welcome.test.js',
  'usage.test.js',
  'story.test.js',
  'home.test.js',
  'polish.test.js',
  'account.test.js',
  'session-isolation.test.js',
  'capture-share.test.js',
  'social-planning.test.js',
  'placeinfo.test.js',
  'feed.test.js',
  'hub.test.js',
  'opennow.test.js',
  'firstrun.test.js',
  'stockphoto.test.js',
  'play.test.js',
  'audit.test.js',
  'payments.test.js',
  'security.test.js',
  'invite.test.js',
  'linkadd.test.js',
  'partner.test.js',
  'vote.test.js',
  'digest.test.js',
  'back.test.js',
  'native.test.js',
  'foodie.test.js',
  'foodevents.test.js',
  'followback.test.js',
  'reinstall.test.js',
  'brand.test.js',
  'guide.test.js',
  'friendscreen.test.js',
  'games.test.js',
  'gift.test.js',
  'featured.test.js',
  'ownerpage.test.js',
  'multiphoto.test.js',
  'notesimport.test.js',
  'invitefix.test.js',
  'firstimpressions.test.js',
  'sharemoments.test.js',
  'mylists.test.js',
  'bytecub.test.js',
  'voice.test.js',
  'androidweb.test.js',
  'signin.test.js',
  'editlink.test.js',
  'craving.test.js',
  'sharecard.test.js',
  'pushapp.test.js',
  'errors.test.js',
  'dupes.test.js',
  'rate.test.js',
  'layout.test.js',
  'offline.test.js',
  'qr.test.js',
  'menuscan.test.js',
  'handle.test.js',
  'iosapp.test.js',
  'open-calm.test.js',
  'polish-v345.test.js',
  'place-management.test.js',
  'share-maps-link.test.js',
  'cave-seasonal.test.js',
  'cave-shop.test.js',
  'cave-points.test.js',
  'cave-streak.test.js',
  'cave-hooks.test.js',
  'cave-luxury.test.js',
  'creator.test.js',
  'responsive.test.js',
];

const shardArg = process.argv.slice(2).find(a => a.startsWith('--shard='));
let shardIdx = 0, shardTotal = 1;
if (shardArg) {
  const m = shardArg.match(/^--shard=(\d+)\/(\d+)$/);
  if (m && Number(m[1]) >= 1 && Number(m[1]) <= Number(m[2])) {
    shardIdx = Number(m[1]) - 1;
    shardTotal = Number(m[2]);
  }
}

const files = SUITE.filter((_, i) => i % shardTotal === shardIdx);
console.log(`Shard ${shardIdx + 1}/${shardTotal}: running ${files.length} browser test files`);

const failed = [];
const started = Date.now();
for (const f of files) {
  const t = Date.now();
  console.log(`\n── ${f} ──`);
  const run = spawnSync(process.execPath, [path.join(__dirname, f)], { stdio: 'inherit', timeout: 5 * 60 * 1000 });
  const secs = ((Date.now() - t) / 1000).toFixed(0);
  if (run.status !== 0) {
    failed.push(f);
    console.log(`  ✗ ${f} failed (${run.signal ? `killed: ${run.signal}` : `exit ${run.status}`}, ${secs}s)`);
  }
}

const total = ((Date.now() - started) / 1000).toFixed(0);
console.log(`\nShard ${shardIdx + 1}/${shardTotal}: ${files.length - failed.length}/${files.length} test files passed in ${total}s`);
if (failed.length) {
  console.log(`Failed: ${failed.join(', ')}`);
  process.exit(1);
}
