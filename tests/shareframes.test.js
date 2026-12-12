'use strict';
/* Share card frames (ftb-v256): seasonal defaults by date, a grouped
   picker on the compose sheet, the choice remembered, frames drawn
   INTO the card image (border zone only - card content untouched),
   and a full-size export of every frame for the record. */
const fs = require('fs');
const path = require('path');
const { BASE, launch, newPage, check, finish } = require('./lib');

const OUT = path.join(__dirname, 'frames-out');
fs.mkdirSync(OUT, { recursive: true });

const SPEC = {
  kind: 'spot', kicker: 'Been there', title: 'Here Cafe', place: 'Here Cafe',
  location: '123 Main St, Phoenix', sub: 'Cafe', stars: 5, photo: '', photos: [],
  sections: [{ label: 'Get the', items: ['Honey Latte'], tone: 'gold' }],
  footer: 'Remember every great bite',
};
const R = { name: 'Here Cafe', cuisine: 'Cafe', myRating: 5, status: 'visited', address: '123 Main St, Phoenix', dishes: [{ name: 'Honey Latte', verdict: 'again', rating: 5 }], visits: [] };

(async () => {
  const browser = await launch();
  const page = await newPage(browser);
  await page.goto(`${BASE}/app.html`);
  await page.waitForFunction(() => window.StoryCard && window.dishesOf, null, { timeout: 20000 });

  /* 1 - the season by date (northern hemisphere) */
  const seasons = await page.evaluate(() => {
    const s = window.StoryCard.seasonalFrameId;
    return {
      jan: s(new Date(2026, 0, 15)), apr: s(new Date(2026, 3, 15)), jul: s(new Date(2026, 6, 15)),
      sep: s(new Date(2026, 8, 15)), oct: s(new Date(2026, 9, 15)), nov: s(new Date(2026, 10, 15)), dec: s(new Date(2026, 11, 15)),
    };
  });
  check('seasonal defaults: winter/spring/summer/fall/halloween/thanksgiving/winter',
    seasons.jan === 'winter' && seasons.apr === 'spring' && seasons.jul === 'summer' && seasons.sep === 'fall'
    && seasons.oct === 'halloween' && seasons.nov === 'thanksgiving' && seasons.dec === 'winter', JSON.stringify(seasons));
  const def = await page.evaluate(() => ({ id: window.StoryCard.frameId(), want: window.StoryCard.seasonalFrameId(new Date()) }));
  check('no saved choice: the current season is the default', def.id === def.want, JSON.stringify(def));

  /* 2 - every frame exports at full share size; the frame paints the
        border zone and leaves the card content pixel-identical */
  const frames = await page.evaluate(() => window.StoryCard.frames);
  check('frame set has the three groups', ['seasonal', 'bears', 'nature'].every(g => frames.some(f => f.group === g)), `${frames.length} frames`);
  const drawBoth = async id => page.evaluate(async ({ id, SPEC, R }) => {
    await window.StoryCard.setFrame(id);
    const toB64 = async blob => { const buf = await blob.arrayBuffer(); let bin = ''; const bytes = new Uint8Array(buf); for (let i = 0; i < bytes.length; i += 32768) bin += String.fromCharCode(...bytes.subarray(i, i + 32768)); return btoa(bin); };
    const probe = async blob => {
      const bmp = await createImageBitmap(blob);
      const c = document.createElement('canvas'); c.width = bmp.width; c.height = bmp.height;
      const x = c.getContext('2d'); x.drawImage(bmp, 0, 0);
      const corner = Array.from(x.getImageData(15, 15, 1, 1).data);
      const center = x.getImageData(300, 950, 480, 200).data;
      let sum = 0; for (let i = 0; i < center.length; i += 997) sum += center[i];
      return { corner, centerSum: sum, w: bmp.width, h: bmp.height };
    };
    const place = await window.StoryCard.drawStory(SPEC);
    const dark = await window.StoryCard.draw(R);
    return { placeB64: await toB64(place), darkB64: await toB64(dark), placeProbe: await probe(place), darkProbe: await probe(dark) };
  }, { id, SPEC, R });
  const none = await drawBoth('none');
  let allFramed = true, allContentSame = true, allFullSize = true;
  for (const f of frames) {
    const out = f.id === 'none' ? none : await drawBoth(f.id);
    fs.writeFileSync(path.join(OUT, `${f.id}.png`), Buffer.from(out.placeB64, 'base64'));
    fs.writeFileSync(path.join(OUT, `${f.id}-dark.png`), Buffer.from(out.darkB64, 'base64'));
    if (out.placeProbe.w !== 1080 || out.placeProbe.h !== 1920) allFullSize = false;
    if (f.id !== 'none') {
      if (JSON.stringify(out.placeProbe.corner) === JSON.stringify(none.placeProbe.corner)) { allFramed = false; console.log(`  frame ${f.id}: corner pixel unchanged`); }
      if (out.placeProbe.centerSum !== none.placeProbe.centerSum) { allContentSame = false; console.log(`  frame ${f.id}: content region changed`); }
    }
  }
  check('every export is full share size (1080x1920)', allFullSize);
  check('every frame paints the border zone', allFramed);
  check('no frame touches the card content region', allContentSame);

  /* 3 - the picker: grouped, one tap, remembered */
  await page.evaluate(async SPEC => { await window.StoryCard.openStory(SPEC, 'Here Cafe on Feed The Bear', 'here-cafe'); }, SPEC);
  await page.waitForSelector('#story-card-overlay:not(.hidden)', { timeout: 15000 });
  const picker = await page.evaluate(() => ({
    groups: [...document.querySelectorAll('.story-frame-group-label')].map(e => e.textContent),
    rows: [...document.querySelectorAll('.story-frame-row')].map(r => r.dataset.group),
    chips: document.querySelectorAll('.story-frame-chip').length,
    active: document.querySelector('.story-frame-chip.active')?.dataset.frame,
  }));
  check('picker shows Seasonal / Bears / Nature groups', JSON.stringify(picker.groups) === JSON.stringify(['Seasonal', 'Bears', 'Nature']) && JSON.stringify(picker.rows) === JSON.stringify(['seasonal', 'bears', 'nature']), JSON.stringify(picker));
  check('one chip per frame', picker.chips === frames.length, `${picker.chips} vs ${frames.length}`);
  check('the current frame starts active', picker.active === await page.evaluate(() => window.StoryCard.frameId()), picker.active);
  const before = await page.evaluate(() => document.querySelector('.story-img').src);
  await page.click('.story-frame-chip[data-frame="desert"]');
  await page.waitForFunction(() => window.StoryCard.frameId() === 'desert', null, { timeout: 10000 });
  await page.waitForFunction(prev => document.querySelector('.story-img').src !== prev, before, { timeout: 10000 });
  const after = await page.evaluate(() => ({
    saved: localStorage.getItem('ftb_share_frame_v1'),
    active: document.querySelector('.story-frame-chip.active')?.dataset.frame,
  }));
  check('one tap picks the frame, redraws the preview, and remembers it', after.saved === 'desert' && after.active === 'desert', JSON.stringify(after));
  const sheet = await page.$('.story-sheet');
  await sheet.screenshot({ path: path.join(OUT, 'picker-phone.png') });
  await page.evaluate(() => window.StoryCard.close());
  await page.evaluate(async SPEC => { await window.StoryCard.openStory(SPEC, 'Here Cafe on Feed The Bear', 'here-cafe'); }, SPEC);
  await page.waitForSelector('#story-card-overlay:not(.hidden)', { timeout: 15000 });
  const reopened = await page.evaluate(() => document.querySelector('.story-frame-chip.active')?.dataset.frame);
  check('the remembered frame is the pick next time', reopened === 'desert', reopened);
  await page.evaluate(() => { window.StoryCard.close(); localStorage.removeItem('ftb_share_frame_v1'); });

  const errs = page.errors.filter(e => !/Firebase init failed/.test(e));
  check('no unexpected page errors', errs.length === 0, errs.join(' | ').slice(0, 240));
  await browser.close();
  finish('shareframes');
})().catch(e => { console.error(e); process.exit(1); });
