/* ════════════════════════════════════════════════════════════
   Feed The Bear - Shared SSRF-safe network helpers
   (Leading underscore: Vercel treats this as a helper, not a route.)
   ════════════════════════════════════════════════════════════ */

const dns = require('dns');

function hostOf (u) {
  try { return new URL(u).hostname.toLowerCase(); } catch { return ''; }
}

// Reject localhost, local/internal names, IPv6 literals, and private/reserved IPv4 ranges.
function isPublicHost (hostname = '') {
  const h = String(hostname).toLowerCase().replace(/^\[|\]$/g, '');
  if (!h || h === 'localhost' || h.endsWith('.localhost') || h.endsWith('.local') || h.endsWith('.internal')) return false;
  if (h.includes(':')) return false; // IPv6 literals
  const m = h.match(/^(\d+)\.(\d+)\.(\d+)\.(\d+)$/);
  if (!m) return /[a-z]/.test(h);
  const [a, b] = [Number(m[1]), Number(m[2])];
  return !(
    a === 0 || a === 10 || a === 127 ||
    (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) ||
    (a === 100 && b >= 64 && b <= 127) ||
    a >= 224
  );
}

// A public-looking hostname can still resolve to a private address (e.g. 127.0.0.1.nip.io
// or DNS rebinding), so verify every resolved address is globally routable.
async function resolvesPublic (hostname = '') {
  if (!isPublicHost(hostname)) return false;
  try {
    const addrs = await dns.promises.lookup(hostname, { all: true });
    return addrs.length > 0 && addrs.every(({ address, family }) => family === 4
      ? isPublicHost(address)
      : /^[23][0-9a-f]{3}:/i.test(address)); // IPv6: global unicast only
  } catch {
    return false;
  }
}

function safeHttpUrl (value = '') {
  const v = String(value || '').trim();
  if (!v) return '';
  try {
    const u = new URL(v);
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return '';
    return u.toString();
  } catch {
    return '';
  }
}

async function fetchWithTimeout (url, opts = {}, timeoutMs = 6000) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    return await fetch(url, { ...opts, signal: ctrl.signal });
  } finally {
    clearTimeout(timer);
  }
}

// Read at most maxBytes of a response body to avoid unbounded memory use.
async function readCapped (resp, maxBytes = 256 * 1024) {
  if (!resp.body?.getReader) return (await resp.text()).slice(0, maxBytes);
  const reader = resp.body.getReader();
  const chunks = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    total += value.length;
    if (total >= maxBytes) {
      try { await reader.cancel(); } catch { /* fine */ }
      break;
    }
  }
  return Buffer.concat(chunks).toString('utf8');
}

module.exports = { hostOf, isPublicHost, resolvesPublic, safeHttpUrl, fetchWithTimeout, readCapped };
