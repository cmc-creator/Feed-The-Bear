/* ════════════════════════════════════════════════════════════
   Feed The Bear - Import, round two (ftb-v249)
   Three more ways into the same import preview:
   - a Google Maps / Apple Maps shared list link, read by the
     server (api/maps-list.js) because the browser cannot;
   - a Google Takeout "Saved Places" CSV, parsed here with a
     real CSV parser (quoted fields carry commas);
   - a photo of a paper or screenshot list, read with OCR that
     runs entirely on this device - the image never leaves it.
   Everything lands through app.js's ftbImportAddEntries or the
   paste box, so the title-line, dedupe and free-limit rules are
   the same ones pasted text gets.
   Only window.ftbCsvToEntries and window.ftbCleanOcrText are
   global (app.js and the tests use them).
   ════════════════════════════════════════════════════════════ */

(() => {
  'use strict';

  const $ = id => document.getElementById(id);
  const status = (id, text) => { const el = $(id); if (el) el.textContent = text || ''; };

  /* ── CSV (Google Takeout "Saved Places") ─────────────────── */
  // RFC-4180-ish: quoted fields, "" escapes, commas and newlines
  // inside quotes, CRLF or LF rows.
  function parseCsv (text) {
    const rows = [];
    let row = [], field = '', inQuotes = false;
    const s = String(text || '').replace(/^\ufeff/, '');
    for (let i = 0; i < s.length; i++) {
      const c = s[i];
      if (inQuotes) {
        if (c === '"') {
          if (s[i + 1] === '"') { field += '"'; i++; }
          else inQuotes = false;
        } else field += c;
      } else if (c === '"') inQuotes = true;
      else if (c === ',') { row.push(field); field = ''; }
      else if (c === '\n' || c === '\r') {
        if (c === '\r' && s[i + 1] === '\n') i++;
        row.push(field); field = '';
        rows.push(row); row = [];
      } else field += c;
    }
    row.push(field);
    rows.push(row);
    return rows.filter(r => r.some(f => String(f).trim()));
  }

  // Takeout columns (Saved Places and Saved Lists exports):
  // Title, Note, URL, Tags, Comment - older exports shuffle the
  // order, so columns are found by header name, not position.
  function csvToEntries (text) {
    const rows = parseCsv(text);
    if (!rows.length) return [];
    const head = rows[0].map(h => String(h).trim().toLowerCase());
    const col = (...names) => head.findIndex(h => names.includes(h));
    const iName = col('title', 'name', 'place');
    if (iName < 0) return [];
    const iNote = col('note', 'comment', 'description');
    const iUrl = col('url', 'google maps url', 'link');
    const iAddr = col('address');
    const out = [];
    rows.slice(1).forEach(r => {
      const name = String(r[iName] || '').trim().slice(0, 80);
      if (name.length < 2) return;
      const note = (iNote >= 0 ? String(r[iNote] || '') : '').trim().slice(0, 300);
      out.push({
        name,
        note,
        address: iAddr >= 0 ? String(r[iAddr] || '').trim().slice(0, 200) : '',
        website: iUrl >= 0 ? String(r[iUrl] || '').trim() : '',
        checked: false,
      });
    });
    return out;
  }
  window.ftbCsvToEntries = csvToEntries;

  /* ── Maps list link ──────────────────────────────────────── */
  async function importMapsLink () {
    const input = $('import-link-input');
    const url = (input?.value || '').trim();
    if (!url) { status('import-link-status', 'Paste a list link first.'); return; }
    if (!/^https:\/\//i.test(url) || !/(goo\.gl|google\.|maps\.apple\.com)/i.test(url)) {
      status('import-link-status', 'That does not look like a Google Maps or Apple Maps link.');
      return;
    }
    const btn = $('import-link-btn');
    if (btn) btn.disabled = true;
    status('import-link-status', 'Reading that list…');
    try {
      // Same two-step as the share-name lookup: a cold sign-in can
      // refuse the first call, so wait for auth once and retry.
      let data = null;
      for (let attempt = 0; attempt < 2 && !data; attempt++) {
        const headers = typeof window.ftbApiHeaders === 'function' ? await window.ftbApiHeaders() : {};
        const resp = await fetch('/api/maps-list?url=' + encodeURIComponent(url), { headers });
        if (resp.ok) data = await resp.json().catch(() => null);
        else if (attempt === 0) {
          for (let w = 0; w < 60 && !window._ftbAuthReady; w++) await new Promise(r => setTimeout(r, 100));
        }
      }
      if (!data) { status('import-link-status', 'The list reader did not answer. Check your connection and try again.'); return; }
      if (data.blocked || !Array.isArray(data.names) || !data.names.length) {
        // Said plainly in the window, with the paste route offered.
        status('import-link-status', data.reason || 'That list could not be read. Paste the place names as text instead - one per line works.');
        return;
      }
      window.ftbImportAddEntries?.(data.names.map(n => ({ name: n.name, address: n.address || '', checked: false })), { title: data.title || '' });
      status('import-link-status', `Found ${data.names.length} place${data.names.length === 1 ? '' : 's'}${data.title ? ` on "${data.title}"` : ''}. Check the preview below, then Import.`);
      if (input) input.value = '';
      try { window.trackProductEvent?.('maps_list_imported', { count: data.names.length }); } catch { /* optional */ }
    } catch {
      status('import-link-status', 'The list reader did not answer. Check your connection and try again.');
    } finally {
      if (btn) btn.disabled = false;
    }
  }

  /* ── Photo of a list (on-device OCR) ─────────────────────── */
  let tesseractLoading = null;
  function loadTesseract () {
    if (window.Tesseract) return Promise.resolve(window.Tesseract);
    if (tesseractLoading) return tesseractLoading;
    tesseractLoading = new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = 'https://cdn.jsdelivr.net/npm/tesseract.js@5.0.5/dist/tesseract.min.js';
      s.onload = () => (window.Tesseract ? resolve(window.Tesseract) : reject(new Error('no Tesseract')));
      s.onerror = () => reject(new Error('CDN unreachable'));
      document.head.appendChild(s);
    });
    return tesseractLoading;
  }

  // OCR text is noisy: drop lines with no real words, strip the
  // bullet/checkbox glyphs it half-read, keep the rest for the
  // normal import parser (which knows titles and tick marks).
  function cleanOcrText (raw) {
    return String(raw || '').split(/\r?\n/)
      .map(l => l.replace(/[|¦_~^`]+/g, ' ').replace(/\s+/g, ' ').trim())
      .filter(l => l.length >= 2 && /[\p{L}]{2,}/u.test(l))
      .join('\n');
  }
  window.ftbCleanOcrText = cleanOcrText;

  async function importPhoto (file) {
    if (!file) return;
    status('import-photo-status', 'Reading the photo on this device…');
    try {
      const T = await loadTesseract();
      const { data } = await T.recognize(file, 'eng', {
        workerPath: 'https://cdn.jsdelivr.net/npm/tesseract.js@5.0.5/dist/worker.min.js',
        corePath: 'https://cdn.jsdelivr.net/npm/tesseract.js-core@5.0.0/',
      });
      const text = cleanOcrText(data?.text || '');
      if (!text) {
        status('import-photo-status', 'No readable list in that photo. Try a straighter, closer shot - or paste the list as text.');
        return;
      }
      const area = $('import-paste-area');
      if (area) {
        area.value = [area.value.trim(), text].filter(Boolean).join('\n');
        window.parseImportText?.();
      }
      status('import-photo-status', 'Read it - check the preview below and fix any names the photo made fuzzy.');
      try { window.trackProductEvent?.('photo_import_read', {}); } catch { /* optional */ }
    } catch {
      // The OCR library loads from a CDN; offline or blocked, the
      // honest answer is the paste box, never a silent failure.
      status('import-photo-status', 'Photo reading is not available right now (it needs a network fetch the first time). Paste the list as text instead - one place per line.');
    }
  }

  function init () {
    $('import-link-btn')?.addEventListener('click', importMapsLink);
    $('import-link-input')?.addEventListener('keydown', e => {
      if (e.key === 'Enter') { e.preventDefault(); importMapsLink(); }
    });
    $('import-photo-file')?.addEventListener('change', e => {
      importPhoto(e.target.files?.[0]);
      e.target.value = '';
    });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
