/* ════════════════════════════════════════════════════════════
   Feed The Bear - "What to order" story cards
   A 1080x1920 image (the size Instagram and Snapchat stories use) of a
   restaurant's best dishes, drawn on a canvas. Tapping Share on Your Order
   shows a preview with Share / Save image / Copy text.
   Only window.StoryCard is global; app.js functions are called at run time.
   ════════════════════════════════════════════════════════════ */

window.StoryCard = (() => {
  'use strict';

  const W = 1080, H = 1920, PAD = 84;
  const FONT = 'Manrope, system-ui, sans-serif';
  const GOLD = '#e7b44a', CREAM = '#fff6e6', DIM = 'rgba(255, 246, 230, .72)';
  const track = (n, d) => { try { window.trackProductEvent?.(n, d); } catch { /* optional */ } };

  let overlay = null;
  let current = null; // { blob, file, text, name }

  // Local photos (data:/blob:/same-origin) always draw. Remote ones only
  // with CORS; without it the canvas could not be exported, so they're skipped.
  function loadImage (src) {
    return new Promise(resolve => {
      if (!src) { resolve(null); return; }
      const img = new Image();
      if (/^https?:/i.test(src) && !src.startsWith(location.origin)) img.crossOrigin = 'anonymous';
      img.onload = () => resolve(img);
      img.onerror = () => resolve(null);
      img.src = src;
      setTimeout(() => resolve(null), 4000);
    });
  }

  // Which dishes go on the card, best first.
  function pickDishes (r) {
    const all = window.dishesOf ? window.dishesOf(r) : (r.dishes || []);
    const by = v => all.filter(d => d.verdict === v).sort((a, b) => (b.rating || 0) - (a.rating || 0));
    const again = by('again');
    return {
      get: (again.length ? again : by('ok')).slice(0, 4),
      want: by('want').slice(0, 2),
      skip: by('skip').slice(0, 2),
    };
  }

  function heroPhotoFor (r, picks) {
    const withPhoto = [...picks.get, ...picks.want].find(d => d.photo);
    return withPhoto?.photo || photosFor(r)[0] || '';
  }

  function photosFor (r, preferred = '') {
    const media = obj => window.mediaOf ? window.mediaOf(obj) : [{ photo: obj?.photo }, ...(obj?.media || [])];
    const sources = [preferred, ...[r, ...(r.visits || []), ...(r.dishes || [])].flatMap(obj => media(obj).map(m => m.photo))];
    return [...new Set(sources.filter(src => src && (!window.safeUrl || window.safeUrl(src))))].slice(0, 3);
  }

  function cover (ctx, img, x, y, w, h) {
    const s = Math.max(w / img.naturalWidth, h / img.naturalHeight);
    const iw = img.naturalWidth * s, ih = img.naturalHeight * s;
    ctx.drawImage(img, x + (w - iw) / 2, y + (h - ih) / 2, iw, ih);
  }

  // Splits text into at most `max` lines that fit `width`; the last gets an ellipsis.
  function wrap (ctx, text, width, max) {
    const words = String(text).split(/\s+/);
    const lines = [];
    let line = '';
    for (const w of words) {
      const next = line ? `${line} ${w}` : w;
      if (ctx.measureText(next).width <= width || !line) line = next;
      else { lines.push(line); line = w; }
    }
    if (line) lines.push(line);
    if (lines.length > max) {
      lines.length = max;
      let last = lines[max - 1];
      while (last && ctx.measureText(`${last}…`).width > width) last = last.slice(0, -1);
      lines[max - 1] = `${last.trimEnd()}…`;
    }
    return lines.map(l => {
      if (ctx.measureText(l).width <= width) return l;
      let t = l;
      while (t && ctx.measureText(`${t}…`).width > width) t = t.slice(0, -1);
      return `${t}…`;
    });
  }

  function pill (ctx, text, x, y, bg, fg) {
    ctx.font = `800 30px ${FONT}`;
    const w = ctx.measureText(text).width + 44;
    ctx.fillStyle = bg;
    ctx.beginPath(); ctx.roundRect(x, y, w, 56, 28); ctx.fill();
    ctx.fillStyle = fg;
    ctx.fillText(text, x + 22, y + 39);
    return w;
  }

  function stars (n) { return n ? '★'.repeat(n) + '☆'.repeat(5 - n) : ''; }

  /* ── Share card frames (ftb-v256) ────────────────────────────
     A frame is drawn INTO the card image: a two-tone border band
     with a pinstripe, a small composed scene in each corner, a
     motif row riding the top band, and quiet dots down the sides.
     Everything is flat vector shapes in the app's warm palette -
     no images, so cards still compose offline. Corner scenes are
     drawn in a 128px corner-local box mirrored to all four corners.
     Card text starts at PAD (84) and the measured glyph boxes reach
     into that box (footer rows, the dark card's avatar and brand
     link), so corner ink follows one rule (ftb-v257): in corner-
     local coords, ink at x >= 82 keeps y <= 66 - the strip beside
     the text stays clear, so no ornament ever touches card text.
     The picker lives on the compose sheet only; the
     choice persists per user, and with no saved choice the frame
     defaults to the current season (northern hemisphere). */
  const FRAME_KEY = 'ftb_share_frame_v1';
  const CREAM_F = '#fff6e6', GOLD_F = '#e7b44a';

  function fCircle (ctx, x, y, r, fill) { ctx.fillStyle = fill; ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill(); }
  function fEllipse (ctx, x, y, rx, ry, fill, rot = 0) { ctx.fillStyle = fill; ctx.beginPath(); ctx.ellipse(x, y, rx, ry, rot, 0, Math.PI * 2); ctx.fill(); }
  function fPoly (ctx, pts, fill) { ctx.fillStyle = fill; ctx.beginPath(); pts.forEach(([x, y], i) => i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)); ctx.closePath(); ctx.fill(); }
  function fLine (ctx, x1, y1, x2, y2, color, w) { ctx.strokeStyle = color; ctx.lineWidth = w; ctx.lineCap = 'round'; ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke(); }

  // A leaf: two arcs meeting at the tips, drawn pointing up, then rotated.
  function fLeaf (ctx, x, y, len, wid, angle, fill) {
    ctx.save(); ctx.translate(x, y); ctx.rotate(angle);
    ctx.fillStyle = fill; ctx.beginPath();
    ctx.moveTo(0, -len / 2);
    ctx.quadraticCurveTo(wid / 2, 0, 0, len / 2);
    ctx.quadraticCurveTo(-wid / 2, 0, 0, -len / 2);
    ctx.fill(); ctx.restore();
  }
  function fPine (ctx, x, yBase, h, fill) {
    const w = h * .62;
    fPoly(ctx, [[x - 6, yBase], [x + 6, yBase], [x + 5, yBase - h * .12], [x - 5, yBase - h * .12]], '#5a3d22');
    [.52, .78, 1].forEach((t, i) => {
      const yTop = yBase - h * t, yBot = yBase - h * (t - .34), hw = (w / 2) * (1.06 - i * .3);
      fPoly(ctx, [[x, yTop], [x + hw, yBot], [x - hw, yBot]], fill);
    });
  }
  function fPaw (ctx, x, y, s, angle, fill) {
    ctx.save(); ctx.translate(x, y); ctx.rotate(angle);
    fEllipse(ctx, 0, s * .18, s * .52, s * .4, fill);
    [[-.52, -.28], [-.18, -.48], [.18, -.48], [.52, -.28]].forEach(([dx, dy]) => fEllipse(ctx, dx * s, dy * s, s * .17, s * .23, fill));
    ctx.restore();
  }
  function fFlake (ctx, x, y, r, color) {
    for (let i = 0; i < 3; i++) {
      const a = i * Math.PI / 3;
      fLine(ctx, x - Math.cos(a) * r, y - Math.sin(a) * r, x + Math.cos(a) * r, y + Math.sin(a) * r, color, 4);
    }
    fCircle(ctx, x, y, 3.4, color);
  }
  function fFlower (ctx, x, y, r, petal, center) {
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * Math.PI * 2 - Math.PI / 2;
      fCircle(ctx, x + Math.cos(a) * r * .62, y + Math.sin(a) * r * .62, r * .52, petal);
    }
    fCircle(ctx, x, y, r * .42, center);
  }
  function fSun (ctx, x, y, r, fill) {
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      fLine(ctx, x + Math.cos(a) * r * 1.25, y + Math.sin(a) * r * 1.25, x + Math.cos(a) * r * 1.62, y + Math.sin(a) * r * 1.62, fill, 5);
    }
    fCircle(ctx, x, y, r, fill);
  }
  function fHex (ctx, x, y, r, color, w) {
    ctx.strokeStyle = color; ctx.lineWidth = w; ctx.beginPath();
    for (let i = 0; i < 6; i++) { const a = (i / 6) * Math.PI * 2 + Math.PI / 6; const px = x + Math.cos(a) * r, py = y + Math.sin(a) * r; i ? ctx.lineTo(px, py) : ctx.moveTo(px, py); }
    ctx.closePath(); ctx.stroke();
  }
  function fFish (ctx, x, y, len, fill) {
    fEllipse(ctx, x, y, len / 2, len * .16, fill);
    fPoly(ctx, [[x + len * .38, y], [x + len * .72, y - len * .26], [x + len * .72, y + len * .26]], fill);
    fCircle(ctx, x - len * .26, y - len * .04, len * .055, '#1c120b');
  }
  function fPeak (ctx, x, yBase, w, h, fill, snow) {
    fPoly(ctx, [[x - w / 2, yBase], [x, yBase - h], [x + w / 2, yBase]], fill);
    if (snow) fPoly(ctx, [[x - w * .13, yBase - h * .74], [x, yBase - h], [x + w * .13, yBase - h * .74], [x + w * .04, yBase - h * .84], [x, yBase - h * .76], [x - w * .05, yBase - h * .85]], '#fff6e6');
  }
  function fWave (ctx, x, y, r, color, w) {
    ctx.strokeStyle = color; ctx.lineWidth = w; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.arc(x - r, y, r, Math.PI * 1.08, Math.PI * 1.92); ctx.stroke();
    ctx.beginPath(); ctx.arc(x + r, y, r, Math.PI * 1.08, Math.PI * 1.92); ctx.stroke();
  }
  function fStar4 (ctx, x, y, r, fill) {
    ctx.fillStyle = fill; ctx.beginPath();
    ctx.moveTo(x, y - r); ctx.quadraticCurveTo(x, y, x + r, y); ctx.quadraticCurveTo(x, y, x, y + r);
    ctx.quadraticCurveTo(x, y, x - r, y); ctx.quadraticCurveTo(x, y, x, y - r); ctx.fill();
  }
  function fPumpkin (ctx, x, y, r, fill, stem) {
    fEllipse(ctx, x, y, r, r * .82, fill);
    fEllipse(ctx, x - r * .45, y, r * .55, r * .78, fill);
    fEllipse(ctx, x + r * .45, y, r * .55, r * .78, fill);
    ctx.strokeStyle = 'rgba(28, 18, 11, .25)'; ctx.lineWidth = 3;
    [-.45, 0, .45].forEach(dx => { ctx.beginPath(); ctx.ellipse(x + dx * r, y, r * .5, r * .76, 0, -1.1, 1.1); ctx.stroke(); });
    fPoly(ctx, [[x - 5, y - r * .78], [x + 7, y - r * .78], [x + 4, y - r * 1.05], [x - 2, y - r * 1.02]], stem);
  }
  function fBearHead (ctx, x, y, r, fill, muzzle) {
    fCircle(ctx, x - r * .68, y - r * .62, r * .34, fill);
    fCircle(ctx, x + r * .68, y - r * .62, r * .34, fill);
    fCircle(ctx, x - r * .68, y - r * .62, r * .17, muzzle);
    fCircle(ctx, x + r * .68, y - r * .62, r * .17, muzzle);
    fCircle(ctx, x, y, r, fill);
    fEllipse(ctx, x, y + r * .34, r * .46, r * .32, muzzle);
    fEllipse(ctx, x, y + r * .18, r * .16, r * .1, '#241610');
  }

  // The shared skeleton: band + pinstripe + side dots. Corner scenes
  // and the top motif row are per frame.
  function frameBase (ctx, band, pin, segColors) {
    ctx.save();
    if (segColors) {
      const per = [[15, 15, W - 15, 15], [W - 15, 15, W - 15, H - 15], [W - 15, H - 15, 15, H - 15], [15, H - 15, 15, 15]];
      per.forEach(([x1, y1, x2, y2], side) => {
        const steps = side % 2 ? 12 : 7;
        for (let i = 0; i < steps; i++) {
          ctx.strokeStyle = segColors[(i + side * 3) % segColors.length]; ctx.lineWidth = 30;
          ctx.beginPath();
          ctx.moveTo(x1 + (x2 - x1) * (i / steps), y1 + (y2 - y1) * (i / steps));
          ctx.lineTo(x1 + (x2 - x1) * ((i + 1) / steps), y1 + (y2 - y1) * ((i + 1) / steps));
          ctx.stroke();
        }
      });
    } else {
      ctx.strokeStyle = band; ctx.lineWidth = 30;
      ctx.strokeRect(15, 15, W - 30, H - 30);
    }
    ctx.strokeStyle = pin; ctx.lineWidth = 5;
    ctx.strokeRect(43, 43, W - 86, H - 86);
    ctx.globalAlpha = .75; ctx.fillStyle = pin;
    for (let y = 300; y <= H - 300; y += 170) { fCircle(ctx, 15, y, 5, pin); fCircle(ctx, W - 15, y, 5, pin); }
    ctx.restore();
  }
  function frameCorners (ctx, drawLocal) {
    [[0, 0, 1, 1], [W, 0, -1, 1], [0, H, 1, -1], [W, H, -1, -1]].forEach(([x, y, sx, sy]) => {
      ctx.save(); ctx.translate(x, y); ctx.scale(sx, sy); drawLocal(ctx); ctx.restore();
    });
  }
  function frameTopRow (ctx, motif) {
    for (let i = 0; i < 7; i++) motif(ctx, 196 + i * 114, i);
  }

  const FRAMES = [
    { id: 'none', name: 'No frame', group: 'seasonal', draw: null },
    { id: 'winter', name: 'Winter', group: 'seasonal', draw (ctx) {
      frameBase(ctx, '#7a2e2a', GOLD_F);
      frameCorners(ctx, c => {
        fLine(c, 8, 58, 74, 26, '#3f6b4f', 9); fLine(c, 22, 66, 82, 52, '#3f6b4f', 8);
        [[30, 40], [52, 30], [44, 52]].forEach(([x, y]) => fLeaf(c, x, y, 30, 13, .8, '#4a7d5c'));
        [[64, 40], [80, 56], [52, 62]].forEach(([x, y]) => fCircle(c, x, y, 9, '#c0453a'));
        fCircle(c, 70, 30, 4, CREAM_F); fFlake(c, 108, 34, 11, CREAM_F); fCircle(c, 34, 96, 4, CREAM_F);
      });
      frameTopRow(ctx, (c, x, i) => { if (i % 2) fCircle(c, x, 15, 5, GOLD_F); else fFlake(c, x, 15, 10, CREAM_F); });
    } },
    { id: 'spring', name: 'Spring', group: 'seasonal', draw (ctx) {
      frameBase(ctx, '#5d7d4a', '#f0b7c8');
      frameCorners(ctx, c => {
        fFlower(c, 52, 46, 21, '#e8a0b4', GOLD_F);
        fFlower(c, 92, 30, 15, CREAM_F, '#e8a0b4');
        fFlower(c, 30, 88, 14, '#eec3d2', GOLD_F);
        fLeaf(c, 84, 66, 30, 13, .7, '#6f9455'); fLeaf(c, 58, 96, 26, 11, 2.4, '#7fa468');
      });
      frameTopRow(ctx, (c, x, i) => { if (i % 2) fLeaf(c, x, 15, 17, 8, .5, '#a8c68f'); else fFlower(c, x, 15, 10, '#e8a0b4', GOLD_F); });
    } },
    { id: 'summer', name: 'Summer', group: 'seasonal', draw (ctx) {
      frameBase(ctx, '#c07f1f', CREAM_F);
      frameCorners(ctx, c => {
        fSun(c, 56, 50, 22, GOLD_F);
        fWave(c, 52, 110, 13, '#7fb3c8', 6); fWave(c, 106, 60, 13, '#7fb3c8', 6);
        fCircle(c, 116, 36, 5, '#e2725b'); fCircle(c, 30, 116, 5, GOLD_F);
      });
      frameTopRow(ctx, (c, x, i) => { if (i % 2) fCircle(c, x, 15, 5, '#e2725b'); else fSun(c, x, 15, 8, GOLD_F); });
    } },
    { id: 'fall', name: 'Fall', group: 'seasonal', draw (ctx) {
      frameBase(ctx, '#9a4f24', GOLD_F);
      frameCorners(ctx, c => {
        fLeaf(c, 48, 44, 46, 24, .5, '#c26d3d'); fLeaf(c, 82, 62, 40, 21, 1.5, '#b3392e');
        fLeaf(c, 44, 88, 38, 19, 2.6, GOLD_F); fLeaf(c, 96, 28, 30, 15, .1, '#d98a2b');
        fCircle(c, 106, 58, 5, '#79542d');
      });
      frameTopRow(ctx, (c, x, i) => fLeaf(c, x, 16, 19, 10, (i % 3) * .9 - .6, ['#c26d3d', GOLD_F, '#b3392e'][i % 3]));
    } },
    { id: 'halloween', name: 'Halloween', group: 'seasonal', draw (ctx) {
      frameBase(ctx, '#3d2b4f', '#e07b2a');
      frameCorners(ctx, c => {
        fPumpkin(c, 58, 58, 30, '#e07b2a', '#5d7d4a');
        fCircle(c, 112, 34, 13, '#f2e3c6');
        fCircle(c, 104, 30, 11, '#3d2b4f');
        fStar4(c, 34, 106, 10, '#f2e3c6'); fStar4(c, 102, 52, 6, '#e07b2a');
      });
      frameTopRow(ctx, (c, x, i) => {
        if (i % 2) fStar4(c, x, 15, 8, '#f2e3c6');
        else { c.strokeStyle = '#f2e3c6'; c.lineWidth = 4; c.lineCap = 'round'; c.beginPath(); c.arc(x - 8, 18, 8, Math.PI * 1.15, Math.PI * 1.85); c.stroke(); c.beginPath(); c.arc(x + 8, 18, 8, Math.PI * 1.15, Math.PI * 1.85); c.stroke(); }
      });
    } },
    { id: 'thanksgiving', name: 'Harvest', group: 'seasonal', draw (ctx) {
      frameBase(ctx, '#6e4520', '#d9a45b');
      frameCorners(ctx, c => {
        fPumpkin(c, 54, 62, 27, '#b45f33', '#6e4520');
        fLine(c, 78, 92, 86, 26, '#d9a45b', 5);
        [[80, 30], [88, 42], [78, 46], [84, 54], [74, 58]].forEach(([x, y], i) => fEllipse(c, x, y, 6, 10, '#e7c87e', i % 2 ? .5 : -.5));
        fLeaf(c, 34, 100, 30, 13, 2.2, '#9a4f24');
      });
      frameTopRow(ctx, (c, x, i) => { if (i % 2) fLeaf(c, x, 16, 17, 8, .6, '#c26d3d'); else fCircle(c, x, 15, 6, '#e7c87e'); });
    } },
    { id: 'party', name: 'Celebration', group: 'seasonal', draw (ctx) {
      frameBase(ctx, null, CREAM_F, ['#b3392e', GOLD_F, '#3f7d74', '#6b4a7a']);
      frameCorners(ctx, c => {
        fEllipse(c, 56, 48, 24, 30, '#b3392e');
        fEllipse(c, 46, 38, 8, 11, 'rgba(255, 246, 230, .5)');
        fPoly(c, [[50, 76], [62, 76], [56, 86]], '#79542d');
        c.strokeStyle = '#79542d'; c.lineWidth = 3; c.beginPath(); c.moveTo(56, 86); c.quadraticCurveTo(44, 102, 58, 116); c.stroke();
        fStar4(c, 104, 40, 12, GOLD_F); fStar4(c, 36, 118, 8, '#3f7d74');
        [[30, 96, '#3f7d74'], [118, 44, '#6b4a7a']].forEach(([x, y, col]) => { c.save(); c.translate(x, y); c.rotate(.6); c.fillStyle = col; c.fillRect(-9, -3, 18, 6); c.restore(); });
      });
      frameTopRow(ctx, (c, x, i) => {
        const cols = ['#b3392e', GOLD_F, '#3f7d74', '#6b4a7a'];
        if (i % 2) fCircle(c, x, 15, 5, cols[i % 4]);
        else { c.save(); c.translate(x, 15); c.rotate(i * .5); c.fillStyle = cols[(i + 1) % 4]; c.fillRect(-10, -3.5, 20, 7); c.restore(); }
      });
    } },
    { id: 'paws', name: 'Paw Prints', group: 'bears', draw (ctx) {
      frameBase(ctx, '#5a3d22', '#d9a45b');
      frameCorners(ctx, c => {
        fPaw(c, 58, 58, 44, -.3, '#d9a45b');
        fPaw(c, 48, 118, 20, .5, 'rgba(217, 164, 91, .55)');
      });
      frameTopRow(ctx, (c, x, i) => fPaw(c, x, 16, 15, i % 2 ? .35 : -.35, i % 2 ? 'rgba(217, 164, 91, .6)' : '#d9a45b'));
    } },
    { id: 'honey', name: 'Honey Pot', group: 'bears', draw (ctx) {
      frameBase(ctx, '#a86e14', CREAM_F);
      frameCorners(ctx, c => {
        fPoly(c, [[32, 44], [82, 44], [78, 100], [38, 100]], '#79542d');
        c.fillStyle = '#5a3d22'; c.beginPath(); c.roundRect(24, 32, 72, 16, 8); c.fill();
        fEllipse(c, 60, 52, 30, 9, GOLD_F);
        fPoly(c, [[48, 54], [58, 54], [56, 74], [53, 78], [50, 74]], GOLD_F);
        fHex(c, 112, 40, 11, GOLD_F, 4); fCircle(c, 40, 118, 5, CREAM_F);
      });
      frameTopRow(ctx, (c, x, i) => { if (i % 2) fCircle(c, x, 15, 5, GOLD_F); else fHex(c, x, 15, 9, CREAM_F, 3.5); });
    } },
    { id: 'den', name: 'The Den', group: 'bears', draw (ctx) {
      frameBase(ctx, '#4a423a', '#a89e8d');
      frameCorners(ctx, c => {
        // A rock mound hugging the corner, a dark cave opening, and a
        // warm lantern glow inside it - reads on light and dark cards.
        // Drawn at 0.7 scale (ftb-v257): the full-size mound reached
        // into the footer text box; at this size every point of the
        // scene stays left of the text strip.
        c.save(); c.scale(.7, .7);
        c.fillStyle = '#6b5d4c';
        c.beginPath();
        c.moveTo(0, 84); c.lineTo(0, 50);
        c.quadraticCurveTo(2, 12, 48, 10);
        c.quadraticCurveTo(102, 6, 116, 34);
        c.quadraticCurveTo(126, 54, 122, 84);
        c.closePath(); c.fill();
        c.fillStyle = '#171008';
        c.beginPath();
        c.moveTo(36, 84); c.lineTo(36, 62);
        c.quadraticCurveTo(36, 36, 62, 34);
        c.quadraticCurveTo(88, 36, 88, 62);
        c.lineTo(88, 84); c.closePath(); c.fill();
        const glow = c.createRadialGradient(62, 68, 2, 62, 68, 15);
        glow.addColorStop(0, 'rgba(231, 180, 74, .95)'); glow.addColorStop(.45, 'rgba(231, 180, 74, .4)'); glow.addColorStop(1, 'rgba(231, 180, 74, 0)');
        c.fillStyle = glow; c.beginPath(); c.arc(62, 68, 15, 0, Math.PI * 2); c.fill();
        fCircle(c, 62, 68, 5, '#ffd98a');
        fEllipse(c, 18, 90, 9, 4.5, '#8a8378'); fEllipse(c, 108, 92, 7, 3.5, '#57493a');
        fStar4(c, 26, 22, 6, '#f2e3c6');
        c.restore();
      });
      frameTopRow(ctx, (c, x, i) => { if (i % 2) fCircle(c, x, 15, 4, '#a89e8d'); else fPoly(c, [[x - 10, 24], [x, 6], [x + 10, 24]], '#8a8378'); });
    } },
    { id: 'bear', name: 'Bear', group: 'bears', draw (ctx) {
      frameBase(ctx, '#33523f', GOLD_F);
      frameCorners(ctx, c => {
        fBearHead(c, 50, 50, 28, '#79542d', '#a97c50');
        fCircle(c, 102, 44, 5, GOLD_F); fCircle(c, 30, 100, 5, GOLD_F);
      });
      frameTopRow(ctx, (c, x, i) => { if (i % 2) fCircle(c, x, 15, 5, GOLD_F); else fPine(c, x, 25, 19, '#4a7d5c'); });
    } },
    { id: 'berries', name: 'Berries & Fish', group: 'bears', draw (ctx) {
      frameBase(ctx, '#3d5a80', '#a8c6e0');
      frameCorners(ctx, c => {
        fFish(c, 56, 52, 62, '#a8c6e0');
        [[72, 74], [60, 92], [72, 92]].forEach(([x, y]) => fCircle(c, x, y, 9, '#7a2e4a'));
        fCircle(c, 82, 57, 8, '#7a2e4a');
        fLeaf(c, 88, 50, 18, 9, .6, '#4a7d5c');
        fWave(c, 40, 116, 13, '#7fb3c8', 5);
      });
      frameTopRow(ctx, (c, x, i) => { if (i % 2) fCircle(c, x, 15, 6, '#7a2e4a'); else fFish(c, x, 15, 26, '#a8c6e0'); });
    } },
    { id: 'pines', name: 'Forest Pines', group: 'nature', draw (ctx) {
      frameBase(ctx, '#2e4a38', '#8fae7c');
      frameCorners(ctx, c => {
        fPine(c, 40, 110, 92, '#3f6b4f'); fPine(c, 64, 110, 48, '#4a7d5c');
        fCircle(c, 26, 30, 4, '#e7c87e'); fCircle(c, 104, 22, 3, '#e7c87e');
      });
      frameTopRow(ctx, (c, x, i) => fPine(c, x, 26, i % 2 ? 15 : 20, i % 2 ? '#4a7d5c' : '#5d8a68'));
    } },
    { id: 'desert', name: 'Desert', group: 'nature', draw (ctx) {
      frameBase(ctx, '#b45f33', '#f0c475');
      frameCorners(ctx, c => {
        fCircle(c, 92, 36, 17, GOLD_F);
        c.fillStyle = '#4a7d5c';
        c.beginPath(); c.roundRect(34, 34, 17, 74, 8); c.fill();
        c.beginPath(); c.roundRect(16, 52, 13, 30, 6); c.fill();
        c.beginPath(); c.roundRect(47, 44, 13, 26, 6); c.fill();
        c.fillRect(24, 76, 9, 6); c.fillRect(43, 64, 9, 6);
        fEllipse(c, 36, 109, 34, 9, '#d98a2b');
      });
      frameTopRow(ctx, (c, x, i) => { if (i % 2) fPoly(c, [[x - 12, 23], [x - 7, 13], [x + 7, 13], [x + 12, 23]], '#d98a2b'); else fSun(c, x, 15, 7, GOLD_F); });
    } },
    { id: 'mountains', name: 'Mountains', group: 'nature', draw (ctx) {
      frameBase(ctx, '#44586e', CREAM_F);
      frameCorners(ctx, c => {
        fPeak(c, 54, 108, 52, 56, '#5d7186', true);
        fPeak(c, 30, 108, 56, 50, '#74879c', true);
      });
      frameTopRow(ctx, (c, x, i) => fPeak(c, x, 24, 26, 15, i % 2 ? '#5d7186' : '#74879c', true));
    } },
    { id: 'leaves', name: 'Leaves', group: 'nature', draw (ctx) {
      frameBase(ctx, '#66713a', '#d9c26a');
      frameCorners(ctx, c => {
        c.strokeStyle = '#4c5626'; c.lineWidth = 5; c.lineCap = 'round';
        c.beginPath(); c.moveTo(18, 108); c.quadraticCurveTo(40, 58, 92, 26); c.stroke();
        fLeaf(c, 34, 84, 34, 15, 2.5, '#7d8c46'); fLeaf(c, 52, 60, 36, 16, 1.9, '#8fa653');
        fLeaf(c, 74, 42, 34, 15, 1.2, '#a8b465'); fLeaf(c, 96, 30, 28, 13, .6, '#d9c26a');
        fLeaf(c, 30, 44, 26, 12, 3.4, '#6b7a38');
      });
      frameTopRow(ctx, (c, x, i) => fLeaf(c, x, 16, 19, 10, (i % 2 ? .8 : -.4), ['#8fa653', '#a8b465', '#d9c26a'][i % 3]));
    } },
    { id: 'river', name: 'River', group: 'nature', draw (ctx) {
      frameBase(ctx, '#2f5d6e', '#a8d8dc');
      frameCorners(ctx, c => {
        fWave(c, 52, 52, 20, '#a8d8dc', 7); fWave(c, 92, 52, 20, '#7fb3c8', 7);
        fWave(c, 44, 86, 18, '#7fb3c8', 7); fWave(c, 44, 116, 14, '#a8d8dc', 7);
        fCircle(c, 104, 26, 8, '#f2e3c6');
      });
      frameTopRow(ctx, (c, x) => fWave(c, x, 18, 13, '#a8d8dc', 5));
    } },
  ];
  const FRAME_BY_ID = Object.fromEntries(FRAMES.map(f => [f.id, f]));

  function seasonalFrameId (d = new Date()) {
    return ['winter', 'winter', 'spring', 'spring', 'spring', 'summer', 'summer', 'summer', 'fall', 'halloween', 'thanksgiving', 'winter'][d.getMonth()];
  }
  let _frameId = null;
  function frameId () {
    if (_frameId) return _frameId;
    try { const s = localStorage.getItem(FRAME_KEY); if (s && FRAME_BY_ID[s]) return (_frameId = s); } catch { /* private mode */ }
    return (_frameId = seasonalFrameId());
  }
  let lastCompose = null; // { redraw, text, title, fileBase, originals, collectionError }
  async function setFrame (id) {
    if (!FRAME_BY_ID[id]) return;
    _frameId = id;
    try { localStorage.setItem(FRAME_KEY, id); } catch { /* private mode */ }
    refreshFramePicker();
    if (overlay && !overlay.classList.contains('hidden') && lastCompose && current) {
      const keepText = current.text;
      try {
        const blob = await lastCompose.redraw();
        if (blob && current) showCard(blob, keepText, lastCompose.title, lastCompose.fileBase, lastCompose.originals, lastCompose.collectionError);
      } catch (err) { console.warn('[FTB] Frame redraw failed:', err); }
    }
  }
  function drawFrame (ctx) {
    const f = FRAME_BY_ID[frameId()];
    if (f?.draw) { ctx.save(); f.draw(ctx); ctx.restore(); }
  }
  function refreshFramePicker () {
    if (!overlay) return;
    overlay.querySelectorAll('.story-frame-chip').forEach(chip => {
      const on = chip.dataset.frame === frameId();
      chip.classList.toggle('active', on);
      chip.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
  }
  function buildFramePicker () {
    const wrapEl = document.createElement('div');
    wrapEl.className = 'story-frames';
    const groups = [['seasonal', 'Seasonal'], ['bears', 'Bears'], ['nature', 'Nature']];
    groups.forEach(([g, label]) => {
      const gl = document.createElement('div');
      gl.className = 'story-frame-group-label';
      gl.textContent = label;
      const row = document.createElement('div');
      row.className = 'story-frame-row';
      row.dataset.group = g;
      FRAMES.filter(f => f.group === g).forEach(f => {
        const chip = document.createElement('button');
        chip.type = 'button';
        chip.className = 'story-frame-chip';
        chip.dataset.frame = f.id;
        const cv = document.createElement('canvas');
        cv.width = 63; cv.height = 112; cv.className = 'story-frame-swatch';
        const c2 = cv.getContext('2d');
        c2.fillStyle = '#241610'; c2.fillRect(0, 0, 63, 112);
        if (f.draw) { c2.save(); c2.scale(63 / W, 112 / H); f.draw(c2); c2.restore(); }
        else { c2.strokeStyle = 'rgba(255, 246, 230, .5)'; c2.lineWidth = 3; c2.beginPath(); c2.moveTo(12, 88); c2.lineTo(51, 24); c2.stroke(); }
        const nm = document.createElement('span');
        nm.className = 'story-frame-name';
        nm.textContent = f.name;
        chip.append(cv, nm);
        chip.addEventListener('click', () => setFrame(f.id));
        row.appendChild(chip);
      });
      wrapEl.append(gl, row);
    });
    return wrapEl;
  }

  // Your link (feed-the-bear.com/@you when your page is public), never more than 2s to find.
  function shareLink () {
    const site = 'feed-the-bear.com';
    const ask = window.myShareLink ? window.myShareLink().catch(() => site) : Promise.resolve(site);
    return Promise.race([ask, new Promise(r => setTimeout(() => r(site), 2000))]);
  }

  // Bottom of every share image: your link on the left, a "Get it on Google
  // Play" badge on the right, so each share works as a small ad for the app.
  // `s` scales it (1 on the 1080-wide cards).
  function brand (ctx, { x, y, w, link, s = 1, font = FONT, gold = GOLD }) {
    const bw = 292 * s, bh = 86 * s, bx = x + w - bw, by = y - bh / 2;
    ctx.save();
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'left';
    ctx.fillStyle = gold;
    let size = 38 * s;
    ctx.font = `800 ${size}px ${font}`;
    while (ctx.measureText(link).width > w - bw - 30 * s && size > 20 * s) { size -= 2 * s; ctx.font = `800 ${size}px ${font}`; }
    ctx.fillText(link, x, y);
    // No Google Play badge from the iPhone app (Apple's rules).
    if (window.FTB_IOS_APP) { ctx.restore(); return; }
    // The badge
    const r = 16 * s;
    ctx.beginPath();
    ctx.moveTo(bx + r, by); ctx.arcTo(bx + bw, by, bx + bw, by + bh, r); ctx.arcTo(bx + bw, by + bh, bx, by + bh, r);
    ctx.arcTo(bx, by + bh, bx, by, r); ctx.arcTo(bx, by, bx + bw, by, r); ctx.closePath();
    ctx.fillStyle = '#000'; ctx.fill();
    ctx.strokeStyle = 'rgba(255, 255, 255, .45)'; ctx.lineWidth = 2 * s; ctx.stroke();
    const tx = bx + 26 * s, ty = y;
    ctx.beginPath(); ctx.moveTo(tx, ty - 22 * s); ctx.lineTo(tx + 34 * s, ty); ctx.lineTo(tx, ty + 22 * s); ctx.closePath();
    const g = ctx.createLinearGradient(tx, ty - 22 * s, tx + 34 * s, ty + 22 * s);
    g.addColorStop(0, '#00d7fe'); g.addColorStop(0.4, '#00f076'); g.addColorStop(0.7, '#ffd400'); g.addColorStop(1, '#ff3a44');
    ctx.fillStyle = g; ctx.fill();
    ctx.fillStyle = '#fff';
    ctx.font = `600 ${17 * s}px ${font}`;
    ctx.fillText('GET IT ON', tx + 52 * s, ty - 15 * s);
    ctx.font = `700 ${32 * s}px ${font}`;
    ctx.fillText('Google Play', tx + 52 * s, ty + 14 * s);
    ctx.restore();
  }

  async function draw (r) {
    const canvas = document.createElement('canvas');
    canvas.width = W; canvas.height = H;
    const ctx = canvas.getContext('2d');
    try { await document.fonts?.load(`800 64px Manrope`); } catch { /* system font is fine */ }

    const picks = pickDishes(r);
    const [hero, cub] = await Promise.all([loadImage(heroPhotoFor(r, picks)), loadImage('assets/cub-avatar.jpg')]);
    if (heroPhotoFor(r, picks) && !hero) throw new Error('Your photo could not load. Reattach it before sharing.');

    // Background: the food photo fading into warm brown, or just the brown.
    const BASE = '#1c120b';
    const bg = ctx.createLinearGradient(0, 0, 0, H * .6);
    bg.addColorStop(0, '#3a2414'); bg.addColorStop(1, BASE);
    ctx.fillStyle = BASE; ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = bg; ctx.fillRect(0, 0, W, H * .6);
    // Room for the dish sections decides how high the title sits (and how tall the photo is).
    const FLOOR = H - 250;
    const rows = [picks.get, picks.want, picks.skip].filter(d => d.length);
    const need = rows.reduce((n, d) => n + 50 + 56 + 78 * d.length, 0);
    ctx.font = `800 92px ${FONT}`;
    const titleLines = wrap(ctx, r.name, W - PAD * 2, 2);
    const titleH = 104 * titleLines.length + (r.cuisine || r.myRating ? 62 : 0) + 56;
    const titleY = Math.max(380, Math.min(hero ? 860 : 820, FLOOR - need - titleH));
    const heroH = titleY + 160;
    if (hero) {
      cover(ctx, hero, 0, 0, W, heroH);
      const fade = ctx.createLinearGradient(0, heroH * .35, 0, heroH);
      fade.addColorStop(0, 'rgba(28, 18, 11, 0)'); fade.addColorStop(1, BASE);
      ctx.fillStyle = fade; ctx.fillRect(0, 0, W, heroH);
      const top = ctx.createLinearGradient(0, 0, 0, 260);
      top.addColorStop(0, 'rgba(0, 0, 0, .55)'); top.addColorStop(1, 'rgba(0, 0, 0, 0)');
      ctx.fillStyle = top; ctx.fillRect(0, 0, W, 260);
    } else {
      ctx.globalAlpha = .14; ctx.font = '400px serif'; ctx.textAlign = 'center';
      ctx.fillText(window.cuisineEmoji?.(r.cuisine) || '🍽️', W / 2, Math.min(600, titleY - 80));
      ctx.globalAlpha = 1; ctx.textAlign = 'left';
    }

    // Brand
    if (cub) {
      ctx.save(); ctx.beginPath(); ctx.arc(PAD + 40, 130, 40, 0, Math.PI * 2); ctx.clip();
      cover(ctx, cub, PAD, 90, 80, 80); ctx.restore();
      ctx.strokeStyle = '#e7c48a'; ctx.lineWidth = 5; ctx.beginPath(); ctx.arc(PAD + 40, 130, 40, 0, Math.PI * 2); ctx.stroke();
    }
    ctx.fillStyle = CREAM; ctx.font = `800 34px ${FONT}`;
    ctx.fillText('FEED THE BEAR', PAD + (cub ? 104 : 0), 143);

    // Title
    let y = titleY;
    ctx.fillStyle = GOLD; ctx.font = `800 36px ${FONT}`;
    ctx.fillText('WHAT TO ORDER AT', PAD, y);
    ctx.fillStyle = CREAM; ctx.font = `800 92px ${FONT}`;
    titleLines.forEach(l => { y += 104; ctx.fillText(l, PAD, y); });
    if (r.cuisine || r.myRating) {
      y += 62; ctx.font = `700 40px ${FONT}`;
      let x = PAD;
      if (r.cuisine) { ctx.fillStyle = DIM; ctx.fillText(r.cuisine, x, y); x += ctx.measureText(r.cuisine).width + 28; }
      if (r.myRating) { ctx.fillStyle = GOLD; ctx.fillText(stars(r.myRating), x, y); }
    }
    y += 56;

    // Dish sections
    const section = (title, dishes, bgc, fg, rowFont) => {
      if (!dishes.length || y + 50 + 56 + 78 > FLOOR) return;
      y += 50;
      pill(ctx, title, PAD, y, bgc, fg);
      y += 56;
      dishes.forEach(d => {
        if (y + 78 > FLOOR) return;
        y += 78;
        ctx.fillStyle = CREAM; ctx.font = rowFont;
        const st = stars(d.rating);
        ctx.font = `700 40px ${FONT}`;
        const stW = st ? ctx.measureText(st).width + 24 : 0;
        ctx.font = rowFont;
        ctx.fillText(wrap(ctx, d.name, W - PAD * 2 - stW, 1)[0], PAD, y);
        if (st) { ctx.fillStyle = GOLD; ctx.font = `700 40px ${FONT}`; ctx.textAlign = 'right'; ctx.fillText(st, W - PAD, y); ctx.textAlign = 'left'; }
      });
    };
    section(picks.get[0]?.verdict === 'again' ? 'GET THIS' : 'WORTH IT', picks.get, GOLD, '#1b130b', `800 60px ${FONT}`);
    section('NEXT TIME', picks.want, 'rgba(255, 246, 230, .16)', CREAM, `700 50px ${FONT}`);
    section('SKIP', picks.skip, 'rgba(207, 109, 99, .3)', '#ffd9d3', `600 46px ${FONT}`);

    drawFrame(ctx);
    // Footer
    ctx.fillStyle = 'rgba(255, 246, 230, .14)'; ctx.fillRect(PAD, H - 196, W - PAD * 2, 2);
    ctx.fillStyle = DIM; ctx.font = `700 34px ${FONT}`;
    ctx.fillText('Remember every great bite', PAD, H - 140);
    brand(ctx, { x: PAD, y: H - 82, w: W - PAD * 2, link: await shareLink() });

    return new Promise(resolve => canvas.toBlob(resolve, 'image/png'));
  }

  function buildOverlay () {
    const el = document.createElement('div');
    el.id = 'story-card-overlay';
    el.className = 'story-overlay hidden';
    el.setAttribute('role', 'dialog');
    el.setAttribute('aria-modal', 'true');
    el.setAttribute('aria-label', 'Share card');
    el.innerHTML = `
      <div class="story-sheet">
        <button type="button" class="story-x" aria-label="Close">✕</button>
        <img class="story-img" alt="" />
        <div class="story-actions">
          <button type="button" class="btn-primary story-share">Share</button>
          <button type="button" class="story-save">Save image</button>
          <button type="button" class="story-copy">Copy text</button>
        </div>
        <details class="story-caption"><summary>Edit caption</summary>
          <label>Your social caption<textarea class="form-input story-caption-text" rows="3" maxlength="2000"></textarea></label>
          <span class="story-caption-status" role="status"></span>
        </details>
        <div class="story-share-help hidden" role="status">
          <strong>Post your card to TikTok, Instagram or Facebook</strong>
          <p class="story-share-message"></p>
          <p>Choose Save image, open your social app and upload the card as a post or Story. Use Copy text to paste your caption. Nothing posts automatically.</p>
        </div>
        <details class="story-collection hidden"><summary>Your original photos &amp; video</summary>
          <p>Share the cover and originals together when supported, or save individual files to upload in your social app. Apps decide what they accept.</p>
          <button type="button" class="btn-primary story-share-all">Share card + originals</button>
          <div class="story-files"></div>
          <span class="story-collection-status" role="status"></span>
        </details>
      </div>`;
    document.body.appendChild(el);
    el.querySelector('.story-sheet').insertBefore(buildFramePicker(), el.querySelector('.story-actions'));
    el.addEventListener('click', e => { if (e.target === el) close(); });
    el.querySelector('.story-x').addEventListener('click', close);
    el.querySelector('.story-share').addEventListener('click', shareNow);
    el.querySelector('.story-save').addEventListener('click', save);
    el.querySelector('.story-copy').addEventListener('click', copy);
    el.querySelector('.story-caption-text').addEventListener('input', e => {
      if (current) current.text = e.target.value;
    });
    el.querySelector('.story-share-all').addEventListener('click', async () => {
      if (!current) return;
      const snapshot = current;
      try { await navigator.share({ title: snapshot.name, text: snapshot.text, files: [snapshot.file, ...snapshot.originals] }); }
      catch (err) {
        if (err?.name === 'AbortError' || current !== snapshot || el.classList.contains('hidden')) return;
        console.warn('[FTB] Collection sharing failed:', err);
        el.querySelector('.story-collection-status').textContent = 'Sharing was blocked. Save the individual files below and upload them in your social app.';
      }
    });
    el.querySelector('.story-files').addEventListener('click', e => {
      const button = e.target.closest('[data-file]');
      const file = button && current?.originals[Number(button.dataset.file)];
      if (!file) return;
      const url = URL.createObjectURL(file);
      const a = document.createElement('a'); a.href = url; a.download = file.name;
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 2000);
      el.querySelector('.story-collection-status').textContent = 'Download requested. Upload this file in your social app.';
    });
    document.addEventListener('keydown', e => { if (e.key === 'Escape' && !el.classList.contains('hidden')) close(); });
    return el;
  }

  function close () {
    overlay?.classList.add('hidden');
    const img = overlay?.querySelector('.story-img');
    if (img?.src) { URL.revokeObjectURL(img.src); img.removeAttribute('src'); }
    current = null;
    if (typeof window.maybeHideOverlay === 'function') window.maybeHideOverlay();
  }

  async function shareNow () {
    if (!current) return;
    const snapshot = current;
    overlay.querySelector('.story-share-help').classList.add('hidden');
    track('story_card_shared', {});
    const data = { title: current.name, text: current.text, files: [current.file] };
    if (navigator.share && navigator.canShare?.({ files: [current.file] })) {
      try { await navigator.share(data); return; }
      catch (err) {
        if (err?.name === 'AbortError') return;
        if (current !== snapshot || overlay.classList.contains('hidden')) return;
        console.warn('[FTB] Story sharing failed:', err);
        showShareHelp('Your browser blocked image sharing. Your card is still ready to save and post.');
        return;
      }
    }
    showShareHelp('This browser cannot open a share sheet for image files. You can still post your card using the steps below.');
  }

  function showShareHelp (message) {
    const help = overlay.querySelector('.story-share-help');
    help.querySelector('.story-share-message').textContent = message;
    help.classList.remove('hidden');
    help.scrollIntoView({ block: 'nearest' });
  }

  function save () {
    if (!current) return;
    track('story_card_saved', {});
    const url = URL.createObjectURL(current.blob);
    const a = document.createElement('a');
    a.href = url; a.download = current.file.name;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
    window.showToast?.('Download requested', 'Once saved, upload it in your social app or send it to a friend.', 'info');
  }

  async function copy () {
    if (!current) return;
    const snapshot = current;
    const status = overlay.querySelector('.story-caption-status');
    status.textContent = '';
    try {
      await navigator.clipboard.writeText(snapshot.text);
      if (current !== snapshot || overlay.classList.contains('hidden')) return;
      window.showToast?.('Copied!', 'Paste it to a friend who is going.', 'success');
    } catch (err) {
      if (current !== snapshot || overlay.classList.contains('hidden')) return;
      console.warn('[FTB] Story caption copy failed:', err);
      overlay.querySelector('.story-caption').open = true;
      const caption = overlay.querySelector('.story-caption-text');
      caption.focus(); caption.select();
      status.textContent = 'Copying was blocked. Select the caption above and copy it manually.';
    }
  }

  /* ── I Made This cards: the dish photo IS the card ──────────
     A make has almost no text (a name, maybe one line of notes),
     so the generic story layout - a fixed photo band on top, the
     branding floor at the bottom - left a giant empty middle when
     the make had no notes. Here the photo fills the whole card and
     the words sit in a block anchored just above the footer, sized
     by what the make actually has. No photo: the cub takes the
     upper card instead, over the same anchored block. */
  async function drawMakeStory (spec) {
    const canvas = document.createElement('canvas');
    canvas.width = W; canvas.height = H;
    const ctx = canvas.getContext('2d');
    try { await document.fonts?.load(`800 64px Manrope`); } catch { /* system font is fine */ }
    const [hero, cub] = await Promise.all([loadImage(spec.photo || ''), loadImage('assets/cub-avatar.jpg')]);
    if (spec.photo && !hero) throw new Error('Your photo could not load. Reattach it before sharing.');

    const BASE = '#1c120b';
    ctx.fillStyle = BASE; ctx.fillRect(0, 0, W, H);
    if (hero) {
      cover(ctx, hero, 0, 0, W, H);
      const top = ctx.createLinearGradient(0, 0, 0, 260);
      top.addColorStop(0, 'rgba(0, 0, 0, .55)'); top.addColorStop(1, 'rgba(0, 0, 0, 0)');
      ctx.fillStyle = top; ctx.fillRect(0, 0, W, 260);
      const scrim = ctx.createLinearGradient(0, H - 1040, 0, H);
      scrim.addColorStop(0, 'rgba(28, 18, 11, 0)');
      scrim.addColorStop(.55, 'rgba(28, 18, 11, .62)');
      scrim.addColorStop(1, 'rgba(28, 18, 11, .97)');
      ctx.fillStyle = scrim; ctx.fillRect(0, H - 1040, W, 1040);
    } else {
      const bg = ctx.createLinearGradient(0, 0, 0, H * .6);
      bg.addColorStop(0, '#3a2414'); bg.addColorStop(1, BASE);
      ctx.fillStyle = bg; ctx.fillRect(0, 0, W, H * .6);
      if (cub) {
        ctx.save(); ctx.beginPath(); ctx.arc(W / 2, 580, 210, 0, Math.PI * 2); ctx.clip();
        cover(ctx, cub, W / 2 - 210, 370, 420, 420); ctx.restore();
        ctx.strokeStyle = '#e7c48a'; ctx.lineWidth = 6; ctx.beginPath(); ctx.arc(W / 2, 580, 210, 0, Math.PI * 2); ctx.stroke();
      } else {
        ctx.globalAlpha = .14; ctx.font = '400px serif'; ctx.textAlign = 'center';
        ctx.fillText('🍽️', W / 2, 700);
        ctx.globalAlpha = 1; ctx.textAlign = 'left';
      }
    }

    // Brand row, same as every card.
    if (cub) {
      ctx.save(); ctx.beginPath(); ctx.arc(PAD + 40, 130, 40, 0, Math.PI * 2); ctx.clip();
      cover(ctx, cub, PAD, 90, 80, 80); ctx.restore();
      ctx.strokeStyle = '#e7c48a'; ctx.lineWidth = 5; ctx.beginPath(); ctx.arc(PAD + 40, 130, 40, 0, Math.PI * 2); ctx.stroke();
    }
    ctx.fillStyle = CREAM; ctx.font = `800 34px ${FONT}`;
    ctx.fillText('FEED THE BEAR', PAD + (cub ? 104 : 0), 143);

    // The words, measured first so the block can sit on its anchor:
    // its last line ends just above the footer rule, however much
    // or little the make has to say.
    ctx.font = `800 88px ${FONT}`;
    const titleLines = wrap(ctx, spec.title || '', W - PAD * 2, 2);
    const TONES = { gold: [GOLD, '#1b130b'], soft: ['rgba(255, 246, 230, .16)', CREAM], skip: ['rgba(207, 109, 99, .3)', '#ffd9d3'] };
    const sections = (spec.sections || [])
      .map(sec => ({ ...sec, items: (sec.items || []).filter(Boolean) }))
      .filter(sec => sec.items.length);
    const sectionsH = sections.reduce((n, sec) => n + 50 + 56 + 72 * sec.items.length, 0);
    const contentH = 48 + 100 * titleLines.length + (spec.sub || spec.stars ? 60 : 0) + sectionsH;
    let y = Math.max(760, H - 244 - contentH);

    ctx.fillStyle = GOLD; ctx.font = `800 36px ${FONT}`;
    ctx.fillText(String(spec.kicker || '').toUpperCase(), PAD, y + 36);
    y += 48;
    ctx.fillStyle = CREAM; ctx.font = `800 88px ${FONT}`;
    titleLines.forEach(l => { y += 100; ctx.fillText(l, PAD, y); });
    if (spec.sub || spec.stars) {
      y += 60; ctx.font = `700 40px ${FONT}`;
      let x = PAD;
      if (spec.sub) { ctx.fillStyle = DIM; const t = wrap(ctx, spec.sub, W - PAD * 2 - (spec.stars ? 260 : 0), 1)[0]; ctx.fillText(t, x, y); x += ctx.measureText(t).width + 28; }
      if (spec.stars) { ctx.fillStyle = GOLD; ctx.fillText(stars(spec.stars), x, y); }
    }
    sections.forEach(sec => {
      y += 50;
      const [bgc, fg] = TONES[sec.tone] || TONES.gold;
      pill(ctx, String(sec.label).toUpperCase(), PAD, y, bgc, fg);
      y += 56;
      sec.items.forEach(t => {
        y += 72;
        ctx.fillStyle = CREAM; ctx.font = `700 48px ${FONT}`;
        ctx.fillText(wrap(ctx, t, W - PAD * 2, 1)[0], PAD, y);
      });
    });

    drawFrame(ctx);
    // Footer, same floor as every card.
    ctx.fillStyle = 'rgba(255, 246, 230, .14)'; ctx.fillRect(PAD, H - 196, W - PAD * 2, 2);
    ctx.fillStyle = DIM; ctx.font = `700 34px ${FONT}`;
    ctx.fillText(spec.footer || 'Remember every great bite', PAD, H - 140);
    brand(ctx, { x: PAD, y: H - 82, w: W - PAD * 2, link: await shareLink() });
    return new Promise(resolve => canvas.toBlob(resolve, 'image/png'));
  }

  /* ── Any story: a meal you just ate, your month in food, a trip guide ──
     spec: { kicker, title, sub, stars, photo, stats: [{ n, label }],
             sections: [{ label, items: [text], tone: 'gold'|'soft'|'skip' }] } */
  async function drawStory (spec) {
    if (spec.kind === 'meal' || spec.kind === 'spot') return drawPlaceStory(spec);
    if (spec.kind === 'make') return drawMakeStory(spec);
    const canvas = document.createElement('canvas');
    canvas.width = W; canvas.height = H;
    const ctx = canvas.getContext('2d');
    try { await document.fonts?.load(`800 64px Manrope`); } catch { /* system font is fine */ }
    const [hero, cub] = await Promise.all([loadImage(spec.photo || ''), loadImage('assets/cub-avatar.jpg')]);

    const BASE = '#1c120b';
    ctx.fillStyle = BASE; ctx.fillRect(0, 0, W, H);
    const bg = ctx.createLinearGradient(0, 0, 0, H * .6);
    bg.addColorStop(0, '#3a2414'); bg.addColorStop(1, BASE);
    ctx.fillStyle = bg; ctx.fillRect(0, 0, W, H * .6);

    const heroH = hero ? 980 : 0;
    if (hero) {
      cover(ctx, hero, 0, 0, W, heroH);
      const fade = ctx.createLinearGradient(0, heroH * .4, 0, heroH);
      fade.addColorStop(0, 'rgba(28, 18, 11, 0)'); fade.addColorStop(1, BASE);
      ctx.fillStyle = fade; ctx.fillRect(0, 0, W, heroH);
      const top = ctx.createLinearGradient(0, 0, 0, 260);
      top.addColorStop(0, 'rgba(0, 0, 0, .55)'); top.addColorStop(1, 'rgba(0, 0, 0, 0)');
      ctx.fillStyle = top; ctx.fillRect(0, 0, W, 260);
    }
    if (cub) {
      ctx.save(); ctx.beginPath(); ctx.arc(PAD + 40, 130, 40, 0, Math.PI * 2); ctx.clip();
      cover(ctx, cub, PAD, 90, 80, 80); ctx.restore();
      ctx.strokeStyle = '#e7c48a'; ctx.lineWidth = 5; ctx.beginPath(); ctx.arc(PAD + 40, 130, 40, 0, Math.PI * 2); ctx.stroke();
    }
    ctx.fillStyle = CREAM; ctx.font = `800 34px ${FONT}`;
    ctx.fillText('FEED THE BEAR', PAD + (cub ? 104 : 0), 143);

    const FLOOR = H - 250;
    let y = hero ? heroH - 120 : 420;
    ctx.fillStyle = GOLD; ctx.font = `800 36px ${FONT}`;
    ctx.fillText(String(spec.kicker || '').toUpperCase(), PAD, y);
    ctx.fillStyle = CREAM; ctx.font = `800 88px ${FONT}`;
    wrap(ctx, spec.title || '', W - PAD * 2, 2).forEach(l => { y += 100; ctx.fillText(l, PAD, y); });
    if (spec.sub || spec.stars) {
      y += 60; ctx.font = `700 40px ${FONT}`;
      let x = PAD;
      if (spec.sub) { ctx.fillStyle = DIM; const t = wrap(ctx, spec.sub, W - PAD * 2 - (spec.stars ? 260 : 0), 1)[0]; ctx.fillText(t, x, y); x += ctx.measureText(t).width + 28; }
      if (spec.stars) { ctx.fillStyle = GOLD; ctx.fillText(stars(spec.stars), x, y); }
    }

    // Stat tiles: big numbers in a row of up to three.
    const stats = (spec.stats || []).slice(0, 3);
    if (stats.length) {
      y += 60;
      const gap = 24, tw = (W - PAD * 2 - gap * (stats.length - 1)) / stats.length;
      stats.forEach((s, i) => {
        const x = PAD + i * (tw + gap);
        ctx.fillStyle = 'rgba(255, 246, 230, .09)';
        ctx.beginPath(); ctx.roundRect(x, y, tw, 190, 28); ctx.fill();
        ctx.fillStyle = GOLD; ctx.font = `800 84px ${FONT}`; ctx.textAlign = 'center';
        ctx.fillText(String(s.n), x + tw / 2, y + 100);
        ctx.fillStyle = DIM; ctx.font = `700 30px ${FONT}`;
        ctx.fillText(wrap(ctx, s.label, tw - 30, 1)[0], x + tw / 2, y + 152);
        ctx.textAlign = 'left';
      });
      y += 190;
    }

    const TONES = { gold: [GOLD, '#1b130b'], soft: ['rgba(255, 246, 230, .16)', CREAM], skip: ['rgba(207, 109, 99, .3)', '#ffd9d3'] };
    (spec.sections || []).forEach(sec => {
      const items = (sec.items || []).filter(Boolean);
      if (!items.length || y + 50 + 56 + 72 > FLOOR) return;
      y += 50;
      const [bgc, fg] = TONES[sec.tone] || TONES.gold;
      pill(ctx, String(sec.label).toUpperCase(), PAD, y, bgc, fg);
      y += 56;
      items.forEach(t => {
        if (y + 72 > FLOOR) return;
        y += 72;
        ctx.fillStyle = CREAM; ctx.font = `700 48px ${FONT}`;
        ctx.fillText(wrap(ctx, t, W - PAD * 2, 1)[0], PAD, y);
      });
    });

    drawFrame(ctx);
    ctx.fillStyle = 'rgba(255, 246, 230, .14)'; ctx.fillRect(PAD, H - 196, W - PAD * 2, 2);
    ctx.fillStyle = DIM; ctx.font = `700 34px ${FONT}`;
    ctx.fillText(spec.footer || 'Remember every great bite', PAD, H - 140);
    brand(ctx, { x: PAD, y: H - 82, w: W - PAD * 2, link: await shareLink() });
    return new Promise(resolve => canvas.toBlob(resolve, 'image/png'));
  }

  async function drawPlaceStory (spec) {
    const sources = [...new Set([...(spec.photos || []), spec.photo].filter(Boolean))].slice(0, 3);
    const images = await Promise.all(sources.map(loadImage));
    if (images.some(img => !img)) throw new Error('Your photo could not load. Reattach it or choose another photo before sharing.');
    const canvas = document.createElement('canvas');
    canvas.width = W; canvas.height = H;
    const ctx = canvas.getContext('2d');
    try { await document.fonts?.load(`800 64px Manrope`); } catch { /* system font is fine */ }
    ctx.fillStyle = '#fff6e6'; ctx.fillRect(0, 0, W, H);
    const photo = (img, x, y, w, h) => {
      ctx.save(); ctx.beginPath(); ctx.roundRect(x, y, w, h, 32); ctx.clip();
      cover(ctx, img, x, y, w, h); ctx.restore();
    };
    ctx.fillStyle = '#79542d'; ctx.font = `800 30px ${FONT}`;
    ctx.fillText(wrap(ctx, String(spec.kicker || 'My food find').toUpperCase(), W - PAD * 2, 1)[0], PAD, 130);
    ctx.fillStyle = '#21170f'; ctx.font = `800 76px ${FONT}`;
    let y = 158;
    wrap(ctx, spec.place || spec.title || '', W - PAD * 2, 2).forEach(line => { y += 86; ctx.fillText(line, PAD, y); });
    ctx.fillStyle = '#79542d'; ctx.font = `600 32px ${FONT}`;
    wrap(ctx, spec.location || spec.sub || '', W - PAD * 2, 1).forEach(line => { y += 48; ctx.fillText(line, PAD, y); });
    const top = y + 40;
    const bottom = 1450;
    if (images.length) {
      const extras = images.length - 1;
      const heroH = bottom - top - (extras ? 290 : 0);
      photo(images[0], PAD, top, W - PAD * 2, heroH);
      if (extras) {
        const gap = 20, width = (W - PAD * 2 - gap * (extras - 1)) / extras;
        images.slice(1).forEach((img, i) => photo(img, PAD + i * (width + gap), top + heroH + gap, width, 270));
      }
    } else {
      ctx.fillStyle = '#efe1ca'; ctx.beginPath(); ctx.roundRect(PAD, top, W - PAD * 2, bottom - top, 32); ctx.fill();
      ctx.fillStyle = '#79542d'; ctx.font = `700 40px ${FONT}`;
      ctx.fillText('A place on my food map', PAD + 40, top + 100);
    }
    y = 1520;
    ctx.fillStyle = '#21170f'; ctx.font = `800 46px ${FONT}`;
    if (spec.place && spec.title !== spec.place) {
      wrap(ctx, spec.title, W - PAD * 2, 1).forEach(line => ctx.fillText(line, PAD, y));
      y += 64;
    }
    if (spec.stars) { ctx.fillStyle = '#79542d'; ctx.fillText(stars(spec.stars), PAD, y); y += 64; }
    for (const section of spec.sections || []) {
      for (const item of section.items || []) {
        if (!item || y > 1740) continue;
        ctx.fillStyle = '#79542d'; ctx.font = `600 34px ${FONT}`;
        wrap(ctx, item, W - PAD * 2, 2).forEach(line => { if (y <= 1740) { ctx.fillText(line, PAD, y); y += 46; } });
      }
    }
    drawFrame(ctx);
    ctx.fillStyle = '#d7c2a1'; ctx.fillRect(PAD, 1800, W - PAD * 2, 2);
    ctx.fillStyle = '#79542d'; ctx.font = `700 26px ${FONT}`;
    ctx.fillText('FEED THE BEAR', PAD, 1850);
    ctx.textAlign = 'right';
    ctx.fillText(wrap(ctx, await shareLink(), 560, 1)[0], W - PAD, 1850);
    return new Promise(resolve => canvas.toBlob(resolve, 'image/png'));
  }

  function showCard (blob, text, title, fileBase, originals = [], collectionError = '') {
    overlay = overlay || buildOverlay();
    if (!blob) throw new Error('Could not draw the card');
    const name = `${String(fileBase || 'feed-the-bear').replace(/[^a-z0-9]+/gi, '-').replace(/^-|-$/g, '').toLowerCase() || 'feed-the-bear'}.png`;
    current = { blob, file: new File([blob], name, { type: 'image/png' }), text, name: title, originals };
    const img = overlay.querySelector('.story-img');
    if (img.src) URL.revokeObjectURL(img.src);
    img.src = URL.createObjectURL(blob);
    img.alt = title;
    overlay.querySelector('.story-share').textContent = 'Share card';
    overlay.querySelector('.story-save').classList.remove('hidden');
    overlay.querySelector('.story-share-help').classList.add('hidden');
    overlay.querySelector('.story-caption').open = false;
    overlay.querySelector('.story-caption-text').value = text || '';
    overlay.querySelector('.story-caption-status').textContent = '';
    const collection = overlay.querySelector('.story-collection');
    collection.classList.toggle('hidden', !originals.length && !collectionError);
    collection.open = false;
    overlay.querySelector('.story-collection-status').textContent = collectionError;
    overlay.querySelector('.story-files').replaceChildren();
    originals.forEach((file, i) => {
      const button = document.createElement('button'); button.type = 'button'; button.dataset.file = i;
      button.textContent = file.type.startsWith('video/') ? 'Save video clip' : `Save photo ${i + 1}`;
      overlay.querySelector('.story-files').appendChild(button);
    });
    const shareAll = overlay.querySelector('.story-share-all');
    shareAll.disabled = !navigator.share || !navigator.canShare?.({ files: [current.file, ...originals] });
    if (shareAll.disabled && !collectionError && originals.length) {
      overlay.querySelector('.story-collection-status').textContent = 'This device cannot share the whole collection at once. Save individual files below.';
    }
    overlay.classList.remove('hidden');
    document.body.classList.add('overlay-open');
    refreshFramePicker();
  }

  // Draws the card for restaurant `r` and opens the preview.
  async function open (r, text) {
    const generation = _dataGeneration;
    const blob = await draw(r);
    if (generation !== _dataGeneration) return;
    lastCompose = { redraw: () => draw(r), text, title: `What to order at ${r.name}`, fileBase: `${r.name}-what-to-order`, originals: [], collectionError: '' };
    showCard(blob, text, `What to order at ${r.name}`, `${r.name}-what-to-order`);
    track('story_card_opened', { kind: 'order' });
  }

  async function openStory (spec, text, fileBase) {
    const generation = _dataGeneration;
    const blob = await drawStory(spec);
    const originals = [];
    let collectionError = '';
    const sources = window.mergeFoodMedia ? window.mergeFoodMedia([], spec.media || [], { notify: false }) : [];
    for (const [i, item] of sources.entries()) {
      try {
        const response = await fetch(item.photo);
        if (!response.ok) throw new Error(`Photo ${i + 1} could not load`);
        const photo = await response.blob();
        if (!photo.type.startsWith('image/')) throw new Error(`Photo ${i + 1} is not a readable image`);
        // A video's poster is used on the cover; the original clip is a separate file.
        if (!item.video) originals.push(new File([photo], `food-photo-${i + 1}.${photo.type.includes('png') ? 'png' : 'jpg'}`, { type: photo.type }));
        if (item.video) {
          const video = await window.getFoodVideo(item.video);
          if (!video) throw new Error('The video clip is not on this device');
          originals.push(new File([video], `food-video.${video.type.includes('mp4') ? 'mp4' : video.type.includes('quicktime') ? 'mov' : 'webm'}`, { type: video.type }));
        }
      } catch (err) {
        console.warn('[FTB] Original media preparation failed:', err);
        collectionError = `${err.message}. Your cover is ready; unavailable originals cannot be shared.`;
      }
      if (generation !== _dataGeneration) return;
    }
    if (generation !== _dataGeneration) return;
    lastCompose = { redraw: () => drawStory(spec), text, title: spec.title || 'Feed The Bear', fileBase: fileBase || spec.title, originals, collectionError };
    showCard(blob, text, spec.title || 'Feed The Bear', fileBase || spec.title, originals, collectionError);
    track('story_card_opened', { kind: spec.kind || 'story' });
  }

  return { open, openStory, draw, drawStory, close, pickDishes, photosFor, brand, shareLink,
    frames: FRAMES.map(({ id, name, group }) => ({ id, name, group })), frameId, setFrame, seasonalFrameId };
})();
