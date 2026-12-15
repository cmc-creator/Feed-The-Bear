/* ════════════════════════════════════════════════════════════
   Feed The Bear - Map View (Leaflet + OpenStreetMap)
   Extracted from app.js; loads Leaflet CSS/JS lazily on first open
   so cold startup doesn't download or parse 145 KB of map code.
   ════════════════════════════════════════════════════════════ */

'use strict';

const LEAFLET_CSS = 'https://unpkg.com/leaflet@1.9.4/dist/leaflet.css';
const LEAFLET_CSS_SRI = 'sha256-p4NxAoJBhIIN+hmNHrzRCf9tD/miZyoHS5obTRR9BMY=';
const LEAFLET_JS = 'https://unpkg.com/leaflet@1.9.4/dist/leaflet.js';
const LEAFLET_JS_SRI = 'sha256-20nQCchB9co0qIjJZRGuk2/Z9VM+kNiyxNV1lvTlZBo=';

let _leafletPromise = null;
function ensureLeaflet () {
  if (typeof window.L !== 'undefined') return Promise.resolve(window.L);
  if (_leafletPromise) return _leafletPromise;
  _leafletPromise = new Promise((resolve, reject) => {
    if (!document.querySelector(`link[href="${LEAFLET_CSS}"]`)) {
      const link = document.createElement('link');
      link.rel = 'stylesheet';
      link.href = LEAFLET_CSS;
      link.integrity = LEAFLET_CSS_SRI;
      link.crossOrigin = '';
      document.head.appendChild(link);
    }
    const existing = document.querySelector(`script[src="${LEAFLET_JS}"]`);
    if (existing) {
      existing.addEventListener('load', () => resolve(window.L), { once: true });
      existing.addEventListener('error', () => { _leafletPromise = null; reject(new Error('Leaflet failed to load')); }, { once: true });
      return;
    }
    const script = document.createElement('script');
    script.src = LEAFLET_JS;
    script.integrity = LEAFLET_JS_SRI;
    script.crossOrigin = '';
    script.async = true;
    script.onload = () => resolve(window.L);
    script.onerror = () => { _leafletPromise = null; reject(new Error('Leaflet failed to load')); };
    document.head.appendChild(script);
  });
  return _leafletPromise;
}

function initMap () {
  if (state.mapLeaflet || typeof window.L === 'undefined') return;
  const container = document.getElementById('map-container');
  if (!container) return;
  state.mapLeaflet = L.map(container, { center: [39.8283, -98.5795], zoom: 4 });
  // ftb-v275: CARTO's dark basemap instead of the default pale OSM tiles,
  // so the map sits in the same dark forest world as the rest of the app.
  // The tile pane gets a green tint in style.css (.leaflet-tile-pane).
  // Free with attribution, no API key; credit stays visible in the corner.
  L.tileLayer('https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png', {
    attribution: '\u00a9 <a href="https://openstreetmap.org/copyright">OpenStreetMap</a> contributors \u00a9 <a href="https://carto.com/attributions">CARTO</a>',
    subdomains: 'abcd',
    maxZoom: 20,
  }).addTo(state.mapLeaflet);
  state.mapLeaflet.on('zoomend', drawMapPins);
  window.__ftbOpenDetail = id => openDetailModal(id);
  window.__ftbDirections = id => {
    const r = state.restaurants.find(x => x.id === id);
    if (r) {
      openDirections(r);
      return;
    }
    const nearby = getNearbyDiscoveryRows(30).find(x => String(x.id) === String(id));
    if (nearby) openDirections(nearby);
  };
}

function renderMap () {
  if (!state.mapLeaflet) return;
  state.mapMarkers.forEach(m => m.remove());
  state.mapMarkers = [];
  state.mapPins = [];
  const list = getFiltered().filter(r => r.lat && r.lng);
  const nearbyFallback = !list.length
    ? getNearbyDiscoveryRows(20).filter(r => Number.isFinite(r.lat) && Number.isFinite(r.lng))
    : [];
  const mapRows = list.length ? list : nearbyFallback;
  if (!mapRows.length) {
    if (state.locationEnabled && Number.isFinite(state.userLat) && Number.isFinite(state.userLng)) {
      loadHomeDiscovery();
    }
    showToast('No Map Data', 'No map pins yet. Enable location and run Discover to load nearby markers.', 'info');
    return;
  }
  state.mapPins = mapRows.map(r => ({ r, marker: buildMapMarker(r) }));
  const bounds = mapRows.map(r => [r.lat, r.lng]);
  if (bounds.length === 1) {
    state.mapLeaflet.setView(bounds[0], 14, { animate: false });
  } else {
    state.mapLeaflet.fitBounds(bounds, { padding: [50, 50], animate: false });
  }
  drawMapPins();
  setTimeout(() => { state.mapLeaflet?.invalidateSize(); drawMapPins(); }, 150);
}

// Pins closer than this on screen merge into one numbered pin, so two spots
// on the same block don't hide each other. Tapping it zooms in to split them.
const MAP_GROUP_PX = 44;
function drawMapPins () {
  const map = state.mapLeaflet;
  if (!map || !state.mapPins) return;
  state.mapMarkers.forEach(m => m.remove());
  state.mapMarkers = [];
  const zoom = map.getZoom();
  const groups = [];
  state.mapPins.forEach(pin => {
    const pt = map.project([pin.r.lat, pin.r.lng], zoom);
    const g = groups.find(x => x.pt.distanceTo(pt) < MAP_GROUP_PX);
    if (g) g.pins.push(pin); else groups.push({ pt, pins: [pin] });
  });
  groups.forEach(g => {
    if (g.pins.length === 1) {
      const m = g.pins[0].marker.addTo(map);
      m.spotCount = 1;
      state.mapMarkers.push(m);
      return;
    }
    const n = g.pins.length;
    const visited = g.pins.every(p => !p.r._nearbyElement && p.r.status === 'visited');
    const icon = L.divIcon({
      className: '',
      html: `<div class="map-group-pin${visited ? ' visited' : ''}" aria-label="${n} places">${n}</div>`,
      iconSize: [44, 44],
      iconAnchor: [22, 22],
      popupAnchor: [0, -26],
    });
    const lls = g.pins.map(p => [p.r.lat, p.r.lng]);
    const center = lls.reduce((a, b) => [a[0] + b[0] / n, a[1] + b[1] / n], [0, 0]);
    const m = L.marker(center, { icon, keyboard: true, title: `${n} places` }).addTo(map);
    m.spotCount = n;
    m.on('click', () => {
      const b = L.latLngBounds(lls);
      const sameSpot = b.getNorthEast().equals(b.getSouthWest(), 1e-5);
      if (!sameSpot && map.getZoom() < map.getMaxZoom() - 1) {
        map.fitBounds(b, { padding: [70, 70], maxZoom: map.getMaxZoom() });
        return;
      }
      // Too close to split by zooming: list them instead.
      const rows = g.pins.map(p => (p.r._nearbyElement
        ? `<div class="map-group-row"><span>${cuisineEmoji(p.r.cuisine)}</span><b>${escHtml(p.r.name)}</b></div>`
        : `<button type="button" class="map-group-row" onclick="window.__ftbOpenDetail('${escJsArg(p.r.id)}')"><span>${cuisineEmoji(p.r.cuisine)}</span><b>${escHtml(p.r.name)}</b><i>Details ›</i></button>`)).join('');
      m.bindPopup(`<div class="map-group-list">${rows}</div>`, { maxWidth: 260 }).openPopup();
    });
    state.mapMarkers.push(m);
  });
}

function buildMapMarker (r) {
  const emoji = cuisineEmoji(r.cuisine);
  const isVisited = !r._nearbyElement && r.status === 'visited';
  const bg  = isVisited ? 'rgba(46,204,113,.9)' : 'rgba(74,144,217,.9)';
  const bdr = isVisited ? '#2ECC71' : '#9B7BE0';
  const icon = L.divIcon({
    className: '',
    html: `<div style="width:38px;height:38px;background:${bg};border:3px solid ${bdr};border-radius:50%;display:flex;align-items:center;justify-content:center;font-size:1.1rem;box-shadow:0 3px 12px rgba(0,0,0,.6);cursor:pointer">${emoji}</div>`,
    iconSize: [38, 38],
    iconAnchor: [19, 19],
    popupAnchor: [0, -24],
  });
  const popup = `<div style="min-width:180px;font-family:system-ui,sans-serif">
    <div style="font-weight:700;font-size:.92rem;margin-bottom:3px">${escHtml(r.name)}</div>
    <div style="font-size:.77rem;color:#aaa;margin-bottom:6px">${r.cuisine ? escHtml(r.cuisine)+'&nbsp;&middot;&nbsp;' : ''}${priceDollars(r.priceRange)||''}${Number.isFinite(r._distMeters) ? `&nbsp;&middot;&nbsp;${fmtDist(r._distMeters)}` : ''}</div>
    ${r.googleRating ? `<div style="font-size:.8rem;margin-bottom:6px">⭐ ${r.googleRating}/5</div>` : ''}
    <div style="display:flex;gap:6px;margin-top:8px">
      ${r._nearbyElement
        ? `<button onclick="openAddModalPreFilled('${escJsArg(r.name || '')}','${escJsArg(r.cuisine || '')}',{name:'${escJsArg(r.name || '')}',address:'${escJsArg(r.address || '')}',website:'${escJsArg(r.website || '')}',lat:${Number.isFinite(r.lat) ? Number(r.lat) : 'null'},lon:${Number.isFinite(r.lng) ? Number(r.lng) : 'null'}})" style="flex:1;padding:5px 8px;background:#E8B15A;color:#fff;border:none;border-radius:8px;font-size:.75rem;font-weight:600;cursor:pointer">Save</button><button onclick="window.openPlacePreview({name:'${escJsArg(r.name || '')}',cuisine:'${escJsArg(r.cuisine || '')}',address:'${escJsArg(r.address || '')}',website:'${escJsArg(r.website || '')}',lat:${Number.isFinite(r.lat) ? Number(r.lat) : 'null'},lng:${Number.isFinite(r.lng) ? Number(r.lng) : 'null'},googleRating:${Number(r.googleRating) || 0},priceRange:${Number(r.priceRange) || 0}})" style="flex:1;padding:5px 8px;background:#9B7BE0;color:#fff;border:none;border-radius:8px;font-size:.75rem;font-weight:600;cursor:pointer">Details</button>`
        : `<button onclick="window.__ftbOpenDetail('${r.id}')" style="flex:1;padding:5px 8px;background:#E8B15A;color:#fff;border:none;border-radius:8px;font-size:.75rem;font-weight:600;cursor:pointer">Details</button>`}
      ${(r.address || (Number.isFinite(r.lat) && Number.isFinite(r.lng))) ? `<button onclick="window.__ftbDirections('${r.id}')" style="flex:1;padding:5px 8px;background:#9B7BE0;color:#fff;border:none;border-radius:8px;font-size:.75rem;font-weight:600;cursor:pointer">Directions</button>` : ''}
    </div>
  </div>`;
  return L.marker([r.lat, r.lng], { icon })
    .bindPopup(popup, { maxWidth: 250, closeButton: true });
}

function showMapView () {
  document.getElementById('map-container').classList.remove('hidden');
  document.getElementById('main-content').classList.add('hidden');
  document.getElementById('stats-view').classList.add('hidden');
  if (typeof window.L !== 'undefined') {
    initMap();
    renderMap();
    return;
  }
  ensureLeaflet().then(() => {
    if (state.currentView !== 'map') return;
    initMap();
    renderMap();
  }).catch(() => {
    if (typeof showToast === 'function') showToast('Map unavailable', 'Connect to the internet to load the map.', 'info');
  });
}

function hideMapView () {
  document.getElementById('map-container').classList.add('hidden');
  document.getElementById('main-content').classList.remove('hidden');
}
