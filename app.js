/* Greylock — personal Massachusetts hunting map (PWA)
   Data: MassGIS (parcels, imagery, LiDAR, basemap), EEA OpenSpace, MassWildlife WMZs,
   USGS National Map, Open-Meteo forecasts, SunCalc for sun and moon. */
(() => {
"use strict";

/* ================= helpers ================= */
const $ = (s, el = document) => el.querySelector(s);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const REGS = window.MA_REGS;
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const pad2 = (n) => String(n).padStart(2, "0");
const ymd = (d) => `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
const parseYmd = (s) => { const [y, m, d] = s.split("-").map(Number); return new Date(y, m - 1, d); };
const fmtTime = (d) => (d instanceof Date && !isNaN(d) ? d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" }) : "–");
const fmtDay = (d) => d.toLocaleDateString([], { weekday: "short", month: "short", day: "numeric" });
const fmtShort = (d) => d.toLocaleDateString([], { month: "short", day: "numeric" });
const money = (n) => (n || n === 0 ? "$" + Number(n).toLocaleString() : "–");
function fmtDur(ms) {
  const m = Math.max(0, Math.round(ms / 60000));
  if (m < 60) return `${m} min`;
  const h = Math.floor(m / 60);
  return m % 60 ? `${h} h ${m % 60} min` : `${h} h`;
}
function fmtClock(ms) {
  const s = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60);
  return h ? `${h}:${pad2(m)}:${pad2(s % 60)}` : `${m}:${pad2(s % 60)}`;
}
function fmtDist(m) {
  if (m == null || isNaN(m)) return "–";
  const mi = m / 1609.344;
  if (mi < 0.25) return `${Math.round(m * 1.09361)} yd`;
  return `${mi.toFixed(mi < 10 ? 2 : 1)} mi`;
}
const DIRS16 = ["N", "NNE", "NE", "ENE", "E", "ESE", "SE", "SSE", "S", "SSW", "SW", "WSW", "W", "WNW", "NW", "NNW"];
const DIRS8 = ["N", "NE", "E", "SE", "S", "SW", "W", "NW"];
const norm360 = (b) => ((b % 360) + 360) % 360;
const dir16 = (b) => DIRS16[Math.round(norm360(b) / 22.5) % 16];
const dir8 = (b) => DIRS8[Math.round(norm360(b) / 45) % 8];
const fmtCoord = (p) => `${p.lat.toFixed(5)}, ${p.lng.toFixed(5)}`;

// arrow pointing the way the wind blows when rotated by the "from" direction
const windArrow = (deg) => `<svg viewBox="0 0 24 24" style="transform:rotate(${Math.round(deg)}deg)" aria-hidden="true"><path d="M12 3v18M12 21l-5-5M12 21l5-5" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
const upArrow = (deg) => `<svg viewBox="0 0 24 24" style="transform:rotate(${Math.round(deg)}deg)" aria-hidden="true"><path d="M12 3l6 16-6-4-6 4z" fill="currentColor"/></svg>`;

let toastTimer;
function toast(msg, ms = 2600) {
  const t = $("#toast");
  t.textContent = msg;
  t.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove("show"), ms);
}

async function getJSON(url, ms = 15000) {
  const c = new AbortController();
  const timer = setTimeout(() => c.abort(), ms);
  try {
    const r = await fetch(url, { signal: c.signal });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    const j = await r.json();
    if (j && j.error) throw new Error(j.error.message || "Service error");
    return j;
  } finally {
    clearTimeout(timer);
  }
}

function throttle(fn, ms) {
  let last = 0, timer = null;
  return (...args) => {
    const now = Date.now();
    const wait = ms - (now - last);
    if (wait <= 0) { last = now; fn(...args); }
    else if (!timer) timer = setTimeout(() => { timer = null; last = Date.now(); fn(...args); }, wait);
  };
}

async function copyText(s) {
  try { await navigator.clipboard.writeText(s); toast("Copied"); }
  catch (e) { prompt("Copy this:", s); }
}

/* ================= geometry ================= */
const toR = Math.PI / 180;
const R_EARTH = 6371008.8;
function distM(a, b) {
  const dLat = (b.lat - a.lat) * toR, dLng = (b.lng - a.lng) * toR;
  const s = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * toR) * Math.cos(b.lat * toR) * Math.sin(dLng / 2) ** 2;
  return 2 * R_EARTH * Math.asin(Math.min(1, Math.sqrt(s)));
}
function bearingDeg(a, b) {
  const p1 = a.lat * toR, p2 = b.lat * toR, dl = (b.lng - a.lng) * toR;
  const y = Math.sin(dl) * Math.cos(p2);
  const x = Math.cos(p1) * Math.sin(p2) - Math.sin(p1) * Math.cos(p2) * Math.cos(dl);
  return norm360(Math.atan2(y, x) / toR);
}
function destPoint(p, brg, d) {
  const dr = d / R_EARTH, th = brg * toR, p1 = p.lat * toR, l1 = p.lng * toR;
  const p2 = Math.asin(Math.sin(p1) * Math.cos(dr) + Math.cos(p1) * Math.sin(dr) * Math.cos(th));
  const l2 = l1 + Math.atan2(Math.sin(th) * Math.sin(dr) * Math.cos(p1), Math.cos(dr) - Math.sin(p1) * Math.sin(p2));
  return { lat: p2 / toR, lng: l2 / toR };
}
function ringHit(ring, x, y) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const xi = ring[i][0], yi = ring[i][1], xj = ring[j][0], yj = ring[j][1];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}
const polysOf = (g) => (!g ? [] : g.type === "Polygon" ? [g.coordinates] : g.type === "MultiPolygon" ? g.coordinates : []);
// even-odd across rings handles holes and loosely grouped rings
const geomContains = (g, x, y) => polysOf(g).some((p) => p.reduce((acc, ring) => (ringHit(ring, x, y) ? !acc : acc), false));
function ringArea(ring) {
  if (!ring || ring.length < 3) return 0;
  const c = Math.cos(ring[0][1] * toR);
  let s = 0;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    s += ring[j][0] * c * ring[i][1] - ring[i][0] * c * ring[j][1];
  }
  return Math.abs(s / 2) * (toR * R_EARTH) ** 2;
}
const geomAcres = (g) => Math.abs(polysOf(g).reduce((t, p) => t + p.reduce((a, ring, i) => a + (i === 0 ? 1 : -1) * ringArea(ring), 0), 0)) / 4046.8564224;
const inBounds = (p, b) => p.lat >= b.s && p.lat <= b.n && p.lng >= b.w && p.lng <= b.e;
const MA_BOUNDS = { s: 41.18, w: -73.55, n: 42.9, e: -69.85 };

/* ================= storage ================= */
const PREF_KEY = "greylock.prefs";
const DEFAULT_OVERLAYS = { openspace: true, parcels: true, lidar: false, labels: true, wmz: false, areas: true, safety: true };
const prefs = Object.assign({ base: "aerial", theme: "auto", keepAwake: true, view: null, cone: false, seenInstall: false }, JSON.parse(localStorage.getItem(PREF_KEY) || "{}"));
prefs.overlays = Object.assign({}, DEFAULT_OVERLAYS, prefs.overlays || {});
const savePrefs = () => { try { localStorage.setItem(PREF_KEY, JSON.stringify(prefs)); } catch (e) { /* storage full */ } };

const DB = (() => {
  let opening;
  const open = () => opening || (opening = new Promise((res, rej) => {
    const r = indexedDB.open("greylock", 1);
    r.onupgradeneeded = () => {
      const d = r.result;
      for (const s of ["pins", "tracks", "areas"]) if (!d.objectStoreNames.contains(s)) d.createObjectStore(s, { keyPath: "id" });
      for (const s of ["photos", "kv"]) if (!d.objectStoreNames.contains(s)) d.createObjectStore(s);
    };
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  }));
  const run = async (store, mode, fn) => {
    const d = await open();
    return new Promise((res, rej) => {
      const t = d.transaction(store, mode);
      const req = fn(t.objectStore(store));
      let out;
      if (req) req.onsuccess = () => { out = req.result; };
      t.oncomplete = () => res(out);
      t.onerror = () => rej(t.error);
      t.onabort = () => rej(t.error);
    });
  };
  return {
    get: (s, k) => run(s, "readonly", (st) => st.get(k)),
    all: (s) => run(s, "readonly", (st) => st.getAll()),
    put: (s, v, k) => run(s, "readwrite", (st) => (k === undefined ? st.put(v) : st.put(v, k))),
    del: (s, k) => run(s, "readwrite", (st) => st.delete(k)),
  };
})();

/* ================= theme ================= */
const darkQuery = window.matchMedia("(prefers-color-scheme: dark)");
function applyTheme() {
  const t = prefs.theme === "auto" ? (darkQuery.matches ? "dark" : "light") : prefs.theme;
  document.documentElement.dataset.theme = t;
  document.querySelector('meta[name="theme-color"]').setAttribute("content", t === "night" ? "#160404" : "#1E2B24");
}
darkQuery.addEventListener?.("change", applyTheme);
applyTheme();

/* ================= data sources ================= */
const AGOL = "https://tiles.arcgis.com/tiles/hGdibHYSPO59RG1h/arcgis/rest/services";
const USGS = "https://basemap.nationalmap.gov/arcgis/rest/services";
const SRC = {
  parcels: "https://services1.arcgis.com/hGdibHYSPO59RG1h/arcgis/rest/services/Massachusetts_Property_Tax_Parcels/FeatureServer/0",
  openspaceFS: "https://gis.eea.mass.gov/server/rest/services/Protected_and_Recreational_OpenSpace_Polygons/FeatureServer/0",
  openspaceMS: "https://gis.eea.mass.gov/server/rest/services/Protected_and_Recreational_OpenSpace_Polygons/MapServer",
  wmz: "https://gis.eea.mass.gov/server/rest/services/DFG/MA_DFW_Wildlife_Management_Zones/MapServer/0",
  weather: "https://api.open-meteo.com/v1/forecast",
};
const PARCEL_FIELDS = "OWNER1,OWN_ADDR,OWN_CITY,OWN_STATE,OWN_ZIP,SITE_ADDR,CITY,LOT_SIZE,LOT_UNITS,USE_CODE,USE_DESC,TOTAL_VAL,FY,LS_DATE,LS_PRICE,MAP_PAR_ID,LOC_ID,POLY_TYPE";
const OS_FIELDS = "SITE_NAME,FEE_OWNER,OWNER_TYPE,MANAGER,MANAGR_ABRV,MANAGR_TYPE,PRIM_PURP,PUB_ACCESS,LEV_PROT,GIS_ACRES,FEESYM,OLI_1_ORG,OLI_1_INT";

const TILESETS = {
  aerial: { label: "Aerial 2025", url: `${AGOL}/Massachusetts_Aerial_Imagery_2025/MapServer/tile/{z}/{y}/{x}`, minZoom: 7, maxNative: 19, kb: 38, z: 1,
    swatch: "radial-gradient(circle at 30% 40%, #6d7a4a 0 18%, transparent 19%), linear-gradient(135deg,#3f4d33,#6f7350 50%,#34432f)" },
  aerialUnder: { url: `${USGS}/USGSImageryOnly/MapServer/tile/{z}/{y}/{x}`, maxNative: 16, kb: 30, z: 0 },
  topo: { label: "MassGIS topo", url: `${AGOL}/MassGISBasemap/MapServer/tile/{z}/{y}/{x}`, maxNative: 18, kb: 22, z: 1,
    swatch: "repeating-radial-gradient(circle at 60% 55%, #dfe6d3 0 5px, #b9c9a8 6px 7px), #dfe6d3" },
  usgs: { label: "USGS topo", url: `${USGS}/USGSTopo/MapServer/tile/{z}/{y}/{x}`, maxNative: 16, kb: 24, z: 1,
    swatch: "repeating-radial-gradient(circle at 35% 60%, #f3efe0 0 6px, #c9a77c 7px 8px), #f3efe0" },
  lidar: { label: "LiDAR hillshade", url: `${AGOL}/LiDAR_ShadedRelief/MapServer/tile/{z}/{y}/{x}`, maxNative: 18, minZoom: 10, opacity: 0.6, z: 2, kb: 16, className: "lyr-lidar" },
  openspace: { label: "Public and conservation land", exportBase: SRC.openspaceMS, maxNative: 18, minZoom: 8, opacity: 0.42, z: 3, kb: 7 },
  parcels: { label: "Property lines", url: `${AGOL}/MassGIS_Level3_Parcels/MapServer/tile/{z}/{y}/{x}`, maxNative: 18, minZoom: 15, z: 4, kb: 6 },
  labels: { label: "Roads and labels", url: `${AGOL}/MassGIS_Map_Features_for_Imagery/MapServer/tile/{z}/{y}/{x}`, maxNative: 18, z: 5, kb: 9 },
};
const BASES = ["aerial", "topo", "usgs"];
const TILE_OVERLAYS = ["openspace", "parcels", "lidar", "labels"];
const OFFLINE_TILES = "greylock-tiles-offline";

function exportUrl(base, z, x, y) {
  const S = 2 * Math.PI * 6378137, span = S / Math.pow(2, z);
  const minx = -S / 2 + x * span, maxx = minx + span, maxy = S / 2 - y * span, miny = maxy - span;
  return `${base}/export?bbox=${minx.toFixed(3)},${miny.toFixed(3)},${maxx.toFixed(3)},${maxy.toFixed(3)}` +
    "&bboxSR=3857&imageSR=3857&size=256,256&dpi=96&format=png32&transparent=true&layers=show:0&f=image";
}
function tileUrl(id, z, x, y) {
  const t = TILESETS[id];
  if (t.exportBase) return exportUrl(t.exportBase, z, x, y);
  return t.url.replace("{z}", z).replace("{y}", y).replace("{x}", x);
}

/* ================= map ================= */
const map = L.map("map", {
  zoomControl: false, maxZoom: 20, minZoom: 6, zoomSnap: 0.5, wheelPxPerZoomLevel: 90,
  maxBounds: [[40.4, -75.6], [44.2, -68.4]], maxBoundsViscosity: 0.8,
});
map.attributionControl.setPrefix(false);
map.attributionControl.addAttribution("MassGIS, MassWildlife, USGS");
if (prefs.view) map.setView([prefs.view.lat, prefs.view.lng], prefs.view.z);
else map.setView([42.637, -73.166], 12); // Mt Greylock until GPS arrives

const ExportLayer = L.TileLayer.extend({
  getTileUrl(c) { return tileUrl(this.options.tileset, c.z, c.x, c.y); },
});
function makeLayer(id) {
  const t = TILESETS[id];
  const o = { maxZoom: 20, maxNativeZoom: t.maxNative, minZoom: t.minZoom || 0, opacity: t.opacity ?? 1, zIndex: t.z ?? 1,
    className: t.className || "", tileset: id, keepBuffer: 1, updateWhenZooming: false, updateWhenIdle: true };
  const layer = t.exportBase ? new ExportLayer("", o) : L.tileLayer(t.url, o);
  // When a tile can't load (no signal, or zoomed past what was saved), stretch the
  // closest cached parent tile into its place instead of leaving a hole.
  layer.on("tileerror", async (ev) => {
    const tile = ev.tile, c = ev.coords;
    if (!tile || tile.dataset.fallback || mapZooming || fallbackBusy >= 4) return;
    tile.dataset.fallback = "1";
    fallbackBusy++;
    try {
      const src = await parentTileImage(id, c.z, c.x, c.y);
      if (src && tile.isConnected) tile.src = src;
    } finally { fallbackBusy--; }
  });
  return layer;
}
const OPAQUE_LAYERS = new Set(["aerial", "aerialUnder", "topo", "usgs"]);
let mapZooming = false, fallbackBusy = 0;
async function parentTileImage(id, z, x, y) {
  if (!window.caches || !window.createImageBitmap) return null;
  try {
    for (let dz = 1; dz <= 6 && z - dz >= 0; dz++) {
      const pz = z - dz, px = x >> dz, py = y >> dz;
      const res = await caches.match(tileUrl(id, pz, px, py));
      if (!res || res.type === "opaque" || !res.ok) continue;
      const bmp = await createImageBitmap(await res.blob());
      const n = 1 << dz, size = bmp.width / n;
      const sx = (x - (px << dz)) * size, sy = (y - (py << dz)) * size;
      const cv = document.createElement("canvas");
      cv.width = cv.height = 256;
      const ctx = cv.getContext("2d");
      ctx.imageSmoothingQuality = "high";
      ctx.drawImage(bmp, sx, sy, size, size, 0, 0, 256, 256);
      bmp.close && bmp.close();
      const url = OPAQUE_LAYERS.has(id) ? cv.toDataURL("image/jpeg", 0.86) : cv.toDataURL("image/png");
      cv.width = cv.height = 0; // Safari counts canvas memory until it's released
      return url;
    }
  } catch (e) { /* no usable parent */ }
  return null;
}
const layerCache = {};
const layerFor = (id) => layerCache[id] || (layerCache[id] = id === "aerial" ? L.layerGroup([makeLayer("aerialUnder"), makeLayer("aerial")]) : makeLayer(id));
let currentBase = null;
function setBase(id) {
  if (!BASES.includes(id)) id = "aerial";
  if (currentBase) map.removeLayer(layerFor(currentBase));
  layerFor(id).addTo(map);
  currentBase = id;
  prefs.base = id;
  savePrefs();
}
function setOverlay(id, on) {
  prefs.overlays[id] = on;
  savePrefs();
  if (TILE_OVERLAYS.includes(id)) {
    if (on) layerFor(id).addTo(map); else map.removeLayer(layerFor(id));
  } else if (id === "wmz") setWMZ(on);
  else if (id === "safety") refreshSafety();
  else if (id === "areas") drawAreaOutlines();
}
setBase(prefs.base);
TILE_OVERLAYS.forEach((id) => { if (prefs.overlays[id]) layerFor(id).addTo(map); });

map.on("moveend", throttle(() => {
  const c = map.getCenter();
  prefs.view = { lat: +c.lat.toFixed(5), lng: +c.lng.toFixed(5), z: map.getZoom() };
  savePrefs();
  if (!me) { updateZone(); updateStatus(); }
}, 1500));

/* ================= native Android shell ================= */
// Inside the Android app, Capacitor injects window.Capacitor. Its plugins give GPS with the
// screen off and native networking that Android doesn't throttle in the background.
const CAP = window.Capacitor && typeof window.Capacitor.isNativePlatform === "function" && window.Capacitor.isNativePlatform() ? window.Capacitor : null;
const NativeGeo = CAP ? CAP.registerPlugin("BackgroundGeolocation") : null;
const NativeHttp = CAP ? CAP.registerPlugin("CapacitorHttp") : null;
const NativeNotify = CAP ? CAP.registerPlugin("LocalNotifications") : null;
const ANDROID_APK = "https://github.com/Clayton-66261/greylock/releases/download/android/Greylock.apk";
const IS_ANDROID_APP = !!CAP && typeof CAP.getPlatform === "function" && CAP.getPlatform() === "android";

/* ================= location and compass ================= */
let me = null, follow = false, firstFix = true, heading = null;
let meMarker = null, meAcc = null;
const meIcon = L.divIcon({
  className: "",
  html: `<div class="me"><svg class="cone" viewBox="0 0 64 64" aria-hidden="true"><defs><radialGradient id="mecg" cx="50%" cy="100%" r="100%"><stop offset="0" stop-color="#FF6A13" stop-opacity=".6"/><stop offset="1" stop-color="#FF6A13" stop-opacity="0"/></radialGradient></defs><path d="M32 32 L17 3 A32 32 0 0 1 47 3 Z" fill="url(#mecg)"/></svg><div class="core"></div></div>`,
  iconSize: [22, 22], iconAnchor: [11, 11],
});
const here = () => (me ? { lat: me.lat, lng: me.lng, gps: true } : Object.assign(map.getCenter(), { gps: false }));

function drawMe() {
  if (!me) return;
  const ll = [me.lat, me.lng];
  if (!meMarker) {
    meAcc = L.circle(ll, { radius: me.acc, color: "#FF6A13", weight: 1, fillOpacity: 0.08, interactive: false }).addTo(map);
    meMarker = L.marker(ll, { icon: meIcon, interactive: false, zIndexOffset: 1000, keyboard: false }).addTo(map);
  } else {
    meMarker.setLatLng(ll);
    meAcc.setLatLng(ll).setRadius(me.acc);
  }
  drawHeading();
}
function drawHeading() {
  const el = meMarker && meMarker.getElement();
  if (!el) return;
  const box = el.querySelector(".me");
  let h = heading;
  if (h == null && me && me.speed > 0.7 && me.gpsHeading != null && !isNaN(me.gpsHeading)) h = me.gpsHeading;
  box.classList.toggle("has-heading", h != null);
  if (h != null) box.querySelector(".cone").style.transform = `rotate(${Math.round(h)}deg)`;
}
const slowUpdates = throttle(() => { updateZone(); updateStatus(); }, 10000);

function onPos(p) {
  const c = p.coords;
  me = { lat: c.latitude, lng: c.longitude, acc: c.accuracy, alt: c.altitude, gpsHeading: c.heading, speed: c.speed, t: p.timestamp };
  drawMe();
  if (firstFix) {
    firstFix = false;
    if (inBounds(me, MA_BOUNDS)) map.setView([me.lat, me.lng], Math.max(map.getZoom(), 15));
    updateZone(); updateStatus(); refreshWeather();
  }
  if (follow) map.panTo([me.lat, me.lng], { animate: true });
  onTrackPoint(me);
  maybeSendLive();
  if (document.visibilityState === "hidden") chatBackgroundCheck();
  updateGuide();
  if (coneOn) drawConeThrottled();
  slowUpdates();
}
function onPosErr(e) {
  if (e.code === 1) {
    $("#lightSub").textContent = "Location is off. Times use the map center.";
    toast("Location permission is off. Turn it on in Settings to see yourself on the map.", 4200);
  }
  updateStatus();
}
let gpsWatch = null;
function startGPS() {
  if (NativeGeo) { syncNativeGPS(); return; }
  if (!("geolocation" in navigator) || gpsWatch !== null) return;
  gpsWatch = navigator.geolocation.watchPosition(onPos, onPosErr, { enableHighAccuracy: true, maximumAge: 3000, timeout: 30000 });
}
// Android app: a plain watcher while you look at the map; a background watcher (with the
// required notification) while recording or sharing, so GPS keeps going with the screen off.
let nativeWatchId = null, nativeMode = null, nativeSyncing = false;
// "fg" for a plain watcher, otherwise the notification text the background watcher should show
function nativeWantedMode() {
  const sharing = share.on && share.groups.length;
  if (!rec && !sharing) return "fg";
  return rec && sharing ? "Recording your track and sharing your location" : rec ? "Recording your track" : "Sharing your location with your group";
}
function nativePos(loc, err) {
  if (err) {
    if (err.code === "NOT_AUTHORIZED") {
      onPosErr({ code: 1 });
      if (confirm("Greylock needs permission to use your location. Open settings?")) NativeGeo.openSettings();
    }
    return;
  }
  if (!loc) return;
  onPos({ coords: { latitude: loc.latitude, longitude: loc.longitude, accuracy: loc.accuracy, altitude: loc.altitude, heading: loc.bearing, speed: loc.speed }, timestamp: loc.time || Date.now() });
}
async function syncNativeGPS() {
  if (!NativeGeo || nativeSyncing) return;
  const mode = nativeWantedMode();
  if (nativeWatchId !== null && mode === nativeMode) return;
  nativeSyncing = true;
  try {
    const bg = mode !== "fg";
    if (bg && NativeNotify && IS_ANDROID_APP) { try { await NativeNotify.requestPermissions(); } catch (e) { /* notification stays hidden; GPS still runs */ } }
    const opts = { requestPermissions: true, stale: false, distanceFilter: bg ? 5 : 0 };
    if (bg) { opts.backgroundTitle = "Greylock"; opts.backgroundMessage = mode; }
    const old = nativeWatchId;
    nativeWatchId = await NativeGeo.addWatcher(opts, nativePos);
    nativeMode = mode;
    if (old !== null) NativeGeo.removeWatcher({ id: old }).catch(() => {});
  } catch (e) {
    toast("Couldn’t start GPS. Check location permission in your phone’s settings.", 4200);
  } finally {
    nativeSyncing = false;
  }
  // recording or sharing may have changed while the watcher was starting
  if (nativeWantedMode() !== nativeMode) syncNativeGPS();
}

map.on("dragstart", () => { if (follow) { follow = false; $("#btnLocate").classList.remove("follow"); } });
map.on("zoomstart", () => {
  mapZooming = true;
  const p = map.getPane("safe");
  if (p) p.style.visibility = "hidden";
});
map.on("zoomend", () => { mapZooming = false; updateSafeWeights(); refreshSafetySoon(); });
map.on("moveend", () => {
  refreshSafetySoon();
  const p = map.getPane("safe");
  if (p && p.style.visibility === "hidden" && !mapZooming) requestAnimationFrame(() => { if (!mapZooming) p.style.visibility = ""; });
});

let compassOn = false;
const drawHeadingThrottled = throttle(drawHeading, 120);
function onOrient(e) {
  let h = null;
  if (typeof e.webkitCompassHeading === "number") h = e.webkitCompassHeading;
  else if (e.absolute && e.alpha != null) h = 360 - e.alpha;
  if (h == null) return;
  heading = norm360(h + ((screen.orientation && screen.orientation.angle) || 0));
  drawHeadingThrottled();
  if (guide) renderChipsThrottled();
}
async function enableCompass() {
  try {
    if (typeof DeviceOrientationEvent !== "undefined" && typeof DeviceOrientationEvent.requestPermission === "function") {
      const r = await DeviceOrientationEvent.requestPermission();
      if (r !== "granted") { toast("Compass permission was declined"); return false; }
    }
    window.addEventListener("deviceorientationabsolute", onOrient, true);
    window.addEventListener("deviceorientation", onOrient, true);
    compassOn = true;
    toast("Compass on. Your heading shows on the location dot.");
    return true;
  } catch (e) {
    toast("This device doesn't offer a compass to the browser");
    return false;
  }
}
function disableCompass() {
  window.removeEventListener("deviceorientationabsolute", onOrient, true);
  window.removeEventListener("deviceorientation", onOrient, true);
  compassOn = false;
  heading = null;
  drawHeading();
}

/* ================= WMZ and status strip ================= */
let wmzData = null, wmzLayer = null;
const zoneName = (f) => {
  const p = f.properties || {};
  const v = p.DMZ ?? p.WMZ ?? p.ZONE ?? Object.values(p).find((x) => /^\s*(zone\s*)?\d{1,2}\s*[NS]?\s*$/i.test(String(x)));
  return String(v ?? "?").replace(/^\s*zone\s*/i, "").trim();
};
const zoneAt = (pt) => {
  if (!wmzData || !wmzData.fc) return null;
  const f = wmzData.fc.features.find((ft) => geomContains(ft.geometry, pt.lng, pt.lat));
  return f ? zoneName(f) : null;
};
async function loadWMZ() {
  try { wmzData = await DB.get("kv", "wmz"); } catch (e) { wmzData = null; }
  const stale = !wmzData || Date.now() - (wmzData.fetched || 0) > 120 * 864e5;
  if (stale && navigator.onLine !== false) {
    try {
      const q = new URLSearchParams({ where: "1=1", outFields: "*", returnGeometry: "true", outSR: "4326", maxAllowableOffset: "0.0003", geometryPrecision: "5", f: "geojson" });
      const fc = await getJSON(`${SRC.wmz}/query?${q}`, 30000);
      if (fc.features && fc.features.length) {
        wmzData = { fc, fetched: Date.now() };
        await DB.put("kv", wmzData, "wmz");
      }
    } catch (e) { /* keep whatever we had */ }
  }
  updateZone();
  if (prefs.overlays.wmz) setWMZ(true);
}
function setWMZ(on) {
  if (wmzLayer) { map.removeLayer(wmzLayer); wmzLayer = null; }
  if (!on) return;
  if (!wmzData) { toast("Zone boundaries haven't downloaded yet"); return; }
  wmzLayer = L.geoJSON(wmzData.fc, {
    interactive: false,
    style: { color: "#FFFFFF", weight: 2.5, dashArray: "8 6", fill: false, opacity: 0.9 },
    onEachFeature: (f, lyr) => lyr.bindTooltip(`WMZ ${esc(zoneName(f))}`, { permanent: true, direction: "center", className: "wmz-label" }),
  }).addTo(map);
}
let zoneNow = null;
function updateZone() {
  const loc = here();
  zoneNow = zoneAt(loc);
  $("#zoneNum").textContent = zoneNow || "–";
  $("#zoneChip small").textContent = loc.gps ? "WMZ" : "Map WMZ";
}

const noonOf = (d) => { const n = new Date(d); n.setHours(12, 0, 0, 0); return n; };
function legalTimes(date, loc) {
  const t = SunCalc.getTimes(noonOf(date), loc.lat, loc.lng);
  return { start: new Date(t.sunrise - 30 * 60000), end: new Date(t.sunset.getTime() + 30 * 60000), sunrise: t.sunrise, sunset: t.sunset, dawn: t.dawn, dusk: t.dusk };
}
function nextHuntDay(from) {
  const d = new Date(from);
  do { d.setDate(d.getDate() + 1); } while (d.getDay() === 0);
  return d;
}
function updateStatus() {
  const loc = here(), now = new Date();
  const main = $("#lightMain"), sub = $("#lightSub");
  const lt = legalTimes(now, loc);
  let m, s, hot = false;
  if (now.getDay() === 0) {
    const nd = nextHuntDay(now);
    m = "No hunting today";
    s = `Sunday. Legal light ${nd.toLocaleDateString([], { weekday: "long" })} ${fmtTime(legalTimes(nd, loc).start)}`;
  } else if (now < lt.start) {
    m = `Legal light ${fmtTime(lt.start)}`;
    s = `In ${fmtDur(lt.start - now)}. Sunrise ${fmtTime(lt.sunrise)}`;
    hot = lt.start - now < 30 * 60000;
  } else if (now <= lt.end) {
    m = `Legal until ${fmtTime(lt.end)}`;
    s = `${fmtDur(lt.end - now)} left. Sunset ${fmtTime(lt.sunset)}`;
    hot = lt.end - now < 30 * 60000;
  } else {
    const nd = nextHuntDay(now);
    m = "Legal light is over";
    s = `Next: ${nd.toLocaleDateString([], { weekday: "long" })} ${fmtTime(legalTimes(nd, loc).start)}`;
  }
  if (!loc.gps) s += " (map center)";
  main.textContent = m;
  main.classList.toggle("hot", hot);
  sub.textContent = s;
}

/* ================= sheets and tabs ================= */
const sheet = $("#sheet");
let sheetKind = null;
const TAB_KINDS = ["pins", "tracks", "weather", "regs"];
function setTab(kind) {
  document.querySelectorAll("#tabs button").forEach((b) => b.classList.toggle("on", b.dataset.tab === (TAB_KINDS.includes(kind) ? kind : "map")));
}
function openSheet(title, html, { kind = null, tall = false } = {}) {
  if (sheetKind && sheetKind !== kind) cleanupSheet(sheetKind, kind);
  const changed = sheetKind !== kind;
  sheetKind = kind;
  $("#sheetTitle").textContent = title;
  $("#sheetBody").innerHTML = html;
  if (changed) $("#sheetBody").scrollTop = 0;
  sheet.classList.toggle("tall", tall);
  sheet.classList.add("open");
  sheet.setAttribute("aria-hidden", "false");
  document.body.classList.add("sheet-open");
  setTab(kind);
}
function closeSheet() {
  if (sheetKind) cleanupSheet(sheetKind, null);
  sheetKind = null;
  sheet.classList.remove("open");
  sheet.setAttribute("aria-hidden", "true");
  sheet.style.transform = "";
  document.body.classList.remove("sheet-open");
  setTab("map");
}
function cleanupSheet(oldKind, newKind) {
  if (oldKind === "land" && newKind !== "land") clearLandMarks();
  if (oldKind === "edit-pin" && newKind !== "edit-pin") cancelEdit();
  if (oldKind === "pin" && newKind !== "pin") openPinId = null;
  if (oldKind === "download" && newKind !== "download") clearDownloadBox();
  if (oldKind === "mate" && newKind !== "mate") showMate.uid = null;
  if (oldKind === "chat" && newKind !== "chat") sheet.classList.remove("chat");
}
// drag the grip down to close
(() => {
  const grip = $("#sheetGrip"), head = sheet.querySelector(".sheet-head");
  let startY = null, dy = 0;
  const down = (e) => { startY = e.clientY; dy = 0; sheet.style.transition = "none"; };
  const move = (e) => { if (startY == null) return; dy = Math.max(0, e.clientY - startY); sheet.style.transform = `translateY(${dy}px)`; };
  const up = () => {
    if (startY == null) return;
    sheet.style.transition = "";
    startY = null;
    if (dy > 90) closeSheet(); else sheet.style.transform = "";
  };
  [grip, head].forEach((el) => el.addEventListener("pointerdown", (e) => { if (!e.target.closest("button")) { down(e); el.setPointerCapture(e.pointerId); } }));
  [grip, head].forEach((el) => { el.addEventListener("pointermove", move); el.addEventListener("pointerup", up); el.addEventListener("pointercancel", up); });
})();

function showTab(tab) {
  if (tab === "map") return closeSheet();
  if (tab === "pins") return renderPins(true);
  if (tab === "tracks") return renderTracks(true);
  if (tab === "weather") { renderWeather(true); refreshWeather(); return; }
  if (tab === "regs") return renderRegs(true);
  if (tab === "layers") return renderLayers(true);
  if (tab === "group") return renderGroup(true);
  if (tab === "search") return renderSearch(true);
  if (tab === "chat") return openChat();
}

/* ================= status chips ================= */
function renderChips() {
  if (NativeGeo) syncNativeGPS();
  const box = $("#chips");
  let html = "";
  if (navigator.onLine === false) {
    html += `<div class="chip offline" role="status"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M2 8.5a15 15 0 0 1 20 0M5 12a10 10 0 0 1 14 0M8.5 15.5a5 5 0 0 1 7 0M3 3l18 18"/></svg>Offline. Saved areas still work.</div>`;
  }
  if (share.on && share.groups.length) {
    const who = share.groups.length === 1 ? groupName(share.groups[0]) : `${share.groups.length} groups`;
    html += `<button class="chip" data-act="tab" data-tab="group"><span class="dot" style="background:var(--blaze)"></span>Sharing location with ${esc(who)}</button>`;
  }
  if (rec) {
    html += `<button class="chip" data-act="tab" data-tab="tracks"><span class="dot"></span>Recording ${fmtDist(rec.dist)}, ${fmtClock(Date.now() - rec.start)}</button>`;
  }
  if (!NativeGeo && (rec || (share.on && share.groups.length))) {
    html += `<button class="chip" data-act="pocket" aria-label="Pocket mode: black out the screen and keep GPS running"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" aria-hidden="true"><path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5z"/></svg>Pocket mode</button>`;
  }
  if (guide) {
    let txt = "Waiting for GPS", rot = 0;
    if (me) {
      const d = distM(me, guide), b = bearingDeg(me, guide);
      txt = `${fmtDist(d)} ${dir16(b)}`;
      rot = heading != null ? b - heading : b;
    }
    html += `<button class="chip" data-act="stop-guide" aria-label="Stop guiding to ${esc(guide.name)}">${upArrow(rot)}<span>${esc(guide.name)}: ${txt}</span></button>`;
  }
  if (prefs.pinGame && GAMES[prefs.pinGame]) {
    html += `<span class="chip chip-split"><button data-act="tab" data-tab="pins" aria-label="Pins: showing ${esc(GAMES[prefs.pinGame])} only">${PIN_SVG}<span>${esc(GAMES[prefs.pinGame])} pins only</span></button><button class="chip-x" data-act="pin-game-clear" aria-label="Show all pins"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" aria-hidden="true"><path d="M7 7l10 10M17 7L7 17"/></svg></button></span>`;
  }
  if (searchMark) {
    html += `<span class="chip chip-split"><button data-act="search-mark-go" aria-label="Show ${esc(searchMark.name)}">${PIN_SVG}<span>${esc(searchMark.name)}</span></button><button class="chip-x" data-act="search-mark-clear" aria-label="Remove this marker"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" aria-hidden="true"><path d="M7 7l10 10M17 7L7 17"/></svg></button></span>`;
  }
  box.innerHTML = html;
}
const renderChipsThrottled = throttle(renderChips, 300);
window.addEventListener("online", () => { renderChips(); refreshWeather(); });
window.addEventListener("offline", renderChips);

/* ================= land lookup ================= */
let landSeq = 0, landHighlight = null, tapMark = null;
let osDomains = JSON.parse(localStorage.getItem("greylock.osdomains") || "null");
const OS_FALLBACK = {
  PUB_ACCESS: { Y: "Full public access", N: "No public access", L: "Limited public access", X: "Unknown" },
  OWNER_TYPE: { F: "Federal", S: "State", C: "County", M: "Municipal", P: "Private", L: "Land trust", N: "Private nonprofit", B: "Public nonprofit", G: "Conservation organization", O: "Other", X: "Unknown" },
  LEV_PROT: { P: "In perpetuity", T: "Term limited", L: "Limited", N: "None", X: "Unknown" },
  PRIM_PURP: { A: "Agriculture", B: "Recreation and conservation", C: "Conservation", R: "Recreation" },
  OLI_1_INT: { CR: "Conservation restriction", APR: "Agricultural preservation restriction" },
};
async function loadOsDomains() {
  if (osDomains || navigator.onLine === false) return;
  try {
    const meta = await getJSON(`${SRC.openspaceFS}?f=json`, 20000);
    const out = {};
    for (const f of meta.fields || []) {
      if (f.domain && f.domain.codedValues) out[f.name] = Object.fromEntries(f.domain.codedValues.map((c) => [c.code, c.name]));
    }
    osDomains = out;
    localStorage.setItem("greylock.osdomains", JSON.stringify(out));
  } catch (e) { /* fall back to the built-in labels */ }
}
const decode = (field, code) => (code == null || code === "" ? "" : (osDomains && osDomains[field] && osDomains[field][code]) || (OS_FALLBACK[field] && OS_FALLBACK[field][code]) || String(code));

function pointQuery(base, pt, fields) {
  const q = new URLSearchParams({ geometry: `${pt.lng},${pt.lat}`, geometryType: "esriGeometryPoint", inSR: "4326", spatialRel: "esriSpatialRelIntersects",
    outFields: fields, returnGeometry: "true", outSR: "4326", geometryPrecision: "6", f: "geojson" });
  return `${base}/query?${q}`;
}
function bboxQuery(base, b, fields, offset, count, simplify) {
  const q = new URLSearchParams({ geometry: `${b.w},${b.s},${b.e},${b.n}`, geometryType: "esriGeometryEnvelope", inSR: "4326", spatialRel: "esriSpatialRelIntersects",
    outFields: fields, returnGeometry: "true", outSR: "4326", geometryPrecision: "6", resultOffset: String(offset), resultRecordCount: String(count), orderByFields: "OBJECTID", f: "geojson" });
  if (simplify) q.set("maxAllowableOffset", String(simplify));
  return `${base}/query?${q}`;
}

const areaFeatCache = new Map();
async function offlineLookup(pt) {
  const res = { parcel: null, os: null };
  for (const a of await getAreas()) {
    if (!inBounds(pt, a.bounds)) continue;
    let f = areaFeatCache.get(a.id);
    if (!f) {
      f = (await DB.get("kv", "feat:" + a.id)) || { parcels: [], openspace: [] };
      areaFeatCache.set(a.id, f);
    }
    if (!res.parcel) res.parcel = f.parcels.find((x) => geomContains(x.geometry, pt.lng, pt.lat)) || null;
    if (!res.os) res.os = f.openspace.find((x) => geomContains(x.geometry, pt.lng, pt.lat)) || null;
    if (res.parcel && res.os) break;
  }
  return res;
}

function clearLandMarks() {
  if (landHighlight) { map.removeLayer(landHighlight); landHighlight = null; }
  if (tapMark) { map.removeLayer(tapMark); tapMark = null; }
}
async function showLandInfo(latlng, opts = {}) {
  const seq = ++landSeq;
  const pt = { lat: latlng.lat, lng: latlng.lng };
  showLandInfo.title = opts.title || "";
  clearLandMarks();
  tapMark = L.circleMarker([pt.lat, pt.lng], { radius: 9, color: "#FF6A13", weight: 3, fill: false, interactive: false }).addTo(map);
  openSheet(opts.title || "This spot", `<div class="sec"><p class="muted">Looking up owner and land status…</p></div>`, { kind: "land" });

  let parcel = null, os = null, source = "live", failed = false, parcelCount = 0;
  if (navigator.onLine !== false) {
    const [pr, orr] = await Promise.allSettled([getJSON(pointQuery(SRC.parcels, pt, PARCEL_FIELDS), 12000), getJSON(pointQuery(SRC.openspaceFS, pt, OS_FIELDS), 12000)]);
    if (pr.status === "fulfilled") { const fs = pr.value.features || []; parcelCount = fs.length; parcel = fs.find((f) => ["FEE", "TAX"].includes(f.properties.POLY_TYPE)) || fs[0] || null; } else failed = true;
    if (orr.status === "fulfilled") os = (orr.value.features || [])[0] || null; else failed = true;
  } else failed = true;
  if (failed && !parcel && !os) {
    const off = await offlineLookup(pt);
    if (off.parcel || off.os) { parcel = off.parcel; os = off.os; source = "saved"; failed = false; }
  }
  if (seq !== landSeq || sheetKind !== "land") return;
  if (parcel && parcel.geometry) {
    landHighlight = L.geoJSON(parcel, { interactive: false, style: { color: "#FF6A13", weight: 3, fillColor: "#FF6A13", fillOpacity: 0.07 } }).addTo(map);
  } else if (os && os.geometry) {
    landHighlight = L.geoJSON(os, { interactive: false, style: { color: "#2F7D45", weight: 3, dashArray: "6 5", fillOpacity: 0.06 } }).addTo(map);
  }
  renderLand(pt, parcel, os, source, failed, parcelCount);
}

const PUBLIC_OWNER = /\b(COMMONWEALTH|COMM OF MASS|TOWN OF|CITY OF|UNITED STATES|USA|U S A|DEPT OF|DEPARTMENT OF|MASS(ACHUSETTS)? DIV|INHABITANTS OF|COUNTY OF)\b/i;
function publicNote(o) {
  const sym = String(o.FEESYM || "").toUpperCase(), mgr = String(o.MANAGR_ABRV || "").toUpperCase(), name = String(o.SITE_NAME || "");
  if (sym === "DFG" || mgr.includes("DFG") || mgr.includes("DFW") || /\bWMA\b|wildlife management/i.test(name))
    return "MassWildlife lands are generally open to hunting, fishing and trapping. Check posted rules and any WMA-specific regulations.";
  if (sym.startsWith("DCRW")) return "DCR water supply land. Hunting is allowed only in designated areas, some by permit. Check DCR rules for this watershed.";
  if (sym.startsWith("DCR")) return "DCR state park or forest. Hunting is allowed in many of these but not all, and some areas are closed. Check DCR’s list for this property.";
  if (o.OWNER_TYPE === "M") return "Town or city land. Rules vary by town; many conservation areas allow hunting, some don’t. Check before you go.";
  if (o.OWNER_TYPE === "F") return "Federal land. Rules depend on the managing agency.";
  return "Confirm hunting is allowed here before you go.";
}
function renderLand(pt, parcel, os, source, failed, parcelCount) {
  const p = parcel ? parcel.properties : null;
  const o = os ? os.properties : null;
  const zone = zoneAt(pt);
  const isPublic = o && ["F", "S", "C", "M"].includes(o.OWNER_TYPE);
  const isGroup = o && ["L", "G", "N", "B"].includes(o.OWNER_TYPE);
  const hasCR = o && !isPublic && (o.OLI_1_INT || isGroup || o.OWNER_TYPE === "P");
  let badge;
  if (isPublic) badge = `<span class="badge public">${esc(decode("OWNER_TYPE", o.OWNER_TYPE))} land</span>`;
  else if (hasCR) badge = `<span class="badge restricted">${esc(isGroup ? decode("OWNER_TYPE", o.OWNER_TYPE) : o.OLI_1_INT ? decode("OLI_1_INT", o.OLI_1_INT) : "Private conservation land")}</span>`;
  else if (p && PUBLIC_OWNER.test(p.OWNER1 || "")) badge = `<span class="badge neutral">Public owner</span>`;
  else if (p) badge = `<span class="badge private">Private parcel</span>`;
  else badge = `<span class="badge neutral">No parcel found</span>`;

  let html = "";
  if (failed && !p && !o) {
    html += `<div class="sec"><div class="warn">Couldn’t reach the MassGIS servers and this spot isn’t in a saved area. Save areas from the layers button before you lose signal.</div></div>`;
  } else {
    html += `<div class="sec">${badge}`;
    if (o && (isPublic || hasCR)) html += `<div class="owner">${esc(o.SITE_NAME ? nice(o.SITE_NAME) : nice(o.FEE_OWNER) || "Conservation land")}</div>`;
    else if (p) html += `<div class="owner">${esc(nice(p.OWNER1) || "Owner not listed")}</div>`;
    if (o && isPublic) html += `<p class="note">${esc(publicNote(o))}</p>`;
    if (o && hasCR) {
      html += o.PUB_ACCESS === "Y"
        ? `<p class="note">Open to the public, but many conservation groups don’t allow hunting. Check the owner’s rules for this property.</p>`
        : `<p class="note">Protected land, but not public. Get the owner’s permission to hunt.</p>`;
    }
    html += `</div>`;

    if (p) {
      const mailing = [p.OWN_ADDR, [p.OWN_CITY, p.OWN_STATE].filter(Boolean).join(", "), p.OWN_ZIP].filter(Boolean).join(" ");
      const mapped = parcel.geometry ? geomAcres(parcel.geometry) : null;
      let assessor = "";
      if (p.LOT_SIZE) assessor = String(p.LOT_UNITS || "").toUpperCase().startsWith("S") ? `${(p.LOT_SIZE / 43560).toFixed(2)} ac` : `${(+p.LOT_SIZE).toFixed(2)} ac`;
      const sale = p.LS_DATE && String(p.LS_DATE).length === 8 ? `${p.LS_DATE.slice(4, 6)}/${p.LS_DATE.slice(6, 8)}/${p.LS_DATE.slice(0, 4)}` : "";
      html += `<div class="sec"><h3>Parcel</h3><dl class="kv">
        <dt>Owner</dt><dd>${esc(nice(p.OWNER1) || "–")}</dd>
        ${mailing ? `<dt>Mailing</dt><dd>${esc(nice(mailing))}</dd>` : ""}
        ${p.SITE_ADDR ? `<dt>Address</dt><dd>${esc(nice(p.SITE_ADDR))}${p.CITY ? ", " + esc(nice(p.CITY)) : ""}</dd>` : ""}
        <dt>Size</dt><dd>${mapped ? `${mapped.toFixed(1)} ac mapped` : "–"}${assessor ? ` (assessor ${assessor})` : ""}</dd>
        ${p.USE_DESC || p.USE_CODE ? `<dt>Use</dt><dd>${esc(nice(p.USE_DESC) || "")}${p.USE_CODE ? ` <span class="muted">${esc(p.USE_CODE)}</span>` : ""}</dd>` : ""}
        ${p.TOTAL_VAL ? `<dt>Assessed</dt><dd>${money(p.TOTAL_VAL)}${p.FY ? ` <span class="muted">FY${esc(p.FY)}</span>` : ""}</dd>` : ""}
        ${sale ? `<dt>Last sale</dt><dd>${esc(sale)}${p.LS_PRICE ? `, ${money(p.LS_PRICE)}` : ""}</dd>` : ""}
        ${p.MAP_PAR_ID ? `<dt>Map/lot</dt><dd>${esc(p.MAP_PAR_ID)}</dd>` : ""}
      </dl>${parcelCount > 1 ? `<p class="note">${parcelCount} assessor records share this spot. Showing the first.</p>` : ""}</div>`;
    }
    if (o) {
      html += `<div class="sec"><h3>Open space record</h3><dl class="kv">
        ${o.SITE_NAME ? `<dt>Site</dt><dd>${esc(nice(o.SITE_NAME))}</dd>` : ""}
        ${o.FEE_OWNER ? `<dt>Owner</dt><dd>${esc(nice(o.FEE_OWNER))}</dd>` : ""}
        ${o.MANAGER && o.MANAGER !== o.FEE_OWNER ? `<dt>Manager</dt><dd>${esc(nice(o.MANAGER))}</dd>` : ""}
        <dt>Access</dt><dd>${esc(decode("PUB_ACCESS", o.PUB_ACCESS) || "Unknown")}</dd>
        ${o.PRIM_PURP ? `<dt>Purpose</dt><dd>${esc(decode("PRIM_PURP", o.PRIM_PURP))}</dd>` : ""}
        ${o.LEV_PROT ? `<dt>Protection</dt><dd>${esc(decode("LEV_PROT", o.LEV_PROT))}</dd>` : ""}
        ${o.OLI_1_ORG ? `<dt>Interest</dt><dd>${esc(nice(o.OLI_1_ORG))}${o.OLI_1_INT ? ` (${esc(decode("OLI_1_INT", o.OLI_1_INT))})` : ""}</dd>` : ""}
        ${o.GIS_ACRES ? `<dt>Acres</dt><dd>${(+o.GIS_ACRES).toFixed(1)}</dd>` : ""}
      </dl></div>`;
    }
  }
  const sz = prefs.overlays.safety ? safetyAt(pt) : null;
  if (prefs.overlays.safety) {
    // the loaded data is complete out to about 525 ft, so only distances within 500 ft are exact
    const ft = (m) => (m === Infinity || m > 500 * FT_M ? null : Math.round(m / FT_M));
    if (!sz) html += `<div class="sec"><h3>Safety zones</h3><p class="note" style="margin-top:0">Not loaded for this spot yet. Zoom in here with signal, or save the area for offline.</p></div>`;
    else {
      const home = ft(sz.home), paved = ft(sz.paved), dirt = ft(sz.dirt);
      const inHome = home !== null && home <= SAFE.homeFt, inPaved = paved !== null && paved <= SAFE.roadFt, inDirt = dirt !== null && dirt <= SAFE.roadFt;
      const row = (label, v, limit, inside) => `<dt>${label}</dt><dd>${v === null ? "More than 500 ft" : v === 0 ? "You’re on it" : `${v.toLocaleString()} ft`}${inside ? ` <b style="color:var(--private)">inside ${limit} ft</b>` : ""}</dd>`;
      html += `<div class="sec"><h3>Safety zones</h3>
        ${inHome || inPaved ? `<div class="warn" style="margin:0 0 8px">${inHome ? "Within 500 ft of a home: you need the owner’s or occupant’s permission to hunt here." : ""}${inHome && inPaved ? " " : ""}${inPaved ? "Within 150 ft of a paved road: no shooting here." : ""}</div>` : ""}
        <dl class="kv">${row("Nearest home", home, 500, inHome)}${row("Paved road", paved, 150, inPaved)}${row("Dirt road", dirt, 150, inDirt)}</dl>
        <p class="note">Homes are buildings on parcels assessed as residential. Driveways, logging roads and homes across the state line aren’t included, so look around you.</p></div>`;
    }
  }
  const from = me ? `${fmtDist(distM(me, pt))} ${dir16(bearingDeg(me, pt))} of you` : "";
  html += `<div class="sec"><dl class="kv">
      <dt>Zone</dt><dd>${zone ? `WMZ ${esc(zone)}` : "Outside Massachusetts zones"}</dd>
      ${from ? `<dt>Distance</dt><dd>${from}</dd>` : ""}
      <dt>Coordinates</dt><dd><button class="btn" style="min-height:36px;padding:0 10px" data-act="copy" data-text="${fmtCoord(pt)}">${fmtCoord(pt)}</button></dd>
    </dl>
    <div class="actions">
      <button class="btn primary" data-act="pin-here" data-lat="${pt.lat}" data-lng="${pt.lng}">${ICON.plus} Pin this spot</button>
      <button class="btn" data-act="guide-here" data-lat="${pt.lat}" data-lng="${pt.lng}">Guide me here</button>
      <a class="btn" href="https://www.google.com/maps/dir/?api=1&destination=${pt.lat},${pt.lng}" target="_blank" rel="noopener">Driving directions</a>
      ${Cloud.state.group ? `<button class="btn" data-act="land-to-chat" data-lat="${pt.lat}" data-lng="${pt.lng}" data-label="${esc(showLandInfo.title)}">${PIN_SVG} Send to ${esc(Cloud.state.group.name)}</button>` : ""}
    </div>
    <p class="note">${source === "saved" ? "From your saved offline data. " : ""}Assessor lines are approximate and can be off by tens of feet. Confirm boundaries and posting on the ground.</p>
  </div>`;
  $("#sheetBody").innerHTML = html;
}
const KEEP_UP = new Set(["LLC", "LLP", "LP", "INC", "II", "III", "IV", "TR", "TRS", "USA", "US", "MA", "DCR", "DFW", "DFG", "WMA", "NA", "PC", "CO", "PO", "RR", "NY", "VT", "CT", "NH", "RI"]);
function nice(s) {
  if (!s) return "";
  return String(s).toLowerCase()
    .replace(/\b([a-z])([a-z']*)/g, (m, a, b) => (KEEP_UP.has((a + b).toUpperCase()) ? (a + b).toUpperCase() : a.toUpperCase() + b))
    .replace(/\bMc([a-z])/g, (m, c) => "Mc" + c.toUpperCase())
    .replace(/\b([OD])'([a-z])/g, (m, a, c) => `${a}'${c.toUpperCase()}`);
}

/* ================= search: coordinates, addresses, places ================= */
// Coordinates and towns are worked out on the phone, so they work with no signal.
// Addresses come from MassGIS's statewide 911 address points, places from USGS place
// names (summits, ponds, streams, villages) and the state's open space list.
const ADDR_URL = "https://services1.arcgis.com/hGdibHYSPO59RG1h/arcgis/rest/services/MAD_Address_Pts_for_NG911_Address_Finder_Hosted/FeatureServer/1";
const GNIS_URL = "https://carto.nationalmap.gov/arcgis/rest/services/geonames/MapServer";
const GNIS_LAYERS = [[5, "landform"], [7, "water"], [6, "stream"], [3, "village"]];
const WATER_URL = "https://services1.arcgis.com/hGdibHYSPO59RG1h/arcgis/rest/services/1_25_000_USGS_MassDEP_Hydrography/FeatureServer/1";
const TOWNS = (window.MA_TOWNS || []).map(([name, id, lng, lat, w, s, e, n]) => ({ name, id, up: name.toUpperCase(), lat, lng, b: { w, s, e, n } }));
const TOWN_BY_ID = new Map(TOWNS.map((t) => [t.id, t]));
const TOWNS_LONGEST = [...TOWNS].sort((a, b) => b.up.length - a.up.length);

/* coordinates */
// UTM (WGS84) to latitude/longitude; Massachusetts is in zones 18 and 19
function utmToLatLng(zone, easting, northing, south) {
  const a = 6378137, f = 1 / 298.257223563, k0 = 0.9996;
  const e2 = f * (2 - f), ep2 = e2 / (1 - e2);
  const x = easting - 500000, y = south ? northing - 10000000 : northing;
  const mu = y / k0 / (a * (1 - e2 / 4 - (3 * e2 * e2) / 64 - (5 * e2 ** 3) / 256));
  const e1 = (1 - Math.sqrt(1 - e2)) / (1 + Math.sqrt(1 - e2));
  const p1 = mu + ((3 * e1) / 2 - (27 * e1 ** 3) / 32) * Math.sin(2 * mu) + ((21 * e1 ** 2) / 16 - (55 * e1 ** 4) / 32) * Math.sin(4 * mu)
    + ((151 * e1 ** 3) / 96) * Math.sin(6 * mu) + ((1097 * e1 ** 4) / 512) * Math.sin(8 * mu);
  const sin = Math.sin(p1), cos = Math.cos(p1), tan = Math.tan(p1);
  const N1 = a / Math.sqrt(1 - e2 * sin * sin), T1 = tan * tan, C1 = ep2 * cos * cos;
  const R1 = (a * (1 - e2)) / (1 - e2 * sin * sin) ** 1.5, D = x / (N1 * k0);
  const lat = p1 - ((N1 * tan) / R1) * ((D * D) / 2 - ((5 + 3 * T1 + 10 * C1 - 4 * C1 * C1 - 9 * ep2) * D ** 4) / 24
    + ((61 + 90 * T1 + 298 * C1 + 45 * T1 * T1 - 252 * ep2 - 3 * C1 * C1) * D ** 6) / 720);
  const lng = (zone * 6 - 183) * toR + (D - ((1 + 2 * T1 + C1) * D ** 3) / 6 + ((5 - 2 * C1 + 28 * T1 - 3 * C1 * C1 + 8 * ep2 + 24 * T1 * T1) * D ** 5) / 120) / cos;
  return { lat: lat / toR, lng: lng / toR };
}
// one half of a coordinate pair: [degrees, minutes?, seconds?] and an optional N/S/E/W
function dmsValue(nums, hemi) {
  if (!nums.length || nums.length > 3) return null;
  const [d, m = 0, s = 0] = nums.map(Number);
  if (nums.length > 1 && (m >= 60 || m < 0 || s >= 60 || s < 0 || !Number.isInteger(Math.abs(d)) || (nums.length > 2 && !Number.isInteger(m)))) return null;
  const neg = /^-/.test(nums[0]) || hemi === "S" || hemi === "W";
  return { v: (neg ? -1 : 1) * (Math.abs(d) + m / 60 + s / 3600), hemi: hemi || "" };
}
// Reads decimal degrees, degrees-minutes, degrees-minutes-seconds, UTM and map links.
// Returns { lat, lng, note } or null.
function parseCoords(raw) {
  let s = String(raw || "").trim();
  if (!s) return null;
  const link = s.match(/@(-?\d{1,2}\.\d+),\s*(-?\d{1,3}\.\d+)/) || s.match(/[?&](?:q|query|ll|destination)=(-?\d{1,2}\.\d+)(?:,|%2C)\s*(-?\d{1,3}\.\d+)/i);
  if (link) s = `${link[1]}, ${link[2]}`;
  const utm = s.toUpperCase().replace(/,/g, " ").match(/^(?:UTM\s*)?(1[89])\s*([C-HJ-NP-X])?\s+(\d{6}(?:\.\d+)?)\s*(?:M\s*)?E?\s+(\d{7}(?:\.\d+)?)\s*(?:M\s*)?N?$/);
  if (utm) {
    const p = utmToLatLng(+utm[1], +utm[3], +utm[4], utm[2] ? utm[2] < "N" : false);
    return { lat: p.lat, lng: p.lng, note: `UTM zone ${utm[1]}` };
  }
  const marked = /[°º˚′'’‘″"”“]|\d\s*(?:deg|d|m)\b/i.test(s);
  // unit marks become spaces; hemisphere letters stay
  s = s.replace(/(\d)\s*(?:deg|d)\b/gi, "$1 ").replace(/(\d)\s*m(?![a-z])/g, "$1 ").replace(/[°º˚′'’‘″"”“]/g, " ").toUpperCase();
  if (/[^0-9NSEW.,;+\-\s]/.test(s)) return null;
  const toks = s.match(/[NSEW]|[-+]?\d+(?:\.\d+)?|[,;]/g) || [];
  const nums = toks.filter((t) => /\d/.test(t));
  if (nums.length < 2 || nums.length > 6) return null;
  const letters = toks.filter((t) => /^[NSEW]$/.test(t));
  // two bare whole numbers are more likely part of an address than a position
  if (!letters.length && !marked && !nums.some((n) => n.includes("."))) return null;
  let groups = null;
  const sep = toks.findIndex((t) => t === "," || t === ";");
  if (letters.length === 2) {
    const i1 = toks.indexOf(letters[0]), i2 = toks.lastIndexOf(letters[1]);
    const prefix = /^[NSEW]$/.test(toks[0]);
    const a = prefix ? toks.slice(0, i2) : toks.slice(0, i1 + 1), b = prefix ? toks.slice(i2) : toks.slice(i1 + 1);
    groups = [a, b];
  } else if (letters.length === 0 && sep > 0 && toks.filter((t) => t === "," || t === ";").length === 1) {
    groups = [toks.slice(0, sep), toks.slice(sep + 1)];
  } else if (letters.length === 0 && nums.length % 2 === 0) {
    groups = [nums.slice(0, nums.length / 2), nums.slice(nums.length / 2)];
  } else return null;
  const halves = groups.map((g) => dmsValue(g.filter((t) => /\d/.test(t)), (g.find((t) => /^[NSEW]$/.test(t)) || "")));
  if (halves.some((h) => !h)) return null;
  let [A, B] = halves, note = "";
  if (/[EW]/.test(A.hemi) || /[NS]/.test(B.hemi)) [A, B] = [B, A];
  if (/[EW]/.test(A.hemi) || /[NS]/.test(B.hemi)) return null;
  let lat = A.v, lng = B.v;
  // written longitude first, the way some GIS tools do it
  if (!A.hemi && !B.hemi && Math.abs(lat) > 60 && Math.abs(lat) <= 75 && Math.abs(lng) >= 40 && Math.abs(lng) <= 44) [lat, lng] = [lng, lat];
  // Massachusetts is west of Greenwich, so a missing minus sign or W is assumed
  if (!B.hemi && lng > 66 && lng < 75 && lat > 40 && lat < 44) { lng = -lng; note = "West longitude assumed"; }
  if (Math.abs(lat) > 90 || Math.abs(lng) > 180) return null;
  return { lat, lng, note };
}
function fmtDMS(p) {
  const one = (v, pos, neg) => {
    const a = Math.abs(v), d = Math.floor(a), mf = (a - d) * 60, m = Math.floor(mf), sec = (mf - m) * 60;
    return `${d}°${pad2(m)}′${sec.toFixed(1).padStart(4, "0")}″${v < 0 ? neg : pos}`;
  };
  return `${one(p.lat, "N", "S")} ${one(p.lng, "E", "W")}`;
}

/* addresses */
const DIR_WORDS = { N: "NORTH", S: "SOUTH", E: "EAST", W: "WEST", NE: "NORTHEAST", NW: "NORTHWEST", SE: "SOUTHEAST", SW: "SOUTHWEST" };
const ST_ABBR = { ST: "STREET", STR: "STREET", RD: "ROAD", AVE: "AVENUE", AV: "AVENUE", DR: "DRIVE", LN: "LANE", CT: "COURT", CIR: "CIRCLE",
  PL: "PLACE", TER: "TERRACE", TERR: "TERRACE", HWY: "HIGHWAY", PKWY: "PARKWAY", BLVD: "BOULEVARD", TPKE: "TURNPIKE", TPK: "TURNPIKE",
  SQ: "SQUARE", EXT: "EXTENSION", XING: "CROSSING", RTE: "ROUTE", RT: "ROUTE", TRL: "TRAIL", HTS: "HEIGHTS", MTN: "MOUNTAIN", MT: "MOUNT",
  PT: "POINT", RDG: "RIDGE", LNDG: "LANDING", GRN: "GREEN", BRK: "BROOK", HL: "HILL", ALY: "ALLEY", HOLW: "HOLLOW", VLY: "VALLEY" };
const STREET_WORDS = new Set(["STREET", "ROAD", "AVENUE", "DRIVE", "LANE", "COURT", "CIRCLE", "PLACE", "TERRACE", "HIGHWAY", "PARKWAY",
  "BOULEVARD", "TURNPIKE", "SQUARE", "EXTENSION", "CROSSING", "ROUTE", "WAY", "ALLEY", "ROW", "PIKE"]);
const WEAK_WORDS = new Set([...Object.values(DIR_WORDS), ...STREET_WORDS, "OLD", "NEW", "UPPER", "LOWER", "TRAIL", "HILL", "MOUNTAIN", "BROOK", "POND"]);
const sqlWord = (w) => w.replace(/[^A-Z0-9'\-]/g, ""); // quotes are doubled once, in sqlIn
const cleanQuery = (q) => String(q || "").toUpperCase().replace(/[.#()]/g, " ").replace(/&/g, " AND ").replace(/[^A-Z0-9,'\-\s]/g, " ").replace(/\s+/g, " ").trim();
function findTownSuffix(s) {
  for (const t of TOWNS_LONGEST) {
    if (s === t.up) return { town: t, rest: "" };
    if (s.endsWith(" " + t.up)) return { town: t, rest: s.slice(0, -t.up.length - 1).trim() };
  }
  return null;
}
function expandStreet(tokens) {
  return tokens.map((t, i) => {
    const last = i === tokens.length - 1;
    if (DIR_WORDS[t] && (i === 0 || last) && tokens.length > 1) return DIR_WORDS[t];
    if (t === "ST" && i === 0 && tokens.length > 1) return "SAINT";
    if (t === "MT" && !last) return "MOUNT";
    if (ST_ABBR[t] && (last || (i === tokens.length - 2 && DIR_WORDS[tokens[i + 1]]))) return ST_ABBR[t];
    return t;
  });
}
// "464 N Houghton St, Clarksburg, MA 01247" → { num: "464", street: [...], town, core: ["HOUGHTON"] }
function parseAddress(raw) {
  let s = cleanQuery(raw);
  s = s.replace(/\s*,?\s*\b\d{5}(?:-\d{4})?$/, "").replace(/\s*,?\s*\b(?:MA|MASS|MASSACHUSETTS)$/, "").replace(/\s*,?\s*\b(?:USA|US)$/, "");
  s = s.replace(/\s*,?\s*\b\d{5}(?:-\d{4})?$/, "").replace(/,\s*$/, "").trim();
  let town = null, street = s;
  const parts = s.split(",").map((x) => x.trim()).filter(Boolean);
  if (parts.length > 1) {
    street = parts[0];
    const hit = findTownSuffix(parts[parts.length - 1]);
    if (hit && !hit.rest) town = hit.town;
    else if (hit && parts.length === 2) town = hit.town; // "Main St, North Adams Center" → North Adams
  } else {
    const hit = findTownSuffix(s);
    if (hit && /[A-Z]/.test(hit.rest.replace(/^\d+[A-Z]?\s*/, ""))) { town = hit.town; street = hit.rest; }
  }
  let toks = street.split(/\s+/).filter(Boolean);
  let num = null;
  const m = toks.length > 1 && toks[0].match(/^(\d+)(?:-\d+)?[A-Z]?$/);
  if (m) { num = m[1]; toks = toks.slice(1); }
  const unit = toks.findIndex((t) => /^(?:UNIT|APT|STE|SUITE|FL|FLOOR)$/.test(t));
  if (unit > 0) toks = toks.slice(0, unit);
  const exp = expandStreet(toks);
  let core = exp.filter((t) => !WEAK_WORDS.has(t) && !/^\d+$/.test(t));
  if (!core.length) core = exp.filter((t) => !Object.values(DIR_WORDS).includes(t));
  if (!core.length) core = exp;
  return { num, street: exp, town, core: core.map(sqlWord).filter(Boolean), streetish: exp.some((t) => STREET_WORDS.has(t)) };
}
function townMatches(q) {
  const s = cleanQuery(q).replace(/,/g, " ").replace(/\s+/g, " ").replace(/\s*\b(?:MA|MASSACHUSETTS)$/, "").trim();
  if (!s) return [];
  return TOWNS.filter((t) => t.up === s || t.up.startsWith(s + " ") || (s.length >= 4 && t.up.startsWith(s)) || t.up.split(" ").some((w) => w === s));
}

/* places */
const PLACE_ABBR = { MT: "MOUNT", MTN: "MOUNTAIN", PD: "POND", BK: "BROOK", RES: "RESERVOIR", ST: "SAINT", SF: "STATE FOREST", SP: "STATE PARK", R: "RIVER" };
const PLACE_GENERIC = new Set(["MOUNT", "MOUNTAIN", "HILL", "HILLS", "POND", "LAKE", "BROOK", "RIVER", "STREAM", "STATE", "FOREST", "PARK", "RESERVATION",
  "WILDLIFE", "MANAGEMENT", "AREA", "WMA", "SANCTUARY", "CONSERVATION", "RESERVOIR", "SWAMP", "MEADOW", "MEADOWS", "FALLS", "THE", "OF", "AND", "AT",
  "NORTH", "SOUTH", "EAST", "WEST", "GREAT", "LITTLE", "RANGE", "RIDGE", "NOTCH", "WOODS", "FARM", "LAND", "LANDS", "TRAIL", "CENTER", "VILLAGE"]);
function placeWords(q) {
  return cleanQuery(q).replace(/,/g, " ").replace(/\s*\b(?:MA|MASSACHUSETTS)$/, "").split(/\s+/).filter(Boolean)
    .flatMap((w) => (PLACE_ABBR[w] ? PLACE_ABBR[w].split(" ") : [w])).map(sqlWord).filter(Boolean);
}
function placePattern(words) {
  const key = words.filter((w) => !PLACE_GENERIC.has(w));
  return "%" + (key.length ? key : words).join("%") + "%";
}
// how well a result's name fits what was typed; higher is better
function matchScore(name, words) {
  const nw = String(name || "").toUpperCase().split(/[^A-Z0-9']+/).filter(Boolean);
  if (!nw.length || !words.length) return 0;
  if (nw.join(" ") === words.join(" ")) return 100;
  let score = 0;
  for (const w of words) {
    if (nw.includes(w)) score += PLACE_GENERIC.has(w) || WEAK_WORDS.has(w) ? 6 : 12;
    else if (nw.some((x) => x.startsWith(w) || w.startsWith(x))) score += 4;
    else score -= PLACE_GENERIC.has(w) ? 2 : 8;
  }
  score -= nw.filter((x) => !words.includes(x)).length * 2;
  if (nw[0] === words[0]) score += 3;
  return score;
}

/* lookups */
function arcQuery(base, params, ms = 15000) {
  const q = new URLSearchParams({ outSR: "4326", f: "json", ...params });
  return getJSON(`${base}/query?${q}`, ms);
}
const sqlIn = (s) => `'${String(s).replace(/'/g, "''")}'`;
const addrName = (full) => nice(String(full || "").split(",")[0]);
const refPoint = () => (me ? { lat: me.lat, lng: me.lng } : map.getCenter());
async function searchAddresses(a) {
  const core = a.core.join("%");
  if (!core) return [];
  const out = [];
  if (a.num) {
    let where = `FULL_ADDRESS LIKE ${sqlIn(`${a.num} %${core}%`)}`;
    if (a.town) where += ` AND COMMUNITY = ${sqlIn(a.town.up)}`;
    const j = await arcQuery(ADDR_URL, { where, outFields: "FULL_ADDRESS,STREET_NAME,COMMUNITY,ADDRESS_NUMBER", resultRecordCount: "60", returnGeometry: "true" }, 20000);
    const seen = new Set();
    for (const f of j.features || []) {
      const at = f.attributes, g = f.geometry;
      if (!g || at.ADDRESS_NUMBER !== a.num) continue;
      const key = `${at.ADDRESS_NUMBER} ${at.STREET_NAME} ${at.COMMUNITY}`;
      if (seen.has(key)) continue;
      seen.add(key);
      out.push({ kind: "address", name: addrName(`${at.ADDRESS_NUMBER} ${at.STREET_NAME}`), sub: nice(at.COMMUNITY), lat: g.y, lng: g.x, zoom: 18,
        score: matchScore(at.STREET_NAME, a.street) + (a.town ? 20 : 0) });
    }
    if (out.length) return out;
  }
  // a street, or an address the 911 list doesn't have: find the street itself. Names that
  // start with what was typed are quick to look up; "contains" is slower, so it comes second.
  const dirs = new Set(Object.values(DIR_WORDS).concat("OLD"));
  const base = a.street.filter((t, i) => !(i === 0 && dirs.has(t)));
  const stem = (base.length > 1 && STREET_WORDS.has(base[base.length - 1]) ? base.slice(0, -1) : base).map(sqlWord).filter(Boolean).join(" ");
  const inTown = a.town ? `COMMUNITY = ${sqlIn(a.town.up)} AND ` : "";
  const wheres = [];
  if (stem) wheres.push(inTown + "(" + ["", "NORTH ", "SOUTH ", "EAST ", "WEST ", "OLD "].map((p) => `STREET_NAME LIKE ${sqlIn(p + stem + "%")}`).join(" OR ") + ")");
  if (a.town) wheres.push(inTown + `STREET_NAME LIKE ${sqlIn(`%${core}%`)}`);
  let j = { features: [] };
  for (const where of wheres) {
    j = await arcQuery(ADDR_URL, { where, outFields: "STREET_NAME,COMMUNITY", resultRecordCount: "400", returnGeometry: "true" }, 20000);
    if ((j.features || []).length) break;
  }
  const streets = new Map();
  for (const f of j.features || []) {
    if (!f.geometry) continue;
    const k = `${f.attributes.STREET_NAME}|${f.attributes.COMMUNITY}`;
    if (!streets.has(k)) streets.set(k, { name: f.attributes.STREET_NAME, town: f.attributes.COMMUNITY, pts: [] });
    streets.get(k).pts.push({ lat: f.geometry.y, lng: f.geometry.x });
  }
  for (const st of streets.values()) {
    const mid = { lat: st.pts.reduce((t, p) => t + p.lat, 0) / st.pts.length, lng: st.pts.reduce((t, p) => t + p.lng, 0) / st.pts.length };
    const rep = st.pts.reduce((best, p) => (distM(p, mid) < distM(best, mid) ? p : best), st.pts[0]);
    const lats = st.pts.map((p) => p.lat), lngs = st.pts.map((p) => p.lng);
    out.push({ kind: "street", name: nice(st.name), sub: `${a.num ? `No ${a.num} listed. ` : ""}Street in ${nice(st.town)}`, lat: rep.lat, lng: rep.lng, zoom: 16,
      bbox: { s: Math.min(...lats), w: Math.min(...lngs), n: Math.max(...lats), e: Math.max(...lngs) },
      score: matchScore(st.name, a.street) + (a.town ? 10 : 0) });
  }
  return out;
}
async function searchZip(zip) {
  const j = await arcQuery(ADDR_URL, { where: `POSTAL_CODE = ${sqlIn(zip)}`, outFields: "COMMUNITY", resultRecordCount: "2000", returnGeometry: "true" }, 20000);
  const pts = (j.features || []).filter((f) => f.geometry).map((f) => ({ lat: f.geometry.y, lng: f.geometry.x, town: f.attributes.COMMUNITY }));
  if (!pts.length) return [];
  const lats = pts.map((p) => p.lat).sort((x, y) => x - y), lngs = pts.map((p) => p.lng).sort((x, y) => x - y);
  const q = (arr, f) => arr[Math.min(arr.length - 1, Math.floor(arr.length * f))];
  const towns = [...new Set(pts.map((p) => nice(p.town)))].slice(0, 3).join(", ");
  return [{ kind: "town", name: `ZIP ${zip}`, sub: towns, lat: q(lats, 0.5), lng: q(lngs, 0.5), zoom: 13,
    bbox: { s: q(lats, 0.02), w: q(lngs, 0.02), n: q(lats, 0.98), e: q(lngs, 0.98) }, score: 100 }];
}
const GNIS_KIND = { landform: "mountain", water: "water", stream: "water", village: "village" };
async function searchGnis(words) {
  const where = `state_alpha = 'MA' AND UPPER(gaz_name) LIKE ${sqlIn(placePattern(words))}`;
  const lists = await Promise.allSettled(GNIS_LAYERS.map(([id, kind]) =>
    arcQuery(`${GNIS_URL}/${id}`, { where, outFields: "gaz_id,gaz_name,gaz_featureclass,county_name", resultRecordCount: "25", returnGeometry: "true" }, 12000)
      .then((j) => (j.features || []).map((f) => ({ f, kind })))));
  const out = [], seen = new Set();
  for (const r of lists) {
    if (r.status !== "fulfilled") continue;
    for (const { f, kind } of r.value) {
      const g = f.geometry || {}, pt = g.points ? g.points[0] : g.x != null ? [g.x, g.y] : null;
      if (!pt) continue;
      const a = f.attributes, cls = a.gaz_featureclass || "";
      // features that cross county lines come back once per county
      if (a.gaz_id != null && seen.has(`${kind}:${a.gaz_id}`)) continue;
      seen.add(`${kind}:${a.gaz_id}`);
      out.push({ kind: GNIS_KIND[kind], name: a.gaz_name, sub: [kind === "stream" ? "Stream (where it ends)" : cls, a.county_name ? `${a.county_name} County` : ""].filter(Boolean).join(", "),
        lat: pt[1], lng: pt[0], zoom: kind === "village" ? 15 : 16, score: matchScore(a.gaz_name, words) });
    }
  }
  return out;
}
// the nearest town whose outline box holds the point; good enough for a label
function townNear(pt) {
  let best = null, bd = Infinity;
  for (const t of TOWNS) {
    if (!inBounds(pt, t.b)) continue;
    const d = distM(pt, t);
    if (d < bd) { bd = d; best = t; }
  }
  return best;
}
// named lakes, ponds and reservoirs from MassGIS hydrography (USGS place names miss many)
async function searchWater(words) {
  const j = await arcQuery(WATER_URL, { where: `UPPER(NAME) LIKE ${sqlIn(placePattern(words))}`, outFields: "NAME,Shape__Area", returnGeometry: "false", returnCentroid: "true", resultRecordCount: "60" }, 15000);
  const out = [];
  for (const f of j.features || []) {
    const c = f.centroid, raw = (f.attributes || {}).NAME;
    if (!c || !raw) continue;
    const basin = { N: "north", S: "south", M: "middle", E: "east", W: "west" }[(raw.match(/\[([NSMEW])\.?\s*B\.?\]/i) || [])[1]];
    const name = raw.replace(/\s*\[[^\]]*\]/g, "").trim() + (basin ? ` (${basin} basin)` : "");
    const pt = { lat: c.y, lng: c.x, area: +f.attributes.Shape__Area || 0 };
    // a lake drawn in several pieces: keep the biggest
    const dup = out.find((r) => r.name === name && distM(r, pt) < 3000);
    if (dup) { if (pt.area > dup.area) Object.assign(dup, pt); continue; }
    const t = townNear(pt);
    out.push({ kind: "water", name, sub: `Pond or lake${t ? `, ${t.name}` : ""}`, ...pt, zoom: 15, score: matchScore(name, words) });
  }
  return out;
}
const OS_SEARCH_FIELDS = "SITE_NAME,PUB_ACCESS,GIS_ACRES,OWNER_TYPE,FEESYM,MANAGR_ABRV";
async function searchOpenSpace(words) {
  const like = `LIKE ${sqlIn(placePattern(words))}`;
  const params = { returnGeometry: "true", maxAllowableOffset: "0.0003", geometryPrecision: "5", resultRecordCount: "120", f: "geojson" };
  // if the server turns down a field or the UPPER() call, ask again more plainly
  const tries = [[`UPPER(SITE_NAME) ${like}`, OS_SEARCH_FIELDS + ",TOWN_ID"], [`UPPER(SITE_NAME) ${like}`, OS_SEARCH_FIELDS], [`SITE_NAME ${like}`, OS_SEARCH_FIELDS]];
  let j, lastErr;
  for (const [where, outFields] of tries) {
    try { j = await arcQuery(SRC.openspaceFS, { ...params, where, outFields }, 15000); break; } catch (e) { lastErr = e; if (/abort|HTTP 5|fetch/i.test(e.message || "")) break; }
  }
  if (!j) throw lastErr || new Error("open space search failed");
  const groups = new Map();
  for (const f of j.features || []) {
    const p = f.properties || {};
    if (!p.SITE_NAME || !f.geometry) continue;
    const k = String(p.SITE_NAME).toUpperCase();
    if (!groups.has(k)) groups.set(k, { p, feats: [], towns: new Set(), acres: 0 });
    const g = groups.get(k);
    g.feats.push(f);
    if (p.TOWN_ID && TOWN_BY_ID.get(+p.TOWN_ID)) g.towns.add(TOWN_BY_ID.get(+p.TOWN_ID).name);
    g.acres += +p.GIS_ACRES || 0;
  }
  const out = [];
  for (const g of groups.values()) {
    let s = 90, w = 180, n = -90, e = -180, big = null, bigA = -1;
    for (const f of g.feats) {
      for (const poly of polysOf(f.geometry)) {
        for (const [x, y] of poly[0] || []) { if (y < s) s = y; if (y > n) n = y; if (x < w) w = x; if (x > e) e = x; }
        const ar = ringArea(poly[0]);
        if (ar > bigA) { bigA = ar; big = poly[0]; }
      }
    }
    if (!big) continue;
    const c = ringCentroid(big);
    const owner = decode("OWNER_TYPE", g.p.OWNER_TYPE);
    const bits = [owner && owner !== "Unknown" ? `${owner} land` : "Open space", [...g.towns].slice(0, 2).join(", "), g.acres ? `${Math.round(g.acres).toLocaleString()} ac` : ""];
    out.push({ kind: "land", name: nice(g.p.SITE_NAME), sub: bits.filter(Boolean).join(", "), lat: c.lat, lng: c.lng, zoom: 15,
      bbox: { s, w, n, e }, geo: { type: "FeatureCollection", features: g.feats.map((f) => ({ type: "Feature", properties: {}, geometry: f.geometry })) },
      score: matchScore(g.p.SITE_NAME, words) + 2 });
  }
  return out;
}
function ringCentroid(ring) {
  let a = 0, x = 0, y = 0;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const c = ring[j][0] * ring[i][1] - ring[i][0] * ring[j][1];
    a += c; x += (ring[j][0] + ring[i][0]) * c; y += (ring[j][1] + ring[i][1]) * c;
  }
  if (!a) return { lat: ring[0][1], lng: ring[0][0] };
  const p = { lng: x / (3 * a), lat: y / (3 * a) };
  return ringHit(ring, p.lng, p.lat) ? p : { lat: ring[Math.floor(ring.length / 2)][1], lng: ring[Math.floor(ring.length / 2)][0] };
}
function townResults(q) {
  const words = placeWords(q);
  return townMatches(q).map((t) => ({ kind: "town", name: t.name, sub: "Town", lat: t.lat, lng: t.lng, zoom: 13, bbox: t.b, score: matchScore(t.name, words) + 5 }));
}
const MAP_LIMITS = { s: 40.4, w: -75.6, n: 44.2, e: -68.4 };
// Returns { results, note, failed }
async function runSearch(raw) {
  const q = String(raw || "").trim();
  if (!q) return { results: [] };
  const c = parseCoords(q);
  if (c) {
    if (!inBounds(c, MAP_LIMITS)) return { results: [], note: `${c.lat.toFixed(5)}, ${c.lng.toFixed(5)} is outside the area this map covers.` };
    return { results: [{ kind: "coord", name: fmtCoord(c), sub: [fmtDMS(c), c.note].filter(Boolean).join(". "), lat: c.lat, lng: c.lng, zoom: 17, score: 100 }] };
  }
  const offline = navigator.onLine === false;
  const zip = q.match(/^\s*(\d{5})\s*$/);
  if (zip) {
    if (offline) return { results: [], failed: true };
    return { results: await searchZip(zip[1]) };
  }
  const a = parseAddress(q);
  const towns = a.num ? [] : townResults(q);
  if (offline) return { results: towns, failed: true };
  const words = placeWords(q);
  const jobs = [];
  if (a.num || a.streetish) jobs.push(searchAddresses(a));
  if (!a.num) jobs.push(searchGnis(words), searchOpenSpace(words), searchWater(words));
  const settled = await Promise.allSettled(jobs);
  const results = [];
  let failed = false;
  // the same place from two sources (a pond in both place-name lists) shows once
  for (const r of [...towns, ...settled.flatMap((x) => (x.status === "fulfilled" ? x.value : ((failed = true), [])))]) {
    const twin = results.find((x) => x.name.toUpperCase() === r.name.toUpperCase() && distM(x, r) < 2500);
    if (!twin) results.push(r);
    else if (r.score > twin.score) Object.assign(twin, r);
  }
  const ref = refPoint();
  for (const r of results) r.dist = distM(ref, r);
  // best matches first, the closest first among equals; weak matches only when nothing fits well
  const kept = results.some((r) => r.score > 0) ? results.filter((r) => r.score > 0) : results;
  kept.sort((x, y) => y.score - x.score || x.dist - y.dist);
  return { results: kept.slice(0, 15), failed: failed && !kept.length };
}

/* -- search UI -- */
const SEARCH_ICON = {
  coord: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="6.5"/><path d="M12 2v4M12 18v4M2 12h4M18 12h4"/></svg>`,
  address: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" aria-hidden="true"><path d="M4 11l8-7 8 7v9H4z"/><path d="M10 20v-5h4v5"/></svg>`,
  street: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M7 3L4 21M17 3l3 18M12 4v3M12 11v3M12 18v3"/></svg>`,
  town: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" aria-hidden="true"><path d="M3 21h18M5 21V10l5-4 5 4v11M15 21v-8h4v8"/></svg>`,
  village: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" aria-hidden="true"><path d="M3 21h18M6 21v-8l4-3 4 3v8"/><path d="M14 21v-6l4-3 3 2v7"/></svg>`,
  land: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" aria-hidden="true"><path d="M12 3l6 9h-3l4 6H5l4-6H6z"/><path d="M12 18v3"/></svg>`,
  mountain: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" aria-hidden="true"><path d="M2 20l7-12 4 6 3-4 6 10z"/></svg>`,
  water: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M3 9c2.5-2 4.5-2 7 0s4.5 2 7 0M3 14c2.5-2 4.5-2 7 0s4.5 2 7 0M3 19c2.5-2 4.5-2 7 0s4.5 2 7 0"/></svg>`,
  recent: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/></svg>`,
};
const SEARCH_COLOR = { coord: "#4B5B51", address: "#A4472E", street: "#6B5B3E", town: "#2C6E99", village: "#2C6E99", land: "#2F7D45", mountain: "#7A5C2E", water: "#2C6E99" };
const RECENT_KEY = "greylock.recentSearches";
const search = { q: "", results: null, busy: false, note: "", seq: 0 };
const recentSearches = () => { try { return JSON.parse(localStorage.getItem(RECENT_KEY) || "[]"); } catch (e) { return []; } };
function rememberSearch(r) {
  const keep = { kind: r.kind, name: r.name, sub: r.sub, lat: r.lat, lng: r.lng, zoom: r.zoom, bbox: r.bbox || null };
  const list = [keep, ...recentSearches().filter((x) => !(x.name === r.name && Math.abs(x.lat - r.lat) < 1e-5))].slice(0, 8);
  try { localStorage.setItem(RECENT_KEY, JSON.stringify(list)); } catch (e) { /* full */ }
}
function searchItem(r, i, recent) {
  const d = me ? `${fmtDist(distM(me, r))} ${dir16(bearingDeg(me, r))}` : "";
  return `<li><button class="item" data-act="search-pick" data-i="${i}"${recent ? ` data-recent="1"` : ""}>
    <span class="ti" style="background:${recent ? "var(--ink-2)" : SEARCH_COLOR[r.kind] || "#4B5B51"}">${recent ? SEARCH_ICON.recent : SEARCH_ICON[r.kind] || SEARCH_ICON.coord}</span>
    <span class="meta"><b>${esc(r.name)}</b><small>${esc(r.sub || "")}</small></span>${d ? `<span class="end small">${esc(d)}</span>` : ""}</button></li>`;
}
function searchResultsHtml() {
  if (search.busy) return `<p class="muted">Searching…</p>`;
  if (search.results === null) {
    const recent = recentSearches();
    return (recent.length ? `<h3 class="sr-h">Recent</h3><ul class="list">${recent.map((r, i) => searchItem(r, i, true)).join("")}</ul>
        <div class="actions" style="margin-top:4px"><button class="btn" data-act="search-clear-recent">Clear recent</button></div>` : "")
      + `<p class="note">Try an address (<i>464 N Houghton St, Clarksburg</i>), a place (<i>Mount Greylock</i>, <i>Savoy State Forest</i>), a town, or coordinates in any common format: <i>42.6372, -73.1659</i>, <i>42°38′14″N 73°09′57″W</i>, <i>N42 38.230 W73 09.957</i>, or UTM <i>18T 650370 4722156</i>.</p>`;
  }
  let html = "";
  if (search.note) html += `<div class="warn" style="margin-top:0">${esc(search.note)}</div>`;
  if (!search.results.length && !search.note) html += `<p class="empty">Nothing found for “${esc(search.q)}”. Check the spelling, or add the town.</p>`;
  if (search.results.length) html += `<ul class="list">${search.results.map((r, i) => searchItem(r, i, false)).join("")}</ul>`;
  return html;
}
const SEARCH_ICON_BTN = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" aria-hidden="true"><circle cx="10.5" cy="10.5" r="6.5"/><path d="M15.5 15.5L21 21"/></svg>`;
function renderSearch(open) {
  if (open || sheetKind !== "search") {
    openSheet("Search", `<form class="search-row" id="searchForm" role="search" autocomplete="off">
        <input class="input grow" id="searchInput" type="search" enterkeyhint="search" autocapitalize="words" spellcheck="false" placeholder="Address, place or coordinates" aria-label="Search for an address, place or coordinates" value="${esc(search.q)}">
        <button class="btn primary" type="submit" aria-label="Search">${SEARCH_ICON_BTN}</button></form>
      <div id="searchResults" aria-live="polite">${searchResultsHtml()}</div>`, { kind: "search", tall: true });
    // focusing during the tap lets phones raise the keyboard
    const input = $("#searchInput");
    if (input && !search.q) { try { input.focus({ preventScroll: true }); } catch (e) { input.focus(); } }
  } else {
    const box = $("#searchResults");
    if (box) box.innerHTML = searchResultsHtml();
  }
}
async function doSearch(q) {
  q = String(q || "").trim();
  search.q = q;
  if (!q) { search.results = null; search.note = ""; return renderSearch(); }
  const seq = ++search.seq;
  search.busy = true; search.note = "";
  renderSearch();
  let res;
  try { res = await runSearch(q); }
  catch (e) { res = { results: [], failed: true }; }
  if (seq !== search.seq) return;
  search.busy = false;
  search.results = res.results;
  search.note = res.note || (res.failed ? (navigator.onLine === false
    ? "No signal. Coordinates, town names and recent searches still work."
    : "Couldn’t reach the address and place servers. Try again in a moment.") : "");
  if (sheetKind === "search") renderSearch();
  // coordinates have one answer: go straight there
  if (res.results.length === 1 && res.results[0].kind === "coord" && sheetKind === "search") pickSearch(res.results[0]);
}
document.addEventListener("submit", (e) => {
  if (e.target.id !== "searchForm") return;
  e.preventDefault();
  const i = $("#searchInput");
  if (i) i.blur();
  doSearch(i ? i.value : "");
});

/* the marker for whatever you searched last */
let searchMark = null;
function setSearchMark(r) {
  clearSearchMark(true);
  const icon = L.divIcon({ className: "", html: `<div class="smark"><i></i><b>${esc(r.name)}</b></div>`, iconSize: [26, 26], iconAnchor: [13, 13] });
  const marker = L.marker([r.lat, r.lng], { icon, zIndexOffset: 900, keyboard: false }).addTo(map);
  marker.on("click", () => { if (!measureTap(marker.getLatLng())) showLandInfo(L.latLng(r.lat, r.lng), { title: r.name }); });
  const shape = r.geo ? L.geoJSON(r.geo, { interactive: false, style: { color: "#FF6A13", weight: 3, dashArray: "7 6", fill: false } }).addTo(map) : null;
  searchMark = { ...r, geo: null, marker, shape };
  renderChips();
}
function clearSearchMark(quiet) {
  if (!searchMark) return;
  map.removeLayer(searchMark.marker);
  if (searchMark.shape) map.removeLayer(searchMark.shape);
  searchMark = null;
  if (!quiet) renderChips();
}
const AREA_KINDS = new Set(["town", "land", "street"]);
function flyTo(r) {
  if (r.bbox && AREA_KINDS.has(r.kind)) {
    const b = r.bbox;
    map.fitBounds([[b.s, b.w], [b.n, b.e]], { maxZoom: r.kind === "street" ? 17 : r.zoom || 16, padding: [40, 40] });
  } else map.setView([r.lat, r.lng], r.zoom || 16);
}
function pickSearch(r) {
  rememberSearch(r);
  setSearchMark(r);
  if (AREA_KINDS.has(r.kind)) { closeSheet(); flyTo(r); toast(r.name); }
  else { flyTo(r); showLandInfo(L.latLng(r.lat, r.lng), { title: r.name }); }
}

/* ================= accounts and group sync (Firebase) ================= */
const Cloud = (() => {
  const cfg = window.GREYLOCK_FIREBASE || {};
  const F = window.FB;
  const enabled = !!(cfg.apiKey && cfg.projectId && F);
  let auth = null, db = null;
  // pins: poolPins are shared with everyone in any group, myPins are private, groupPins are
  // older shared pins still stored inside a group (moved to the pool when their maker updates)
  const state = { enabled, ready: !enabled, user: null, profile: null, group: null, poolPins: [], poolOk: false, poolSynced: false, founder: undefined,
    groupPins: [], myPins: [], live: [], error: null };
  const subs = {};
  const handlers = new Set();
  const emit = (what, data) => handlers.forEach((h) => { try { h(what, data); } catch (e) { console.error(e); } });
  const unsub = (...keys) => keys.forEach((k) => { if (subs[k]) { subs[k](); subs[k] = null; } });
  const uidNow = () => state.user && state.user.uid;
  const myName = () => (state.profile && state.profile.name) || (state.user && state.user.displayName) || "Hunter";

  function init() {
    if (!enabled) return;
    try {
      const app = F.initializeApp(cfg);
      auth = F.initializeAuth(app, { persistence: [F.indexedDBLocalPersistence, F.browserLocalPersistence] });
      db = F.initializeFirestore(app, { ignoreUndefinedProperties: true, localCache: F.persistentLocalCache({ tabManager: F.persistentMultipleTabManager() }) });
      F.onAuthStateChanged(auth, onUser);
    } catch (e) {
      state.error = e.message;
      state.ready = true;
      emit("auth");
    }
  }
  // Every group you belong to is watched for its name, members, chat and any older pins;
  // only the active group's teammates are loaded onto the map. Pins come from the shared pool.
  const groupSubs = new Map();
  state.groups = new Map();
  let activeId = null;
  const idsOf = (p) => (p ? (Array.isArray(p.groupIds) ? p.groupIds : p.groupId ? [p.groupId] : []) : []);
  const cacheMiss = (snap) => !snap.exists() && snap.metadata && snap.metadata.fromCache;

  function onUser(u) {
    unsub("user", "mpins", "live", "pool", "founder");
    groupSubs.forEach((f) => f()); groupSubs.clear();
    chatSubs.forEach((f) => f()); chatSubs.clear();
    legacySubs.forEach((f) => f()); legacySubs.clear(); legacyPins.clear();
    state.groups = new Map();
    state.chat = new Map();
    activeId = null; poolKey = null; founderTried = false;
    Object.assign(state, { user: u, profile: null, group: null, poolPins: [], poolOk: false, poolSynced: false, founder: undefined, groupPins: [], myPins: [], live: [], ready: true });
    emit("auth"); emit("pins"); emit("live");
    if (!u) return;
    subs.founder = F.onSnapshot(F.doc(db, "config", "founder"), (snap) => {
      if (cacheMiss(snap)) return;
      state.founder = snap.exists() ? snap.data() : null;
      syncPool(); claimFounder();
      emit("auth");
    }, () => { state.founder = null; syncPool(); });
    subs.user = F.onSnapshot(F.doc(db, "users", u.uid), (snap) => {
      if (cacheMiss(snap)) return;
      const p = snap.exists() ? snap.data() : { name: u.displayName || "" };
      if (p.groupId && !Array.isArray(p.groupIds)) {
        // accounts from the single-group version: move the group into the new list
        F.setDoc(F.doc(db, "users", u.uid), { groupIds: [p.groupId], activeGroupId: p.activeGroupId || p.groupId, groupId: F.deleteField() }, { merge: true }).catch(() => {});
      }
      state.profile = p;
      syncGroups(idsOf(p), p.activeGroupId || p.groupId || null);
      syncPool();
      emit("auth");
    }, (e) => { state.error = e.message; emit("auth"); });
    subs.mpins = F.onSnapshot(F.collection(db, "users", u.uid, "pins"), (snap) => {
      state.myPins = snap.docs.map((d) => ({ ...d.data(), id: d.id, src: "mine" }));
      emit("pins");
      migrateSoon();
    }, () => {});
  }
  function syncGroups(ids, wantActive) {
    for (const gid of ids) {
      if (groupSubs.has(gid)) continue;
      groupSubs.set(gid, F.onSnapshot(F.doc(db, "groups", gid), (snap) => {
        if (cacheMiss(snap)) return;
        const g = snap.exists() ? { ...snap.data(), id: snap.id } : null;
        if (!g || !(g.members || []).includes(uidNow())) { dropGroup(gid, !g); return; }
        state.groups.set(gid, g);
        if (gid === activeId) state.group = g;
        claimFounder();
        emit("auth");
      }, () => dropGroup(gid)));
      watchLegacyPins(gid);
      // chat must never stop a group from loading
      try { watchChat(gid); } catch (e) { console.warn("chat unavailable", e); }
    }
    for (const [gid, f] of groupSubs) {
      if (!ids.includes(gid)) { f(); groupSubs.delete(gid); state.groups.delete(gid); unwatchChat(gid); unwatchLegacyPins(gid); }
    }
    const active = ids.includes(wantActive) ? wantActive : ids[0] || null;
    if (active !== activeId) attachActive(active);
  }
  // the group was deleted or the owner removed us
  function dropGroup(gid, deleted) {
    const known = state.groups.get(gid);
    if (deleted && known) F.updateDoc(F.doc(db, "users", uidNow()), { [`pastGroups.${gid}`]: { name: known.name || "Group", at: Date.now() } }).catch(() => {});
    const f = groupSubs.get(gid);
    if (f) f();
    groupSubs.delete(gid);
    state.groups.delete(gid);
    unwatchChat(gid);
    unwatchLegacyPins(gid);
    const rest = idsOf(state.profile).filter((x) => x !== gid);
    F.setDoc(F.doc(db, "users", uidNow()), { groupIds: F.arrayRemove(gid), ...(activeId === gid ? { activeGroupId: rest[0] || null } : {}) }, { merge: true }).catch(() => {});
    if (activeId === gid) attachActive(rest[0] || null);
    emit("auth");
  }
  function attachActive(gid) {
    unsub("live");
    activeId = gid;
    state.group = gid ? state.groups.get(gid) || null : null;
    state.live = [];
    emit("live"); emit("auth");
    if (!gid) return;
    subs.live = F.onSnapshot(F.collection(db, "groups", gid, "live"), (snap) => {
      state.live = snap.docs.map((d) => ({ ...d.data(), uid: d.id }));
      emit("live");
    }, () => {});
  }
  function switchGroup(gid) {
    if (!state.groups.has(gid) || gid === activeId) return;
    attachActive(gid);
    F.setDoc(F.doc(db, "users", uidNow()), { activeGroupId: gid }, { merge: true }).catch(() => {});
  }

  /* the shared pin pool: everyone in any group sees every shared pin */
  const isFounder = () => !!(state.founder && state.user && state.founder.uid === state.user.uid);
  let poolKey = null, poolRetry = 0;
  function syncPool() {
    try { syncPoolNow(); } catch (e) { console.warn("shared pins unavailable", e); }
  }
  function syncPoolNow() {
    const u = state.user;
    if (!u || !state.profile || state.founder === undefined) return;
    const ids = idsOf(state.profile);
    const all = ids.length > 0 || isFounder();
    const key = `${all}:${state.profile.activeGroupId || ""}:${ids.join(",")}`;
    if (key === poolKey) return;
    poolKey = key;
    attachPool(all, key);
  }
  function attachPool(all, key) {
    unsub("pool");
    state.poolOk = false; state.poolSynced = false;
    const u = state.user;
    // outside every group you still see (and can edit) the shared pins you made
    if (!all && !(F.query && F.where)) return;
    const q = all ? F.collection(db, "pool") : F.query(F.collection(db, "pool"), F.where("ownerUid", "==", u.uid));
    subs.pool = F.onSnapshot(q, (snap) => {
      state.poolPins = snap.docs.map((d) => ({ ...d.data(), id: d.id, src: "pool" }));
      state.poolOk = all;
      if (!(snap.metadata && snap.metadata.fromCache)) state.poolSynced = true;
      poolRetry = 0;
      emit("pins");
      migrateSoon();
    }, () => {
      // right after joining, the server may not have your new group yet: show your own, retry soon
      if (!all || state.user !== u) return;
      attachPool(false, key);
      if (poolRetry++ < 3) setTimeout(() => { if (state.user === u && poolKey === key) attachPool(true, key); }, 4000 * poolRetry);
    });
  }
  // the first group owner to open this version becomes the Greylock admin, who can tidy up any shared pin
  let founderTried = false;
  function claimFounder() {
    if (founderTried || state.founder !== null || !state.user) return;
    const own = [...state.groups.values()].find((g) => g.ownerUid === uidNow());
    if (!own) return;
    founderTried = true;
    F.setDoc(F.doc(db, "config", "founder"), { uid: uidNow(), name: myName(), group: own.id, at: Date.now() }).catch(() => {});
  }
  // older shared pins stored inside groups (from before the pool, or from someone who hasn't updated)
  const legacySubs = new Map(), legacyPins = new Map();
  function flattenLegacy() {
    const byId = new Map();
    for (const list of legacyPins.values()) for (const p of list) byId.set(p.id, p);
    state.groupPins = [...byId.values()];
  }
  function watchLegacyPins(gid) {
    if (legacySubs.has(gid)) return;
    legacySubs.set(gid, F.onSnapshot(F.collection(db, "groups", gid, "pins"), (snap) => {
      legacyPins.set(gid, snap.docs.map((d) => ({ ...d.data(), id: d.id, src: "group", gid })));
      flattenLegacy();
      emit("pins");
      migrateSoon();
    }, () => {}));
  }
  function unwatchLegacyPins(gid) {
    const f = legacySubs.get(gid);
    if (f) f();
    legacySubs.delete(gid);
    if (legacyPins.delete(gid)) { flattenLegacy(); emit("pins"); }
  }
  // your pins still inside groups, and shared pins you saved before joining a group, move to the pool
  const moving = new Set();
  function migrateSoon() { clearTimeout(migrateSoon.t); migrateSoon.t = setTimeout(migratePins, 1200); }
  function migratePins() {
    const uid = uidNow();
    if (!uid || !state.poolOk || !state.poolSynced) return;
    const inPool = new Set(state.poolPins.map((p) => p.id));
    const todo = [...state.groupPins.filter((p) => p.ownerUid === uid), ...state.myPins.filter((p) => p.private === false)];
    for (const p of todo) if (!moving.has(`${p.src}:${p.gid || ""}:${p.id}`)) moveToPool(p, inPool.has(p.id));
  }
  async function moveToPool(p, already) {
    const tag = `${p.src}:${p.gid || ""}:${p.id}`;
    moving.add(tag);
    try {
      if (!already) {
        const photo = await getPhotoData(p);
        const { src, gid, ...rest } = p;
        await F.setDoc(refFor({ id: p.id, src: "pool" }), { ...rest, private: false, shared: true, ownerUid: rest.ownerUid || uidNow(), ownerName: rest.ownerName || myName() });
        if (photo) await F.setDoc(mediaFor({ id: p.id, src: "pool" }), { data: photo });
      }
      await F.deleteDoc(mediaFor(p)).catch(() => {});
      await F.deleteDoc(refFor(p));
      return true;
    } catch (e) { moving.delete(tag); return false; }
  }

  // reads that fall back to the on-phone copy instead of hanging without signal
  const timeout = (ms) => new Promise((_, rej) => setTimeout(() => rej(new Error("timeout")), ms));
  async function getDocsSmart(q) { try { return await Promise.race([F.getDocs(q), timeout(6000)]); } catch (e) { return F.getDocsFromCache(q); } }
  async function getDocSmart(r) { try { return await Promise.race([F.getDoc(r), timeout(6000)]); } catch (e) { return F.getDocFromCache(r); } }

  /* accounts */
  async function signUp(name, email, pw) {
    const cred = await F.createUserWithEmailAndPassword(auth, email, pw);
    await F.updateProfile(cred.user, { displayName: name });
    await F.setDoc(F.doc(db, "users", cred.user.uid), { name, email, groupIds: [], activeGroupId: null, created: Date.now() }, { merge: true });
  }
  const signIn = (email, pw) => F.signInWithEmailAndPassword(auth, email, pw);
  const signOut = () => F.signOut(auth);
  const resetPassword = (email) => F.sendPasswordResetEmail(auth, email);

  /* groups: the 8-character invite code is the group's document id */
  const CODE_CHARS = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ";
  const newCode = () => Array.from(crypto.getRandomValues(new Uint32Array(8)), (n) => CODE_CHARS[n % CODE_CHARS.length]).join("");
  const cleanCode = (c) => String(c || "").toUpperCase().replace(/[^0-9A-Z]/g, "");
  async function createGroup(name) {
    const uid = uidNow(), code = newCode();
    await F.setDoc(F.doc(db, "groups", code), { name: name || "Hunting group", ownerUid: uid, members: [uid], names: { [uid]: myName() }, locked: false, created: Date.now() });
    await F.setDoc(F.doc(db, "users", uid), { groupIds: F.arrayUnion(code), activeGroupId: code }, { merge: true });
    return code;
  }
  async function joinGroup(raw) {
    const code = cleanCode(raw), uid = uidNow();
    if (code.length !== 8) throw new Error("Invite codes are 8 letters and numbers.");
    const ref = F.doc(db, "groups", code);
    const snap = await F.getDoc(ref);
    if (!snap.exists()) throw Object.assign(new Error("No group uses that code right now. If it was deleted, you can restore it."), { code: "group-missing", groupCode: code });
    const g = snap.data();
    if (!(g.members || []).includes(uid)) {
      if (g.locked) throw new Error("That group isn’t taking new members right now.");
      await F.updateDoc(ref, { members: F.arrayUnion(uid), [`names.${uid}`]: myName() });
    }
    await F.setDoc(F.doc(db, "users", uid), { groupIds: F.arrayUnion(code), activeGroupId: code }, { merge: true });
  }
  // pins you made that are still inside a group: into the shared pool when you can reach it,
  // otherwise into your private pins (optionally removing them from the group)
  async function keepMyPins(gid, removeFromGroup) {
    const uid = uidNow();
    const snap = await getDocsSmart(F.collection(db, "groups", gid, "pins"));
    let n = 0;
    for (const d of snap.docs) {
      const p = d.data();
      if (p.ownerUid !== uid) continue;
      if (state.poolOk) {
        if (await moveToPool({ ...p, id: d.id, src: "group", gid }, state.poolPins.some((x) => x.id === d.id))) n++;
        continue;
      }
      const { src, ...rest } = p;
      await F.setDoc(F.doc(db, "users", uid, "pins", d.id), { ...rest, id: d.id, shared: false });
      const m = await getDocSmart(F.doc(d.ref, "media", "photo")).catch(() => null);
      if (m && m.exists()) await F.setDoc(F.doc(db, "users", uid, "pins", d.id, "media", "photo"), m.data());
      if (removeFromGroup) {
        await F.deleteDoc(F.doc(d.ref, "media", "photo")).catch(() => {});
        await F.deleteDoc(d.ref);
      }
      n++;
    }
    return n;
  }
  async function leaveGroup(gid = activeId) {
    const g = state.groups.get(gid), uid = uidNow();
    if (!g) return { kept: 0, owner: false };
    const owner = g.ownerUid === uid;
    const kept = await keepMyPins(gid, owner).catch(() => 0);
    if (owner) {
      // nobody's last location should linger in a deleted group
      const live = await getDocsSmart(F.collection(db, "groups", gid, "live")).catch(() => null);
      for (const d of live ? live.docs : []) await F.deleteDoc(d.ref).catch(() => {});
      // the chat goes with the group (restoring brings back pins, not messages)
      const chat = await getDocsSmart(chatCol(gid)).catch(() => null);
      const docs = chat ? chat.docs : [];
      for (let i = 0; i < docs.length; i += 50) await Promise.all(docs.slice(i, i + 50).map((d) => F.deleteDoc(d.ref).catch(() => {})));
      await F.deleteDoc(F.doc(db, "groups", gid));
    } else {
      await F.deleteDoc(F.doc(db, "groups", gid, "live", uid)).catch(() => {});
      await F.updateDoc(F.doc(db, "groups", gid), { members: F.arrayRemove(uid), [`names.${uid}`]: F.deleteField() });
    }
    const rest = idsOf(state.profile).filter((x) => x !== gid);
    await F.setDoc(F.doc(db, "users", uid), { groupIds: F.arrayRemove(gid), activeGroupId: rest[0] || null }, { merge: true });
    if (owner) await F.updateDoc(F.doc(db, "users", uid), { [`pastGroups.${gid}`]: { name: g.name || "Group", at: Date.now() } }).catch(() => {});
    return { kept, owner };
  }
  // a deleted group's other pins are still stored under its code; re-creating the group makes them readable again
  async function restoreGroup(raw, name) {
    const code = cleanCode(raw), uid = uidNow();
    if (code.length !== 8) throw new Error("Invite codes are 8 letters and numbers.");
    const ref = F.doc(db, "groups", code);
    const snap = await F.getDoc(ref);
    if (snap.exists()) throw new Error("That group still exists. Use Join instead.");
    const past = (state.profile && state.profile.pastGroups && state.profile.pastGroups[code]) || {};
    await F.setDoc(ref, { name: name || past.name || "Restored group", ownerUid: uid, members: [uid], names: { [uid]: myName() }, locked: false, created: Date.now(), restored: Date.now() });
    await F.setDoc(F.doc(db, "users", uid), { groupIds: F.arrayUnion(code), activeGroupId: code }, { merge: true });
    await F.updateDoc(F.doc(db, "users", uid), { [`pastGroups.${code}`]: F.deleteField() }).catch(() => {});
    return code;
  }
  async function removeMember(memberUid) {
    await F.updateDoc(F.doc(db, "groups", activeId), { members: F.arrayRemove(memberUid), [`names.${memberUid}`]: F.deleteField() });
    F.deleteDoc(F.doc(db, "groups", activeId, "live", memberUid)).catch(() => {});
  }
  const setLocked = (locked) => F.updateDoc(F.doc(db, "groups", activeId), { locked });

  /* live location: writes are queued by Firestore when there's no signal, so never await them in the GPS path */
  // Android throttles the web view's network after a few minutes in the background, so the
  // Android app sends background updates through native HTTP using your sign-in token.
  // Firestore's security rules apply to these requests exactly as they do to the app's own.
  let restToken = null;
  function primeToken() {
    const u = auth && auth.currentUser;
    if (!u || !NativeHttp) return;
    u.getIdTokenResult().then((r) => { restToken = { id: r.token, exp: Date.parse(r.expirationTime) }; }).catch(() => {});
  }
  async function nativeToken() {
    if (restToken && restToken.exp - Date.now() > 120e3) return restToken.id;
    const u = auth.currentUser;
    if (!u) throw new Error("signed out");
    const res = await NativeHttp.request({
      url: `https://securetoken.googleapis.com/v1/token?key=${encodeURIComponent(cfg.apiKey)}`, method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" }, data: { grant_type: "refresh_token", refresh_token: u.refreshToken },
    });
    const d = typeof res.data === "string" ? JSON.parse(res.data) : res.data;
    if (res.status !== 200 || !d || !d.id_token) throw new Error("couldn’t refresh sign-in");
    restToken = { id: d.id_token, exp: Date.now() + (Number(d.expires_in) || 3600) * 1000 };
    return restToken.id;
  }
  async function sendLiveNative(body, gids) {
    const token = await nativeToken();
    const fields = {
      name: { stringValue: body.name }, lat: { doubleValue: body.lat }, lng: { doubleValue: body.lng },
      acc: { integerValue: String(body.acc) }, heading: body.heading == null ? { nullValue: null } : { integerValue: String(body.heading) },
      sharing: { booleanValue: true }, ct: { integerValue: String(body.ct) },
    };
    return Promise.all(gids.map((g) => NativeHttp.request({
      url: `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(cfg.projectId)}/databases/(default)/documents/groups/${g}/live/${uidNow()}`,
      method: "PATCH", headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` }, data: { fields },
    })));
  }
  function sendLive(p, hdg, gids) {
    if (!uidNow()) return Promise.resolve();
    const body = { name: myName(), lat: +p.lat.toFixed(6), lng: +p.lng.toFixed(6), acc: Math.round(p.acc || 0),
      heading: hdg == null ? null : Math.round(hdg), sharing: true, ct: Date.now(), t: F.serverTimestamp() };
    const mine = idsOf(state.profile);
    if (NativeHttp && document.visibilityState === "hidden") {
      const targets = (gids || []).filter((g) => mine.includes(g));
      return sendLiveNative(body, targets).catch(() => Promise.all(targets.map((g) => F.setDoc(F.doc(db, "groups", g, "live", uidNow()), body))));
    }
    return Promise.all((gids || []).filter((g) => mine.includes(g)).map((g) => F.setDoc(F.doc(db, "groups", g, "live", uidNow()), body)));
  }
  function stopLive(gids) {
    if (!uidNow()) return Promise.resolve();
    const body = { name: myName(), sharing: false, ct: Date.now(), t: F.serverTimestamp() };
    const mine = idsOf(state.profile);
    return Promise.all((gids || []).filter((g) => mine.includes(g)).map((g) => F.setDoc(F.doc(db, "groups", g, "live", uidNow()), body, { merge: true })));
  }

  /* chat: each group's latest messages stay live; older ones load when you scroll back */
  const CHAT_LIVE = 40, CHAT_PAGE = 40;
  // chat needs the newer vendor/firebase.js; with the older file, chat stays hidden and everything else works
  const chatReady = ["query", "orderBy", "limitToLast", "endBefore"].every((k) => typeof F[k] === "function");
  const chatSubs = new Map();
  state.chat = new Map();
  const chatCol = (gid) => F.collection(db, "groups", gid, "chat");
  const chatDoc = (d) => ({ ...d.data(), id: d.id, pending: !!(d.metadata && d.metadata.hasPendingWrites) });
  function watchChat(gid) {
    if (!chatReady || chatSubs.has(gid)) return;
    const box = { msgs: [], older: [], done: false, loaded: false };
    state.chat.set(gid, box);
    chatSubs.set(gid, F.onSnapshot(F.query(chatCol(gid), F.orderBy("ct"), F.limitToLast(CHAT_LIVE)), { includeMetadataChanges: true }, (snap) => {
      const before = box.msgs;
      const next = snap.docs.map(chatDoc);
      const ids = new Set(next.map((m) => m.id)), oldest = next.length ? next[0].ct : Infinity;
      // messages pushed out of a full live window by newer ones move to the older list;
      // anything else that disappears was deleted
      const dropped = next.length < CHAT_LIVE ? [] : before.filter((m) => !ids.has(m.id) && m.ct < oldest && !m.pending);
      if (dropped.length) box.older = [...box.older.filter((m) => !ids.has(m.id)), ...dropped].sort((a, b) => a.ct - b.ct);
      const known = new Set(before.map((m) => m.id));
      const fresh = box.loaded ? next.filter((m) => !known.has(m.id)) : [];
      box.msgs = next;
      box.loaded = true;
      if (!(snap.metadata && snap.metadata.fromCache)) box.synced = true;
      if (next.length < CHAT_LIVE && !box.older.length) box.done = true;
      emit("chat", { gid, fresh });
    }, () => {}));
  }
  function unwatchChat(gid) {
    const f = chatSubs.get(gid);
    if (f) f();
    chatSubs.delete(gid);
    state.chat.delete(gid);
  }
  async function loadEarlier(gid) {
    const box = state.chat.get(gid);
    if (!box || box.done) return 0;
    const first = box.older[0] || box.msgs[0];
    if (!first) { box.done = true; return 0; }
    const snap = await getDocsSmart(F.query(chatCol(gid), F.orderBy("ct"), F.endBefore(first.ct), F.limitToLast(CHAT_PAGE)));
    const got = snap.docs.map(chatDoc);
    const have = new Set([...box.older, ...box.msgs].map((m) => m.id));
    box.older = [...got.filter((m) => !have.has(m.id)), ...box.older];
    if (got.length < CHAT_PAGE) box.done = true;
    emit("chat", { gid, fresh: [] });
    return got.length;
  }
  // writes queue up with no signal and go out when it comes back
  function sendChat(gid, { text, spot }) {
    const ref = F.doc(chatCol(gid));
    const data = { uid: uidNow(), name: myName(), text: String(text || "").slice(0, 1000), ct: Date.now(), at: F.serverTimestamp() };
    if (spot) data.spot = { lat: +(+spot.lat).toFixed(6), lng: +(+spot.lng).toFixed(6), ...(spot.acc ? { acc: Math.round(spot.acc) } : {}), ...(spot.label ? { label: String(spot.label).slice(0, 80) } : {}) };
    return F.setDoc(ref, data);
  }
  function deleteChat(gid, id) {
    const box = state.chat.get(gid);
    if (box) {
      box.older = box.older.filter((m) => m.id !== id);
      box.msgs = box.msgs.filter((m) => m.id !== id);
      emit("chat", { gid, fresh: [] });
    }
    return F.deleteDoc(F.doc(db, "groups", gid, "chat", id));
  }
  // Background check for new messages through native networking (the Android and iPhone
  // apps, while GPS runs with the screen off). since: { groupId: newest time already seen }
  async function pollChatNative(since) {
    const token = await nativeToken();
    const out = [];
    const val = (v) => (!v ? null : "stringValue" in v ? v.stringValue : "integerValue" in v ? Number(v.integerValue) : "doubleValue" in v ? v.doubleValue
      : "mapValue" in v ? Object.fromEntries(Object.entries(v.mapValue.fields || {}).map(([k, x]) => [k, val(x)])) : null);
    for (const gid of state.groups.keys()) {
      const res = await NativeHttp.request({
        url: `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(cfg.projectId)}/databases/(default)/documents/groups/${gid}:runQuery`,
        method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        data: { structuredQuery: { from: [{ collectionId: "chat" }], where: { fieldFilter: { field: { fieldPath: "ct" }, op: "GREATER_THAN", value: { integerValue: String(Math.round(since[gid] || 0)) } } },
          orderBy: [{ field: { fieldPath: "ct" }, direction: "ASCENDING" }], limit: 10 } },
      });
      if (res.status !== 200) continue;
      const rows = typeof res.data === "string" ? JSON.parse(res.data) : res.data;
      for (const r of Array.isArray(rows) ? rows : []) {
        if (!r.document) continue;
        const m = Object.fromEntries(Object.entries(r.document.fields || {}).map(([k, v]) => [k, val(v)]));
        out.push({ ...m, id: r.document.name.split("/").pop(), gid });
      }
    }
    return out;
  }

  /* pins: shared ones live in the pool, private ones under your account */
  const refFor = (p) => (p.src === "pool" ? F.doc(db, "pool", p.id) : p.src === "group" ? F.doc(db, "groups", p.gid, "pins", p.id) : F.doc(db, "users", uidNow(), "pins", p.id));
  const mediaFor = (p) => F.doc(refFor(p), "media", "photo");
  async function getPhotoData(p) {
    try { const s = await getDocSmart(mediaFor(p)); return s.exists() ? s.data().data : null; } catch (e) { return null; }
  }
  async function getPhoto(pin) {
    const data = await getPhotoData(pin);
    return data ? (await fetch(data)).blob() : null;
  }
  const LISTS = { pool: "poolPins", mine: "myPins", group: "groupPins" };
  function optimistic(pin, removed) {
    if (removed && LISTS[removed.src]) {
      state[LISTS[removed.src]] = state[LISTS[removed.src]].filter((p) => !(p.id === removed.id && (removed.src !== "group" || p.gid === removed.gid)));
      if (removed.src === "group" && legacyPins.has(removed.gid)) legacyPins.set(removed.gid, legacyPins.get(removed.gid).filter((p) => p.id !== removed.id));
    }
    if (pin && LISTS[pin.src]) state[LISTS[pin.src]] = [...state[LISTS[pin.src]].filter((p) => p.id !== pin.id), pin];
    emit("pins");
  }
  // Shared pins go to the pool. Before you're in any group they wait in your account,
  // marked to share, and move over once you join one.
  // photo: undefined keeps the current one, null removes it, a Blob replaces it
  async function savePin(pin, photo, prev) {
    const src = pin.private ? "mine" : state.poolOk ? "pool" : "mine";
    const { src: _s, gid: _g, ...rest } = pin;
    const data = { ...rest, private: !!pin.private, shared: src === "pool", ownerUid: pin.ownerUid || uidNow(), ownerName: pin.ownerName || myName() };
    const dest = { id: pin.id, src };
    const writes = [F.setDoc(refFor(dest), data)];
    let carried;
    const moved = prev && prev.src && (prev.src !== src || prev.src === "group");
    if (moved) {
      if (photo === undefined) carried = await getPhotoData(prev);
      writes.push(F.deleteDoc(mediaFor(prev)).catch(() => {}), F.deleteDoc(refFor(prev)));
    }
    if (photo === null) writes.push(F.deleteDoc(mediaFor(dest)));
    else if (photo) writes.push(F.setDoc(mediaFor(dest), { data: await blobToDataURL(await shrinkImage(photo, 800, 0.62)) }));
    else if (carried) writes.push(F.setDoc(mediaFor(dest), { data: carried }));
    Promise.all(writes).catch((e) => toast(`Couldn’t sync that pin: ${e.message}`, 4000));
    const saved = { ...data, src };
    optimistic(saved, moved ? prev : null);
    return saved;
  }
  function deletePin(pin) {
    F.deleteDoc(mediaFor(pin)).catch(() => {});
    F.deleteDoc(refFor(pin)).catch((e) => toast(`Couldn’t delete that pin: ${e.message}`, 4000));
    optimistic(null, pin);
  }

  /* tracks: a light summary document plus a separate one holding the points */
  async function listTracks() {
    const snap = await getDocsSmart(F.collection(db, "users", uidNow(), "tracks"));
    return snap.docs.map((d) => ({ ...d.data(), id: d.id, src: "cloud" }));
  }
  async function getTrack(id) {
    const [m, p] = await Promise.all([getDocSmart(F.doc(db, "users", uidNow(), "tracks", id)), getDocSmart(F.doc(db, "users", uidNow(), "trackpts", id)).catch(() => null)]);
    if (!m.exists()) return null;
    return { ...m.data(), id, src: "cloud", points: p && p.exists() ? JSON.parse(p.data().pts || "[]") : [] };
  }
  function saveTrack(t) {
    let pts = t.points || [], json = JSON.stringify(pts);
    while (json.length > 900000 && pts.length > 2) { pts = pts.filter((_, i) => i % 2 === 0 || i === pts.length - 1); json = JSON.stringify(pts); }
    return Promise.all([
      F.setDoc(F.doc(db, "users", uidNow(), "tracks", t.id), { name: t.name, start: t.start, end: t.end || null, dist: t.dist || 0, n: pts.length }),
      F.setDoc(F.doc(db, "users", uidNow(), "trackpts", t.id), { pts: json }),
    ]);
  }
  const renameTrack = (id, name) => F.updateDoc(F.doc(db, "users", uidNow(), "tracks", id), { name });
  const deleteTrack = (id) => Promise.all([F.deleteDoc(F.doc(db, "users", uidNow(), "tracks", id)), F.deleteDoc(F.doc(db, "users", uidNow(), "trackpts", id))]);

  async function rename(name) {
    const uid = uidNow();
    await F.updateProfile(auth.currentUser, { displayName: name }).catch(() => {});
    await F.setDoc(F.doc(db, "users", uid), { name, email: state.user.email || "" }, { merge: true });
    if (state.profile) state.profile.name = name;
    for (const gid of state.groups.keys()) {
      await F.updateDoc(F.doc(db, "groups", gid), { [`names.${uid}`]: name }).catch(() => {});
      const snap = await getDocsSmart(F.collection(db, "groups", gid, "pins")).catch(() => null);
      for (const d of snap ? snap.docs : []) if (d.data().ownerUid === uid) F.updateDoc(d.ref, { ownerName: name }).catch(() => {});
    }
    for (const p of state.myPins) F.updateDoc(refFor(p), { ownerName: name }).catch(() => {});
    for (const p of state.poolPins) if (p.ownerUid === uid) F.updateDoc(refFor(p), { ownerName: name }).catch(() => {});
    emit("auth");
  }
  async function deleteAccount(password) {
    const u = state.user, uid = u.uid;
    await F.reauthenticateWithCredential(u, F.EmailAuthProvider.credential(u.email, password));
    for (const gid of [...state.groups.keys()]) {
      const snap = await F.getDocs(F.collection(db, "groups", gid, "pins")).catch(() => null);
      for (const d of snap ? snap.docs : []) {
        if (d.data().ownerUid !== uid) continue;
        await F.deleteDoc(F.doc(d.ref, "media", "photo")).catch(() => {});
        await F.deleteDoc(d.ref).catch(() => {});
      }
      await leaveGroup(gid).catch(() => {});
    }
    const mineShared = await F.getDocs(F.query(F.collection(db, "pool"), F.where("ownerUid", "==", uid))).catch(() => null);
    for (const d of mineShared ? mineShared.docs : []) {
      await F.deleteDoc(F.doc(d.ref, "media", "photo")).catch(() => {});
      await F.deleteDoc(d.ref).catch(() => {});
    }
    for (const name of ["pins", "tracks", "trackpts"]) {
      const snap = await F.getDocs(F.collection(db, "users", uid, name));
      for (const d of snap.docs) {
        if (name === "pins") await F.deleteDoc(F.doc(d.ref, "media", "photo")).catch(() => {});
        await F.deleteDoc(d.ref);
      }
    }
    await F.deleteDoc(F.doc(db, "users", uid));
    await F.deleteUser(u);
  }

  return {
    state, init, on: (h) => handlers.add(h), signedIn: () => !!state.user, myName, uid: uidNow, cleanCode,
    activeId: () => activeId, groupIds: () => (state.profile ? idsOf(state.profile) : null), switchGroup, restoreGroup, primeToken,
    signUp, signIn, signOut, resetPassword, createGroup, joinGroup, leaveGroup, removeMember, setLocked,
    sendLive, stopLive, savePin, deletePin, getPhoto, optimistic, listTracks, getTrack, saveTrack, renameTrack, deleteTrack, deleteAccount, rename,
    sendChat, deleteChat, loadEarlier, pollChatNative, chatReady, isFounder,
  };
})();

const AUTH_ERRORS = {
  "auth/invalid-credential": "That email and password don’t match.",
  "auth/wrong-password": "That email and password don’t match.",
  "auth/user-not-found": "That email and password don’t match.",
  "auth/invalid-login-credentials": "That email and password don’t match.",
  "auth/email-already-in-use": "An account with that email already exists. Sign in instead.",
  "auth/weak-password": "Use a password with at least 6 characters.",
  "auth/invalid-email": "That email address doesn’t look right.",
  "auth/missing-password": "Enter your password.",
  "auth/network-request-failed": "No connection. Try again when you have signal.",
  "auth/too-many-requests": "Too many tries. Wait a minute and try again.",
  "auth/requires-recent-login": "For safety, sign out and back in, then try again.",
  "permission-denied": "You don’t have access to that. Ask the group owner.",
};
const friendlyError = (e) => AUTH_ERRORS[e && e.code] || (e && e.message) || "Something went wrong.";

/* ================= pins ================= */
const ICON = {
  plus: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>`,
};
const PIN_TYPES = {
  stand: { label: "Stand", color: "#E2580F", icon: '<path d="M5 1.5v13M11 1.5v13M5 4.5h6M5 8h6M5 11.5h6"/>' },
  blind: { label: "Ground blind", color: "#8A6A3B", icon: '<path d="M1.5 14L8 2.5 14.5 14z"/><path d="M6.3 14L8 10.5 9.7 14"/>' },
  camera: { label: "Trail camera", color: "#46698C", icon: '<rect x="1.5" y="4.5" width="13" height="9" rx="2"/><circle cx="8" cy="9" r="2.4"/><path d="M5.5 4.5l1-2h3l1 2"/>' },
  rub: { label: "Rub", color: "#A7713F", icon: '<path d="M6 15V1M10 15V1"/><path d="M6 6.5l4-2M6 10.5l4-2"/>' },
  scrape: { label: "Scrape", color: "#6E4C2E", icon: '<ellipse cx="8" cy="11" rx="6.5" ry="3"/><path d="M8 1.5v6M5 4l3 2 3-2"/>' },
  bed: { label: "Bedding", color: "#4B7537", icon: '<ellipse cx="8" cy="8.5" rx="6.5" ry="4.5"/><ellipse cx="8" cy="8.5" rx="2.6" ry="1.6"/>' },
  sign: { label: "Tracks or sign", color: "#66722F", icon: '<path d="M4 2.5c-1.2 2-1.2 4.2.4 5.2s2.1-1 1.6-3.1S5 1.6 4 2.5zM11 8c-1.2 2-1.2 4.2.4 5.2s2.1-1 1.6-3.1S12 7.1 11 8z"/>' },
  food: { label: "Food or mast", color: "#B98A12", icon: '<path d="M2.5 7h11"/><path d="M3.5 7a4.5 4 0 0 1 9 0"/><path d="M4.5 7c0 3.3 1.6 6.3 3.5 7.5 1.9-1.2 3.5-4.2 3.5-7.5"/>' },
  water: { label: "Water", color: "#2A73AE", icon: '<path d="M8 1.5c2.7 3.7 4.7 6.4 4.7 8.6a4.7 4.7 0 0 1-9.4 0c0-2.2 2-4.9 4.7-8.6z"/>' },
  parking: { label: "Parking or access", color: "#56616B", icon: '<path d="M5 14.5V1.5h4.2a3.6 3.6 0 0 1 0 7.2H5"/>' },
  harvest: { label: "Harvest", color: "#AE2A1E", icon: '<path d="M8 15V8.5M8 8.5L3.5 2M8 8.5L12.5 2M5.2 4.6H2.5M10.8 4.6h2.7M5.9 6.4L4.6 9M10.1 6.4l1.3 2.6"/>' },
  note: { label: "Note", color: "#2F3B40", icon: '<path d="M3.5 4.5h9M3.5 8h9M3.5 11.5h5.5"/>' },
};
const WIND_TYPES = ["stand", "blind"];
// what a pin is for; a pin can have several, and the pins list and map can show one at a time
const GAMES = { deer: "Deer", turkey: "Turkey", bear: "Bear", pheasant: "Pheasant", grouse: "Grouse", woodcock: "Woodcock",
  waterfowl: "Waterfowl", rabbit: "Rabbit & hare", squirrel: "Squirrel", coyote: "Coyote & fox" };
const pinGames = (p) => (Array.isArray(p.game) ? p.game.filter((g) => GAMES[g]) : []);
const gameText = (p) => pinGames(p).map((g) => GAMES[g]).join(", ");
const pinShown = (p) => !prefs.pinGame || pinGames(p).includes(prefs.pinGame);
let localPins = [];
let pins = [];
const pinMarkers = new Map();
const pinSigs = new Map();
let openPinId = null;

const MATE_COLORS = ["#2E7DD1", "#8E44AD", "#16A085", "#C0392B", "#B8860B", "#34495E", "#D63384", "#27AE60"];
const mateColor = (id) => {
  // members get colors in the order they joined, so a small group never repeats one
  const members = (Cloud.state.group && Cloud.state.group.members) || [];
  const i = members.indexOf(id);
  if (i >= 0) return MATE_COLORS[i % MATE_COLORS.length];
  let h = 0; for (const c of String(id)) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return MATE_COLORS[h % MATE_COLORS.length];
};
const initials = (n) => String(n || "?").trim().split(/\s+/).slice(0, 2).map((w) => w[0]).join("").toUpperCase() || "?";
const firstName = (n) => String(n || "").trim().split(/\s+/)[0] || "Hunter";
const isShared = (p) => p.src === "pool" || p.src === "group";
const isOthers = (p) => isShared(p) && p.ownerUid && p.ownerUid !== Cloud.uid();
// your own pins, and (for the Greylock admin) anyone's shared pin; older in-group pins only by their maker
function canEdit(p) {
  if (!p || !isShared(p)) return true;
  const uid = Cloud.uid();
  return !!uid && (p.ownerUid === uid || (p.src === "pool" && Cloud.isFounder()));
}

const typeIcon = (t) => `<span class="ti" style="background:${t.color}"><svg viewBox="0 0 16 16" fill="none" stroke="#fff" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${t.icon}</svg></span>`;
function pinIcon(typeOrPin) {
  const pin = typeof typeOrPin === "string" ? null : typeOrPin;
  const t = PIN_TYPES[pin ? pin.type : typeOrPin] || PIN_TYPES.note;
  const badge = pin && isOthers(pin)
    ? `<circle cx="28" cy="7" r="7" fill="${mateColor(pin.ownerUid)}" stroke="#fff" stroke-width="1.6"/><text x="28" y="10.2" text-anchor="middle" font-size="8.5" font-weight="700" font-family="Barlow SC, sans-serif" fill="#fff">${esc(initials(pin.ownerName)[0])}</text>`
    : "";
  return L.divIcon({
    className: "pin-icon",
    html: `<svg width="36" height="44" viewBox="0 0 36 44" aria-hidden="true"><path d="M17 42.5s14-14.4 14-25.2A14 14 0 0 0 3 17.3C3 28.1 17 42.5 17 42.5z" fill="${t.color}" stroke="#fff" stroke-width="2.4"/><g transform="translate(8.6 8.8) scale(1.05)" fill="none" stroke="#fff" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">${t.icon}</g>${badge}</svg>`,
    iconSize: [36, 44], iconAnchor: [17, 42],
  });
}
const pinSig = (p) => `${p.lat},${p.lng},${p.type},${p.src},${p.ownerUid || ""},${Cloud.uid() || ""}`;
function addPinMarker(pin) {
  const m = L.marker([pin.lat, pin.lng], { icon: pinIcon(pin), title: pinName(pin), riseOnHover: true });
  m.on("click", () => { if (!measureTap(m.getLatLng())) showPin(pin.id); });
  m.on("drag", () => {
    if (editing && editing.pin.id === pin.id) {
      const ll = m.getLatLng();
      editing.pin.lat = ll.lat; editing.pin.lng = ll.lng;
      const c = $("#editCoords"); if (c) c.textContent = fmtCoord(editing.pin);
    }
  });
  m.addTo(map);
  pinMarkers.set(pin.id, m);
  pinSigs.set(pin.id, pinSig(pin));
}
function refreshPins() {
  const byId = new Map();
  for (const p of [...localPins, ...Cloud.state.groupPins, ...Cloud.state.myPins, ...Cloud.state.poolPins]) byId.set(p.id, p);
  pins = [...byId.values()];
  const busy = editing && !editing.isNew ? editing.pin.id : null;
  // with a game picked, other pins leave the map (the one being edited stays)
  for (const p of pins) if (!pinShown(p) && p.id !== busy) byId.delete(p.id);
  for (const p of pins) {
    if (p.id === busy || !byId.has(p.id)) continue;
    const m = pinMarkers.get(p.id);
    if (!m) { addPinMarker(p); continue; }
    const sig = pinSig(p);
    if (pinSigs.get(p.id) !== sig) { m.setLatLng([p.lat, p.lng]).setIcon(pinIcon(p)); pinSigs.set(p.id, sig); }
  }
  for (const [id, m] of pinMarkers) {
    if (!byId.has(id) && id !== busy) { map.removeLayer(m); pinMarkers.delete(id); pinSigs.delete(id); }
  }
  if (sheetKind === "pins") renderPins();
  renderChipsThrottled();
}
async function loadPins() {
  localPins = ((await DB.all("pins")) || []).map((p) => ({ ...p, src: "local" }));
  refreshPins();
}
const pinName = (p) => p.name || PIN_TYPES[p.type]?.label || "Pin";
const pinWho = (p) => (isShared(p) ? (p.ownerUid === Cloud.uid() ? "Shared by you" : `Shared by ${firstName(p.ownerName)}`)
  : p.src === "mine" ? (p.private === false ? "Shared once you join a group" : "Private") : Cloud.signedIn() ? "On this phone only" : "");
async function pinPhoto(pin) {
  if (pin.src === "local") return DB.get("photos", pin.id).catch(() => null);
  return Cloud.getPhoto(pin).catch(() => null);
}

function renderPins(open) {
  const loc = here();
  const filter = renderPins.filter || "all";
  const game = prefs.pinGame || "";
  const inGame = pins.filter(pinShown);
  const types = [...new Set(inGame.map((p) => p.type))];
  const list = inGame.filter((p) => filter === "all" || (filter === "mine" ? !isOthers(p) : filter === "others" ? isOthers(p) : p.type === filter))
    .map((p) => ({ p, d: distM(loc, p) }))
    .sort((a, b) => a.d - b.d);
  const inGroup = Cloud.signedIn() && pins.some(isOthers);
  const gamesUsed = Object.keys(GAMES).filter((g) => pins.some((p) => pinGames(p).includes(g)));
  let html = `<div class="sec"><div class="actions" style="margin-top:0">
      <button class="btn primary" data-act="drop-pin">${ICON.plus} Pin at crosshair</button>
      ${me ? `<button class="btn" data-act="pin-me">Pin my location</button>` : ""}
    </div></div>`;
  if (pins.length) {
    const chip = (key, label) => `<button class="${filter === key ? "on" : ""}" data-act="pin-filter" data-type="${key}">${esc(label)}</button>`;
    const gchip = (key, label) => `<button class="${game === key ? "on" : ""}" aria-pressed="${game === key}" data-act="pin-game-filter" data-game="${key}">${esc(label)}</button>`;
    if (gamesUsed.length || game) {
      html += `<div class="filters" role="group" aria-label="Show pins for">${gchip("", "Any game")}${[...new Set([...gamesUsed, ...(game ? [game] : [])])].map((g) => gchip(g, `${GAMES[g]} ${pins.filter((p) => pinGames(p).includes(g)).length}`)).join("")}</div>`;
    }
    html += `<div class="filters" role="group" aria-label="Filter pins">${chip("all", `All ${inGame.length}`)}${inGroup ? chip("mine", "Mine") + chip("others", "Others’") : ""}${types.map((t) => chip(t, PIN_TYPES[t]?.label || t)).join("")}</div>`;
    if (game) html += `<p class="note" style="margin-top:0">Showing ${esc(GAMES[game])} pins here and on the map. ${pins.length - inGame.length} other pin${pins.length - inGame.length === 1 ? " is" : "s are"} hidden; pins with no game label are hidden too.</p>`;
    html += `<ul class="list">${list.map(({ p, d }) => `<li><button class="item" data-act="open-pin" data-id="${p.id}">${typeIcon(PIN_TYPES[p.type] || PIN_TYPES.note)}<span class="meta"><b>${esc(pinName(p))}</b><small>${esc([PIN_TYPES[p.type]?.label, gameText(p), inGroup ? pinWho(p) : ""].filter(Boolean).join(", "))}${p.notes ? " – " + esc(p.notes.slice(0, 50)) : ""}</small></span><span class="end">${fmtDist(d)}<br><small class="muted">${dir16(bearingDeg(loc, p))}</small></span></button></li>`).join("")}</ul>`;
    html += `<p class="note">Sorted by distance from ${loc.gps ? "you" : "the map center"}.</p>`;
  } else {
    html += `<p class="empty">No pins yet. Move the crosshair to a stand, camera or scrape and tap “Pin at crosshair”.</p>`;
  }
  if (open || sheetKind !== "pins") openSheet("Pins", html, { kind: "pins", tall: true });
  else $("#sheetBody").innerHTML = html;
}

async function showPin(id) {
  const pin = pins.find((p) => p.id === id);
  if (!pin) return;
  openPinId = id;
  const t = PIN_TYPES[pin.type] || PIN_TYPES.note;
  const from = me ? `${fmtDist(distM(me, pin))} ${dir16(bearingDeg(me, pin))} of you` : "";
  const winds = WIND_TYPES.includes(pin.type) && pin.winds && pin.winds.length ? pin.winds.join(", ") : "";
  const who = pinWho(pin);
  const html = `<div class="sec"><div class="row">${typeIcon(t)}<div class="grow"><div class="owner" style="margin:0">${esc(pinName(pin))}</div><div class="muted small">${esc(t.label)}, added ${fmtShort(new Date(pin.created))}${who ? `. ${esc(who)}` : ""}</div></div></div>
    ${pin.notes ? `<p style="white-space:pre-wrap;margin:12px 0 0">${esc(pin.notes)}</p>` : ""}
    <div id="pinPhotoBox"></div>
    </div>
    ${pin.src === "group" && isOthers(pin) ? `<p class="note">${esc(firstName(pin.ownerName))}’s app hasn’t updated yet. This pin joins the shared pins when it does.</p>` : ""}
    <div class="sec"><dl class="kv">
      ${gameText(pin) ? `<dt>Game</dt><dd>${esc(gameText(pin))}</dd>` : ""}
      ${winds ? `<dt>Good winds</dt><dd>${esc(winds)}</dd>` : ""}
      ${from ? `<dt>Distance</dt><dd>${from}</dd>` : ""}
      <dt>Zone</dt><dd>${zoneAt(pin) ? "WMZ " + esc(zoneAt(pin)) : "–"}</dd>
      <dt>Coordinates</dt><dd><button class="btn" style="min-height:36px;padding:0 10px" data-act="copy" data-text="${fmtCoord(pin)}">${fmtCoord(pin)}</button></dd>
    </dl>
    <div class="actions">
      <button class="btn primary" data-act="guide-pin" data-id="${id}">Guide me here</button>
      ${canEdit(pin) ? `<button class="btn" data-act="edit-pin" data-id="${id}">Edit</button>` : ""}
      <a class="btn" href="https://www.google.com/maps/dir/?api=1&destination=${pin.lat},${pin.lng}" target="_blank" rel="noopener">Directions</a>
    </div></div>`;
  openSheet(t.label, html, { kind: "pin" });
  if (coneOn) drawCone();
  const photo = await pinPhoto(pin);
  const box = $("#pinPhotoBox");
  if (photo && box && openPinId === id) box.innerHTML = `<img class="photo" alt="Photo for ${esc(pinName(pin))}" src="${URL.createObjectURL(photo)}">`;
}

let editing = null;
function newPinAt(latlng, type = "stand") {
  const pin = { id: uid(), type, name: "", notes: "", winds: [], game: prefs.pinGame ? [prefs.pinGame] : [], private: false, lat: latlng.lat, lng: latlng.lng, created: Date.now(), updated: Date.now(), src: null };
  const m = L.marker([pin.lat, pin.lng], { icon: pinIcon(type), draggable: true, zIndexOffset: 900 }).addTo(map);
  m.on("drag", () => { const ll = m.getLatLng(); if (editing) { editing.pin.lat = ll.lat; editing.pin.lng = ll.lng; const c = $("#editCoords"); if (c) c.textContent = fmtCoord(editing.pin); } });
  editing = { pin, isNew: true, temp: m, photo: undefined };
  renderEditor();
}
function editPin(id) {
  const pin = pins.find((p) => p.id === id);
  if (!pin || !canEdit(pin)) return;
  const m = pinMarkers.get(id);
  if (m) m.dragging.enable();
  // pins saved before the shared pool: private ones stay private, shared ones stay shared
  const priv = pin.private !== undefined ? !!pin.private : pin.src === "mine" || pin.src === "local";
  editing = { pin: { ...pin, winds: [...(pin.winds || [])], game: pinGames(pin), private: priv }, isNew: false, orig: { lat: pin.lat, lng: pin.lng }, photo: undefined };
  renderEditor();
}
async function renderEditor() {
  const e = editing;
  const p = e.pin;
  const existingPhoto = e.photo !== undefined ? e.photo : e.isNew ? null : await pinPhoto(p);
  const mineToShare = Cloud.signedIn() && (e.isNew || !p.ownerUid || p.ownerUid === Cloud.uid());
  const noGroup = Cloud.signedIn() && !Cloud.state.poolOk;
  const html = `<div class="sec">
    <div class="types" role="radiogroup" aria-label="Pin type">${Object.entries(PIN_TYPES).map(([k, t]) => `<button role="radio" aria-checked="${p.type === k}" class="${p.type === k ? "on" : ""}" data-act="pin-type" data-type="${k}">${typeIcon(t)}${esc(t.label)}</button>`).join("")}</div>
    <label class="f">Game</label>
    <div class="chipset" role="group" aria-label="Game this pin is for">${Object.entries(GAMES).map(([k, label]) => `<button aria-pressed="${pinGames(p).includes(k)}" class="${pinGames(p).includes(k) ? "on" : ""}" data-act="pin-game" data-game="${k}">${esc(label)}</button>`).join("")}</div>
    <label class="f" for="pinName">Name</label>
    <input class="input" id="pinName" maxlength="60" placeholder="${esc((PIN_TYPES[p.type] || PIN_TYPES.note).label)}" value="${esc(p.name)}" autocomplete="off">
    <label class="f" for="pinNotes">Notes</label>
    <textarea class="input" id="pinNotes" placeholder="Height, access route, what you saw">${esc(p.notes)}</textarea>
    ${mineToShare ? `<button class="toggle" data-act="pin-private" aria-pressed="${!!p.private}"><span class="t-text">Private<small>${p.private ? "Only you see this pin" : noGroup ? "Shared once you join a group" : "Everyone in any of your groups sees this pin"}</small></span><span class="switch"></span></button>` : ""}
    ${WIND_TYPES.includes(p.type) ? `<label class="f">Winds this spot works in</label><div class="compass8" role="group" aria-label="Good winds">${DIRS8.map((d) => `<button aria-pressed="${p.winds.includes(d)}" class="${p.winds.includes(d) ? "on" : ""}" data-act="wind-toggle" data-dir="${d}">${d}</button>`).join("")}</div>` : ""}
    <label class="f">Photo</label>
    ${existingPhoto ? `<img class="photo" alt="Pin photo" src="${URL.createObjectURL(existingPhoto)}">` : ""}
    <div class="actions" style="margin-top:8px">
      <label class="btn">${existingPhoto ? "Replace photo" : "Add photo"}<input type="file" accept="image/*" id="pinPhoto" class="vh"></label>
      ${existingPhoto ? `<button class="btn danger" data-act="photo-remove">Remove photo</button>` : ""}
    </div>
    <p class="note">Drag the pin or tap the map to move it. <span id="editCoords">${fmtCoord(p)}</span></p>
    <div class="actions">
      <button class="btn primary" data-act="pin-save">Save pin</button>
      <button class="btn" data-act="close-sheet">Cancel</button>
      ${!e.isNew ? `<button class="btn danger" data-act="pin-delete">Delete</button>` : ""}
    </div></div>`;
  const wasEditor = sheetKind === "edit-pin";
  if (wasEditor) $("#sheetBody").innerHTML = html;
  else openSheet(e.isNew ? "New pin" : "Edit pin", html, { kind: "edit-pin", tall: true });
  $("#pinPhoto").addEventListener("change", async (ev) => {
    const f = ev.target.files && ev.target.files[0];
    if (!f) return;
    readEditorFields();
    try { editing.photo = await shrinkImage(f); } catch (err) { toast("That photo couldn’t be read"); }
    renderEditor();
  });
}
function readEditorFields() {
  if (!editing) return;
  const n = $("#pinName"), t = $("#pinNotes");
  if (n) editing.pin.name = n.value.trim();
  if (t) editing.pin.notes = t.value.trim();
}
function cancelEdit() {
  if (!editing) return;
  if (editing.isNew) map.removeLayer(editing.temp);
  else {
    const m = pinMarkers.get(editing.pin.id);
    if (m) { m.dragging.disable(); m.setLatLng([editing.orig.lat, editing.orig.lng]); }
  }
  editing = null;
}
async function savePin() {
  readEditorFields();
  const e = editing;
  let pin = { ...e.pin, updated: Date.now() };
  if (!WIND_TYPES.includes(pin.type)) pin.winds = [];
  const prevSrc = e.isNew ? null : pin.src;
  const prev = e.isNew ? null : pins.find((x) => x.id === pin.id) || pin;
  let photo = e.photo;
  if (Cloud.signedIn()) {
    if (prevSrc === "local") {
      // editing a phone-only pin while signed in moves it into your account
      if (photo === undefined) photo = (await DB.get("photos", pin.id).catch(() => null)) || undefined;
      await DB.del("pins", pin.id); await DB.del("photos", pin.id);
      localPins = localPins.filter((p) => p.id !== pin.id);
    }
    pin = await Cloud.savePin(pin, photo, prevSrc === "local" ? null : prev);
  } else {
    const { src, ...rest } = pin;
    await DB.put("pins", rest);
    if (photo === null) await DB.del("photos", pin.id);
    else if (photo) await DB.put("photos", photo, pin.id);
    pin = { ...rest, src: "local" };
    localPins = [...localPins.filter((p) => p.id !== pin.id), pin];
  }
  if (e.isNew) map.removeLayer(e.temp);
  else { const m = pinMarkers.get(pin.id); if (m) m.dragging.disable(); }
  editing = null;
  refreshPins();
  sheetKind = "pin-saved"; // skip the cancel cleanup
  toast("Pin saved");
  showPin(pin.id);
}
async function deletePin() {
  const pin = pins.find((p) => p.id === editing.pin.id) || editing.pin;
  if (!confirm(`Delete “${pinName(pin)}”?${isShared(pin) ? " It disappears for everyone." : ""}`)) return;
  if (pin.src === "local") {
    await DB.del("pins", pin.id); await DB.del("photos", pin.id);
    localPins = localPins.filter((p) => p.id !== pin.id);
  } else Cloud.deletePin(pin);
  editing = null;
  refreshPins();
  sheetKind = "pin-deleted";
  if (guide && guide.id === pin.id) stopGuide();
  toast("Pin deleted");
  renderPins(true);
}
async function shrinkImage(file, max = 1280, quality = 0.82) {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = url; });
    const s = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
    const c = document.createElement("canvas");
    c.width = Math.round(img.naturalWidth * s);
    c.height = Math.round(img.naturalHeight * s);
    c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
    return await new Promise((res) => c.toBlob(res, "image/jpeg", quality));
  } finally {
    URL.revokeObjectURL(url);
  }
}

/* ================= group: members, live locations ================= */
const share = { on: false, until: 0, lastSent: 0, lastPos: null, groups: [] };
try { Object.assign(share, JSON.parse(localStorage.getItem("greylock.share") || "{}")); } catch (e) { /* ignore */ }
if (!Array.isArray(share.groups)) share.groups = [];
const saveShare = () => { try { localStorage.setItem("greylock.share", JSON.stringify({ on: share.on, until: share.until, groups: share.groups })); } catch (e) { /* ignore */ } };
function shareStopTime() {
  const now = Date.now();
  const end = legalTimes(new Date(), here()).end.getTime() + 3600e3;
  return now < end ? end : now + 3 * 3600e3; // after dark, keep sharing three hours for the walk out
}
const groupName = (gid) => (Cloud.state.groups.get(gid) || {}).name || "your group";
// turn sharing on or off for one group (the active one by default)
function setSharing(on, gid = Cloud.activeId()) {
  if (!gid) { if (on) toast("Join a group first"); return; }
  if (on) {
    if (!share.groups.includes(gid)) share.groups.push(gid);
    if (!share.on) share.until = shareStopTime();
    share.on = true;
  } else {
    share.groups = share.groups.filter((g) => g !== gid);
    Cloud.stopLive([gid]).catch(() => {});
    if (!share.groups.length) { share.on = false; share.until = 0; }
  }
  share.lastSent = 0;
  saveShare();
  if (on) { if (me) maybeSendLive(true); else toast("Sharing starts once GPS finds you"); }
  renderChips();
  if (sheetKind === "group") renderGroup();
}
function stopAllSharing() {
  Cloud.stopLive(share.groups).catch(() => {});
  share.groups = []; share.on = false; share.until = 0;
  saveShare();
  renderChips();
  if (sheetKind === "group") renderGroup();
}
function maybeSendLive(force) {
  if (!share.on || !me || !share.groups.length) return;
  if (Date.now() > share.until) { stopAllSharing(); toast("Location sharing turned off for the day"); return; }
  const since = Date.now() - share.lastSent;
  const moved = share.lastPos ? distM(share.lastPos, me) : Infinity;
  if (force || since > 60000 || (since > 15000 && moved > 25)) {
    share.lastSent = Date.now();
    share.lastPos = { lat: me.lat, lng: me.lng };
    Cloud.sendLive(me, heading, share.groups).catch(() => {});
  }
}

const teamMarkers = new Map();
const liveAge = (l) => Date.now() - (l.ct || 0);
const ageText = (ms) => (ms < 90e3 ? "now" : ms < 3600e3 ? `${Math.round(ms / 60e3)}m` : `${Math.floor(ms / 3600e3)}h`);
const activeMates = () => Cloud.state.live.filter((l) => l.sharing && l.uid !== Cloud.uid() && l.lat != null && liveAge(l) < 3 * 3600e3);
function mateIcon(l) {
  const stale = liveAge(l) > 10 * 60e3;
  return L.divIcon({
    className: "",
    html: `<div class="mate${stale ? " stale" : ""}"><span style="background:${mateColor(l.uid)}">${esc(initials(l.name))}</span><b>${esc(firstName(l.name))} ${ageText(liveAge(l))}</b></div>`,
    iconSize: [34, 34], iconAnchor: [17, 17],
  });
}
function renderTeam() {
  const live = activeMates();
  const seen = new Set();
  for (const l of live) {
    seen.add(l.uid);
    let m = teamMarkers.get(l.uid);
    if (!m) {
      m = L.marker([l.lat, l.lng], { icon: mateIcon(l), zIndexOffset: 800, keyboard: false });
      m.on("click", () => { if (!measureTap(m.getLatLng())) showMate(l.uid); });
      m.addTo(map);
      teamMarkers.set(l.uid, m);
    } else m.setLatLng([l.lat, l.lng]).setIcon(mateIcon(l));
    if (guide && guide.uid === l.uid) { guide.lat = l.lat; guide.lng = l.lng; updateGuide(); }
  }
  for (const [id, m] of teamMarkers) if (!seen.has(id)) { map.removeLayer(m); teamMarkers.delete(id); }
  const btn = $("#btnGroup");
  if (btn) btn.dataset.count = live.length ? String(live.length) : "";
  if (sheetKind === "group") renderGroup();
  if (sheetKind === "mate" && showMate.uid) showMate(showMate.uid, true);
}
function showMate(mateUid, refresh) {
  const l = Cloud.state.live.find((x) => x.uid === mateUid);
  if (!l) return;
  showMate.uid = mateUid;
  const from = me ? `${fmtDist(distM(me, l))} ${dir16(bearingDeg(me, l))} of you` : "";
  const html = `<div class="sec"><div class="row"><span class="ti" style="background:${mateColor(l.uid)};width:44px;height:44px;border-radius:50%;display:grid;place-items:center;color:#fff;font:700 18px var(--font-data)">${esc(initials(l.name))}</span>
      <div class="grow"><div class="owner" style="margin:0">${esc(l.name || "Hunter")}</div><div class="muted small">${l.sharing ? `Updated ${ageText(liveAge(l)) === "now" ? "just now" : ageText(liveAge(l)) + " ago"}` : "Stopped sharing"}</div></div></div>
    <dl class="kv">${from ? `<dt>Distance</dt><dd>${from}</dd>` : ""}<dt>GPS accuracy</dt><dd>${l.acc ? `about ${Math.round(l.acc * 1.09361)} yd` : "–"}</dd></dl>
    <div class="actions"><button class="btn primary" data-act="guide-mate" data-uid="${l.uid}">Guide me to ${esc(firstName(l.name))}</button></div>
    <p class="note">Their dot only updates while Greylock is open on their phone.</p></div>`;
  if (refresh && sheetKind === "mate") $("#sheetBody").innerHTML = html;
  else openSheet(firstName(l.name), html, { kind: "mate" });
}

async function moveLocalToAccount() {
  let n = 0, m = 0;
  for (const p of [...localPins]) {
    const photo = await DB.get("photos", p.id).catch(() => null);
    await Cloud.savePin({ ...p, private: true, src: null }, photo || undefined, null);
    await DB.del("pins", p.id); await DB.del("photos", p.id);
    n++;
  }
  localPins = [];
  for (const t of (await DB.all("tracks")) || []) {
    if (rec && t.id === rec.id) continue;
    Cloud.saveTrack(t).catch(() => {});
    await DB.del("tracks", t.id);
    m++;
  }
  refreshPins();
  toast(`Moved ${n} pin${n === 1 ? "" : "s"} and ${m} track${m === 1 ? "" : "s"} to your account`);
  renderGroup();
}

function renderGroup(open) {
  const s = Cloud.state;
  let html = "";
  if (!s.enabled) {
    html = `<div class="sec"><p style="margin-top:0">Accounts and group sharing aren’t set up yet.</p><p class="note">Add your Firebase settings to <b>firebase-config.js</b> as described in the README, upload it, and reopen the app.</p></div>`;
  } else if (!s.ready) {
    html = `<div class="sec"><p class="muted">Connecting…</p></div>`;
  } else if (!s.user) {
    const mode = renderGroup.mode || "signin";
    html = `<div class="sec"><img class="brand" src="icons/logo.webp" alt="Greylock Map App"><p class="note" style="margin-top:0;text-align:center">Sign in to share pins with your hunting buddies, chat, and see where everyone is while you hunt.</p>
      <div class="seg" role="group" aria-label="Sign in or create account"><button class="${mode === "signin" ? "on" : ""}" data-act="auth-mode" data-mode="signin">Sign in</button><button class="${mode === "signup" ? "on" : ""}" data-act="auth-mode" data-mode="signup">Create account</button></div>
      ${mode === "signup" ? `<label class="f" for="authName">Your name, as your group sees it</label><input class="input" id="authName" autocomplete="name" maxlength="40">` : ""}
      <label class="f" for="authEmail">Email</label><input class="input" id="authEmail" type="email" autocomplete="email" inputmode="email">
      <label class="f" for="authPw">Password</label><input class="input" id="authPw" type="password" autocomplete="${mode === "signup" ? "new-password" : "current-password"}" minlength="6">
      <div class="warn" id="authErr" hidden></div>
      <div class="actions"><button class="btn primary" data-act="auth-submit">${mode === "signup" ? "Create account" : "Sign in"}</button>${mode === "signin" ? `<button class="btn" data-act="auth-reset">Forgot password</button>` : ""}</div></div>`;
  } else {
    const me_ = s.user, g = s.group;
    if (renderGroup.editName) {
      html += `<div class="sec"><label class="f" for="nameInput" style="margin-top:0">Your name, as your group sees it</label>
        <div class="row"><input class="input grow" id="nameInput" maxlength="40" autocomplete="name" value="${esc(Cloud.myName() === "Hunter" ? "" : Cloud.myName())}"><button class="btn primary" data-act="name-save">Save</button></div>
        <div class="actions" style="margin-top:6px"><button class="btn" data-act="name-cancel">Cancel</button></div><div class="warn" id="nameErr" hidden></div></div>`;
    } else {
      html += `<div class="sec"><div class="row"><div class="grow"><p style="margin:0">Signed in as <b>${esc(Cloud.myName())}</b></p><p class="note" style="margin-top:2px">${esc(me_.email || "")}</p></div><button class="btn" data-act="name-edit" aria-label="Change your name">Change name</button></div></div>`;
    }
    const canStart = s.groups.size > 0 || Cloud.isFounder() || s.founder === null;
    const joinCreate = (first) => `<div class="sec"><h3>${first ? "Join your group" : "Join another group"}</h3><p class="note" style="margin-top:0">Enter the invite code someone sent you.</p>
        <div class="row"><input class="input grow" id="joinCode" placeholder="ABCD-1234" autocapitalize="characters" autocomplete="off" maxlength="9" style="text-transform:uppercase;font-family:var(--font-data);font-size:20px;letter-spacing:.08em"><button class="btn primary" data-act="group-join">Join</button></div></div>
        ${canStart ? `<div class="sec"><h3>${first ? "Or start a new group" : "Start another group"}</h3><div class="row"><input class="input grow" id="groupName" placeholder="Group name" maxlength="40"><button class="btn" data-act="group-create">Create</button></div></div>`
          : `<p class="note">To keep the shared pins private, new groups can only be started by someone already in one. Ask a member for an invite code.</p>`}
        <div class="warn" id="groupErr" hidden></div>`;
    const myGroups = [...s.groups.values()].sort((x, y) => (x.name || "").localeCompare(y.name || ""));
    const past = Object.entries((s.profile && s.profile.pastGroups) || {}).filter(([code]) => !s.groups.has(code)).sort((a, b) => (b[1].at || 0) - (a[1].at || 0)).slice(0, 5);
    const pastHtml = past.length ? `<div class="sec"><h3>Deleted groups</h3><p class="note" style="margin-top:0">Restoring brings back the shared pins still saved in it. You become its owner and can invite people again.</p><ul class="list">${past.map(([code, info]) => `<li><div class="item"><span class="meta"><b>${esc(info.name || "Group")}</b><small>${esc(code.slice(0, 4) + "-" + code.slice(4))}${info.at ? `, deleted ${esc(fmtShort(new Date(info.at)))}` : ""}</small></span><button class="btn" style="min-height:40px;padding:0 14px" data-act="group-restore" data-code="${code}">Restore</button></div></li>`).join("")}</ul></div>` : "";
    if (!g) {
      html += myGroups.length ? `<div class="sec"><p class="muted">Loading your group…</p></div>` : joinCreate(true) + pastHtml;
    } else {
      const isOwner = g.ownerUid === me_.uid;
      const code = `${g.id.slice(0, 4)}-${g.id.slice(4)}`;
      const live = new Map(s.live.map((l) => [l.uid, l]));
      const members = (g.members || []).map((u) => ({ uid: u, name: (g.names || {})[u] || (live.get(u) || {}).name || "Member", l: live.get(u) }));
      const sharingHere = share.groups.includes(g.id);
      const sharingElsewhere = share.groups.filter((x) => x !== g.id);
      if (myGroups.length > 1) {
        html += `<div class="sec"><h3>Your groups</h3><ul class="list">${myGroups.map((gr) => {
          const active = gr.id === g.id;
          const bits = [`${(gr.members || []).length} member${(gr.members || []).length === 1 ? "" : "s"}`];
          if (active) bits.push("on the map now");
          if (share.groups.includes(gr.id)) bits.push("sharing your location");
          return `<li><div class="item"><span class="meta"><b>${esc(gr.name)}</b><small>${esc(bits.join(", "))}</small></span>${active ? `<span class="badge public">Active</span>` : `<button class="btn" style="min-height:40px;padding:0 14px" data-act="group-switch" data-gid="${gr.id}">Show</button>`}</div></li>`;
        }).join("")}</ul></div>`;
      }
      html += `<div class="sec"><div class="today-card"><h3>${esc(g.name)}</h3><div class="muted small" style="color:var(--strip-ink-2)">Invite code</div>
          <div class="code">${esc(code)}</div>
          <div class="actions" style="margin-top:10px"><button class="btn" data-act="copy" data-text="${esc(code)}">Copy code</button>${navigator.share ? `<button class="btn" data-act="group-share">Send invite</button>` : ""}</div>
          ${g.locked ? `<p class="small" style="margin:8px 0 0">Locked. New members can’t join.</p>` : ""}</div></div>
        <div class="sec"><button class="toggle" data-act="share-toggle" aria-pressed="${sharingHere}"><span class="t-text">Share my location with ${esc(g.name)}<small>${sharingHere ? `They see you until ${fmtTime(new Date(share.until))}.${NativeGeo ? " Keeps updating with the screen off." : " Updates only while Greylock is open."}` : "Off. This group can’t see where you are."}</small></span><span class="switch"></span></button>
          ${sharingElsewhere.length ? `<p class="note">Also sharing with ${esc(sharingElsewhere.map(groupName).join(", "))}.</p><div class="actions" style="margin-top:6px"><button class="btn" data-act="share-stop-all">Stop sharing with all groups</button></div>` : ""}
          ${share.on && !NativeGeo ? `<button class="btn block" style="margin-top:8px" data-act="pocket">Pocket mode: black screen, keeps sharing</button>` : ""}</div>
        <div class="sec"><h3>Members</h3><ul class="list">${members.map((mb) => {
          const sharing = mb.l && mb.l.sharing && liveAge(mb.l) < 3 * 3600e3 && mb.uid !== me_.uid;
          const status = mb.uid === me_.uid ? (sharingHere ? "You, sharing" : "You") : sharing ? `Sharing, ${ageText(liveAge(mb.l)) === "now" ? "just now" : ageText(liveAge(mb.l)) + " ago"}${me ? `, ${fmtDist(distM(me, mb.l))} ${dir16(bearingDeg(me, mb.l))}` : ""}` : "Not sharing";
          return `<li><div class="item"><span class="ti" style="background:${mateColor(mb.uid)};font:700 14px var(--font-data)">${esc(initials(mb.name))}</span><span class="meta"><b>${esc(mb.name)}${mb.uid === g.ownerUid ? " <small class='muted'>owner</small>" : ""}</b><small>${esc(status)}</small></span>
            <span class="row">${sharing ? `<button class="btn" style="min-height:40px;padding:0 12px" data-act="mate-go" data-uid="${mb.uid}">Find</button>` : ""}${isOwner && mb.uid !== me_.uid ? `<button class="btn danger" style="min-height:40px;padding:0 12px" data-act="group-remove" data-uid="${mb.uid}" aria-label="Remove ${esc(mb.name)}">Remove</button>` : ""}</span></div></li>`;
        }).join("")}</ul>
        ${isOwner ? `<button class="toggle" data-act="group-lock" aria-pressed="${!!g.locked}"><span class="t-text">Lock the group<small>Stops anyone new from joining with the code</small></span><span class="switch"></span></button>` : ""}
        <p class="note">Groups are for location sharing and chat. Pins you don’t mark Private are shared with everyone in every group.${s.founder ? ` ${s.founder.uid === me_.uid ? "You’re" : `${esc(firstName(s.founder.name))} is`} the Greylock admin and can tidy up any shared pin.` : ""}</p></div>`;
      html += joinCreate(false) + pastHtml;
    }
    const localCount = localPins.length;
    if (localCount) {
      html += `<div class="sec"><h3>Pins on this phone</h3><p class="note" style="margin-top:0">${localCount} pin${localCount === 1 ? " is" : "s are"} saved only on this phone. Move them into your account so they sync. They stay private until you share them.</p><div class="actions"><button class="btn" data-act="move-local">Move to my account</button></div></div>`;
    }
    html += `<div class="sec"><div class="actions" style="margin-top:0"><button class="btn" data-act="auth-signout">Sign out</button>${g ? `<button class="btn danger" data-act="group-leave">${g.ownerUid === me_.uid ? `Delete ${esc(g.name)}` : `Leave ${esc(g.name)}`}</button>` : ""}<button class="btn danger" data-act="account-delete">Delete account</button></div></div>`;
  }
  if (open || sheetKind !== "group") openSheet("Group", html, { kind: "group", tall: true });
  else {
    // keep typed values when live updates re-render the panel
    const keep = ["authName", "authEmail", "authPw", "joinCode", "groupName", "nameInput"].map((idv) => [idv, $("#" + idv)?.value]);
    $("#sheetBody").innerHTML = html;
    keep.forEach(([idv, v]) => { const el = $("#" + idv); if (el && v) el.value = v; });
  }
}
function showErr(id, msg) { const el = $("#" + id); if (el) { el.textContent = msg; el.hidden = false; } else toast(msg, 4000); }
async function authSubmit() {
  const mode = renderGroup.mode || "signin";
  const email = $("#authEmail").value.trim(), pw = $("#authPw").value;
  const name = mode === "signup" ? $("#authName").value.trim() : "";
  if (mode === "signup" && !name) return showErr("authErr", "Enter your name so your group knows who you are.");
  if (!email || !pw) return showErr("authErr", "Enter your email and password.");
  try {
    if (mode === "signup") await Cloud.signUp(name, email, pw); else await Cloud.signIn(email, pw);
    toast(mode === "signup" ? "Account created" : "Signed in");
  } catch (e) { showErr("authErr", friendlyError(e)); }
}

/* ================= group chat ================= */
// Each group has its own chat. Messages sync through Firestore like pins, so they queue
// with no signal and send when it returns. A "spot" message carries a location.
const CHAT_READ_KEY = "greylock.chatRead";
const chatRead = (() => { try { return JSON.parse(localStorage.getItem(CHAT_READ_KEY) || "{}"); } catch (e) { return {}; } })();
const saveChatRead = () => { try { localStorage.setItem(CHAT_READ_KEY, JSON.stringify(chatRead)); } catch (e) { /* full */ } };
const chatStarted = Date.now();
const chatAlerted = {}; // group id → newest message time already alerted
let chatGid = null, chatDraft = "";
const chatBox = (gid) => Cloud.state.chat.get(gid) || { msgs: [], older: [], done: true, loaded: false };
const chatAll = (gid) => { const b = chatBox(gid); return [...b.older, ...b.msgs]; };
const newestCt = (gid) => { const m = chatBox(gid).msgs; return m.length ? m[m.length - 1].ct || 0 : 0; };
function unreadIn(gid) {
  const seen = chatRead[gid] || 0, mine = Cloud.uid();
  return chatBox(gid).msgs.filter((m) => m.ct > seen && m.uid !== mine).length;
}
function markChatRead(gid) {
  const n = newestCt(gid);
  if (n > (chatRead[gid] || 0)) { chatRead[gid] = n; saveChatRead(); }
  renderChatBadge();
}
function renderChatBadge() {
  const btn = $("#btnChat");
  if (!btn) return;
  const groups = Cloud.state.user && Cloud.chatReady ? [...Cloud.state.groups.keys()] : [];
  btn.hidden = !groups.length;
  const n = groups.reduce((t, g) => t + unreadIn(g), 0);
  btn.dataset.count = n ? (n > 99 ? "99+" : String(n)) : "";
  btn.setAttribute("aria-label", n ? `Group chat, ${n} unread` : "Group chat");
}
const chatPreview = (m) => (m.text ? m.text.replace(/\s+/g, " ").slice(0, 140) : m.spot ? `Shared a spot${m.spot.label ? `: ${m.spot.label}` : ""}` : "");
const PIN_SVG = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" aria-hidden="true"><path d="M12 22s7-7.2 7-12.5A7 7 0 0 0 5 9.5C5 14.8 12 22 12 22z"/><circle cx="12" cy="9.5" r="2.5"/></svg>`;
const SEND_SVG = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linejoin="round" aria-hidden="true"><path d="M4 12l16-8-6 16-2.5-6.5z"/><path d="M11.5 13.5L20 4"/></svg>`;
const BELL_SVG = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 16V11a6 6 0 0 1 12 0v5l1.5 2h-15z"/><path d="M10 20.5a2 2 0 0 0 4 0"/></svg>`;
const linkify = (t) => esc(t).replace(/\bhttps?:\/\/(?:[^\s<&]|&amp;)+/g, (u) => {
  const end = u.match(/[.,;:!?)\]]+$/), link = end ? u.slice(0, -end[0].length) : u;
  return `<a href="${link}" target="_blank" rel="noopener">${link}</a>${end ? end[0] : ""}`;
});
function dayLabel(ms) {
  const d = new Date(ms), t = new Date();
  if (ymd(d) === ymd(t)) return "Today";
  if (ymd(d) === ymd(new Date(t.getFullYear(), t.getMonth(), t.getDate() - 1))) return "Yesterday";
  return fmtDay(d);
}
function chatSpotHtml(m) {
  const s = m.spot;
  const from = me ? `${fmtDist(distM(me, s))} ${dir16(bearingDeg(me, s))} of you` : fmtCoord(s);
  return `<button class="spot" data-act="chat-spot" data-gid="${esc(chatGid)}" data-id="${esc(m.id)}">${PIN_SVG}<span><b>${esc(s.label || `${firstName(m.name)}’s spot`)}</b><small>${esc(from)}</small></span></button>`;
}
function chatListHtml(gid) {
  const all = chatAll(gid), mine = Cloud.uid(), box = chatBox(gid);
  const g = Cloud.state.groups.get(gid);
  if (!box.loaded) return `<p class="muted chat-empty">Loading messages…</p>`;
  if (!all.length) return `<p class="muted chat-empty">No messages yet. Say something to ${esc((g && g.name) || "your group")}, or share your spot.</p>`;
  let html = box.done ? "" : `<div class="chat-more"><button class="btn" data-act="chat-earlier">Show earlier messages</button></div>`;
  const owner = !!(g && g.ownerUid === mine);
  let lastDay = "", lastUid = null, lastCt = 0;
  for (const m of all) {
    const day = dayLabel(m.ct || Date.now());
    if (day !== lastDay) { html += `<div class="chat-day">${esc(day)}</div>`; lastDay = day; lastUid = null; }
    const own = m.uid === mine;
    const cont = m.uid === lastUid && m.ct - lastCt < 5 * 60e3;
    lastUid = m.uid; lastCt = m.ct;
    const time = fmtTime(new Date(m.ct || Date.now()));
    html += `<div class="msg${own ? " own" : ""}${cont ? " cont" : ""}" data-id="${esc(m.id)}">
      ${own || cont ? "" : `<span class="msg-av" style="background:${mateColor(m.uid)}">${esc(initials(m.name))}</span>`}
      <div class="msg-body">${own || cont ? "" : `<div class="msg-name">${esc(m.name || "Member")}</div>`}
        <div class="bubble"${own || owner ? ` data-act="chat-own" data-id="${esc(m.id)}"` : ""}>${m.text ? `<div class="msg-text">${linkify(m.text)}</div>` : ""}${m.spot ? chatSpotHtml(m) : ""}</div>
        <div class="msg-time">${m.pending ? "Sending…" : esc(time)}</div></div></div>`;
  }
  return html;
}
const alertsAvailable = () => !!NativeNotify || ("Notification" in window && "serviceWorker" in navigator);
function chatHtml(gid) {
  const groups = [...Cloud.state.groups.values()].sort((a, b) => (a.name || "").localeCompare(b.name || ""));
  const tabs = groups.length > 1 ? `<div class="filters chat-groups" role="tablist">${groups.map((g) => {
    const n = g.id === gid ? 0 : unreadIn(g.id);
    return `<button role="tab" aria-selected="${g.id === gid}" class="${g.id === gid ? "on" : ""}" data-act="chat-group" data-gid="${g.id}">${esc(g.name)}${n ? ` <span class="cbadge">${n}</span>` : ""}</button>`;
  }).join("")}</div>` : "";
  const alerts = alertsAvailable()
    ? `<button class="chat-bell${prefs.chatAlerts ? " on" : ""}" data-act="chat-alerts" aria-pressed="${!!prefs.chatAlerts}" aria-label="Message alerts when Greylock is in the background">${BELL_SVG}<span>${prefs.chatAlerts ? "Alerts on" : "Alerts off"}</span></button>` : "";
  return `<div class="chat-top">${tabs}${alerts}</div>
    <div class="chat-list" id="chatList">${chatListHtml(gid)}</div>
    <form class="chat-compose" id="chatForm" autocomplete="off">
      <button type="button" class="chat-spotbtn" data-act="chat-share-spot" aria-label="Share my spot">${PIN_SVG}</button>
      <textarea id="chatInput" class="input" rows="1" maxlength="1000" enterkeyhint="send" placeholder="Message" aria-label="Message">${esc(chatDraft)}</textarea>
      <button type="submit" class="chat-send" aria-label="Send">${SEND_SVG}</button>
    </form>`;
}
function scrollChatToEnd() {
  const list = $("#chatList");
  if (list) list.scrollTop = list.scrollHeight;
}
// opens the given group's chat; otherwise the group with the newest unread message, or the one on the map
function openChat(gid) {
  const groups = Cloud.state.groups;
  if (!gid || !groups.has(gid)) {
    const unread = [...groups.keys()].filter((g) => unreadIn(g) > 0).sort((a, b) => newestCt(b) - newestCt(a));
    gid = unread[0] || (groups.has(Cloud.activeId()) ? Cloud.activeId() : [...groups.keys()][0]) || null;
  }
  chatGid = gid;
  if (!chatGid) { renderGroup(true); return toast("Join or start a group to chat"); }
  const g = groups.get(chatGid);
  openSheet(g ? g.name : "Chat", chatHtml(chatGid), { kind: "chat", tall: true });
  sheet.classList.add("chat");
  requestAnimationFrame(scrollChatToEnd);
  if (document.visibilityState === "visible") markChatRead(chatGid);
  // the apps ask once whether message alerts may be shown
  if (NativeNotify && prefs.chatAlerts === undefined) setChatAlerts(true, true);
}
function renderChat() {
  if (sheetKind !== "chat" || !chatGid) return;
  const list = $("#chatList");
  if (!list) return;
  const atEnd = list.scrollHeight - list.scrollTop - list.clientHeight < 60;
  const prevHeight = list.scrollHeight, prevTop = list.scrollTop;
  list.innerHTML = chatListHtml(chatGid);
  renderChatTop();
  if (atEnd) scrollChatToEnd();
  else if (renderChat.keepTop) list.scrollTop = prevTop + (list.scrollHeight - prevHeight);
  renderChat.keepTop = false;
}
// group tabs (with unread counts) and the alerts switch
function renderChatTop() {
  const top = $(".chat-top");
  if (!top || sheetKind !== "chat") return;
  const tmp = document.createElement("div");
  tmp.innerHTML = chatHtml(chatGid);
  top.replaceWith(tmp.querySelector(".chat-top"));
}
function onChatUpdate({ gid, fresh }) {
  // a group seen for the first time on this phone: its history doesn't count as unread
  if (chatRead[gid] === undefined && chatBox(gid).synced) { chatRead[gid] = newestCt(gid); saveChatRead(); }
  const viewing = sheetKind === "chat" && chatGid === gid && document.visibilityState === "visible";
  if (sheetKind === "chat") { if (chatGid === gid) renderChat(); else renderChatTop(); }
  if (viewing) markChatRead(gid);
  const mine = Cloud.uid();
  const incoming = (fresh || []).filter((m) => m.uid !== mine && m.ct > chatStarted - 5000 && m.ct > (chatAlerted[gid] || 0) && m.ct > (chatRead[gid] || 0));
  if (incoming.length) {
    chatAlerted[gid] = Math.max(...incoming.map((m) => m.ct));
    if (!viewing) alertChat(gid, incoming);
  }
  renderChatBadge();
}
function alertChat(gid, msgs) {
  const last = msgs[msgs.length - 1];
  if (document.visibilityState === "visible") {
    const many = Cloud.state.groups.size > 1 ? ` (${groupName(gid)})` : "";
    toast(`${firstName(last.name)}${many}: ${chatPreview(last)}`, 4000);
  } else notifyChat(gid, msgs);
}
// a stable 31-bit number for each message, so the same message never alerts twice
const msgNum = (id) => { let h = 7; for (const ch of String(id)) h = (h * 31 + ch.charCodeAt(0)) | 0; return Math.abs(h) || 1; };
function notifyChat(gid, msgs) {
  if (!prefs.chatAlerts) return;
  const title = (m) => `${m.name || "Member"}${Cloud.state.groups.size > 1 ? ` · ${groupName(gid)}` : ""}`;
  if (NativeNotify) {
    NativeNotify.schedule({ notifications: msgs.slice(-3).map((m) => ({ id: msgNum(m.id), title: title(m), body: chatPreview(m), extra: { gid },
      ...(IS_ANDROID_APP ? { smallIcon: "ic_tracking", iconColor: "#FF6A13" } : {}) })) }).catch(() => {});
    return;
  }
  if ("Notification" in window && Notification.permission === "granted" && navigator.serviceWorker) {
    const m = msgs[msgs.length - 1];
    navigator.serviceWorker.ready.then((reg) => reg.showNotification(title(m), {
      body: msgs.length > 1 ? `${chatPreview(m)} (+${msgs.length - 1} more)` : chatPreview(m),
      tag: `chat-${gid}`, renotify: true, icon: "icons/icon-192.png", badge: "icons/favicon-32.png", data: { gid },
    })).catch(() => {});
  }
}
async function setChatAlerts(on, quiet) {
  if (on) {
    let ok = false;
    try {
      if (NativeNotify) ok = (await NativeNotify.requestPermissions()).display === "granted";
      else if ("Notification" in window) ok = (await Notification.requestPermission()) === "granted";
    } catch (e) { ok = false; }
    if (!ok) { if (!quiet) toast("Notifications are blocked for Greylock. Allow them in your phone’s settings.", 4200); on = false; }
  }
  prefs.chatAlerts = on;
  savePrefs();
  if (sheetKind === "chat") renderChat();
  if (on && !quiet) toast(NativeGeo ? "You’ll get alerts while Greylock records or shares with the screen off" : "You’ll get alerts while Greylock is open in the background", 4200);
}
// The Firestore connection pauses when the app is in the background, so while GPS keeps the
// Android and iPhone apps awake (recording or sharing), check for new messages about once a minute.
let chatPolling = false, chatPolled = 0;
function chatBackgroundCheck() {
  if (!NativeHttp || !prefs.chatAlerts || chatPolling || document.visibilityState !== "hidden" || !Cloud.signedIn()) return;
  if (!nativeMode || nativeMode === "fg" || Date.now() - chatPolled < 55e3) return;
  const since = {};
  for (const gid of Cloud.state.groups.keys()) since[gid] = Math.max(newestCt(gid), chatAlerted[gid] || 0, chatRead[gid] || 0, chatStarted - 60e3);
  chatPolling = true;
  chatPolled = Date.now();
  Cloud.pollChatNative(since).then((rows) => {
    const mine = Cloud.uid(), by = {};
    for (const m of rows) if (m.uid !== mine && m.ct > since[m.gid] && m.ct > (chatAlerted[m.gid] || 0)) (by[m.gid] = by[m.gid] || []).push(m);
    for (const [gid, list] of Object.entries(by)) {
      chatAlerted[gid] = Math.max(...list.map((m) => m.ct));
      notifyChat(gid, list);
    }
  }).catch(() => {}).finally(() => { chatPolling = false; });
}
function sendChatMessage(extra) {
  const input = $("#chatInput");
  const text = ((input && input.value) || "").trim();
  if (!chatGid || (!text && !extra)) return;
  Cloud.sendChat(chatGid, { text, ...(extra || {}) }).catch((e) => toast(`Couldn’t send: ${friendlyError(e)}`, 4200));
  chatDraft = "";
  if (input) { input.value = ""; autoGrow(input); }
  if (navigator.onLine === false) toast("No signal. It sends when you’re back in range.");
}
function shareSpotToChat(gid, spot) {
  Cloud.sendChat(gid, { text: "", spot }).catch((e) => toast(`Couldn’t send: ${friendlyError(e)}`, 4200));
}
function autoGrow(el) {
  el.style.height = "auto";
  el.style.height = Math.min(el.scrollHeight + 2, 132) + "px";
}
document.addEventListener("submit", (e) => {
  if (e.target.id !== "chatForm") return;
  e.preventDefault();
  sendChatMessage();
});
document.addEventListener("input", (e) => {
  if (e.target.id !== "chatInput") return;
  chatDraft = e.target.value;
  autoGrow(e.target);
});
document.addEventListener("keydown", (e) => {
  // Enter sends on a keyboard; Shift+Enter adds a line
  if (e.target.id !== "chatInput" || e.key !== "Enter" || e.shiftKey || e.isComposing) return;
  e.preventDefault();
  sendChatMessage();
});
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "visible" && sheetKind === "chat" && chatGid) markChatRead(chatGid);
});
// keep the chat box above the on-screen keyboard (iPhone, and Android browsers)
if (window.visualViewport) {
  const vv = window.visualViewport;
  const fit = () => {
    const kb = Math.max(0, Math.round(window.innerHeight - vv.height - vv.offsetTop));
    document.documentElement.style.setProperty("--kb", kb + "px");
    document.documentElement.style.setProperty("--vvh", Math.round(vv.height) + "px");
    document.body.classList.toggle("kb-open", kb > 80);
    if (kb > 80 && sheetKind === "chat") requestAnimationFrame(scrollChatToEnd);
  };
  vv.addEventListener("resize", fit);
  vv.addEventListener("scroll", fit);
}

/* ================= measuring ================= */
// Tap the map, a pin, or line up the crosshair to drop points. A line gives the distance;
// "Area" (or tapping the first point) closes the shape and gives acres. Nothing is saved.
const measure = { on: false, pts: [], area: false, group: null, casing: null, line: null, poly: null, preview: null, marks: [], labels: [] };
const ACRE_M2 = 4046.8564224;
// spherical polygon area in square meters (accurate to well under 1% at field sizes)
function geodesicArea(pts) {
  if (pts.length < 3) return 0;
  let a = 0;
  for (let i = 0; i < pts.length; i++) {
    const p1 = pts[i], p2 = pts[(i + 1) % pts.length];
    a += (p2.lng - p1.lng) * toR * (2 + Math.sin(p1.lat * toR) + Math.sin(p2.lat * toR));
  }
  return Math.abs((a * R_EARTH * R_EARTH) / 2);
}
function fmtArea(m2) {
  const ac = m2 / ACRE_M2;
  if (ac < 0.1) return `${Math.round(m2 * 10.7639).toLocaleString()} sq ft`;
  return `${ac < 10 ? ac.toFixed(2) : ac < 100 ? ac.toFixed(1) : Math.round(ac).toLocaleString()} acres`;
}
const fmtFeet = (m) => (m < 1609.344 ? `${Math.round(m * 3.28084).toLocaleString()} ft` : fmtDist(m));
function pathLength(pts, closed) {
  let d = 0;
  for (let i = 1; i < pts.length; i++) d += distM(pts[i - 1], pts[i]);
  if (closed && pts.length > 2) d += distM(pts[pts.length - 1], pts[0]);
  return d;
}
const measureVertexIcon = (first) => L.divIcon({ className: "", html: `<div class="mvert-hit"><div class="mvert${first ? " first" : ""}"></div></div>`, iconSize: [36, 36], iconAnchor: [18, 18] });
function startMeasure() {
  if (measure.on) return;
  closeSheet();
  measure.on = true;
  measure.pts = []; measure.area = false; measure.marks = []; measure.labels = [];
  measure.group = L.layerGroup().addTo(map);
  measure.poly = L.polygon([], { stroke: false, fillColor: "#FF6A13", fillOpacity: 0.2, interactive: false }).addTo(measure.group);
  measure.casing = L.polyline([], { color: "#fff", weight: 7, opacity: 0.85, interactive: false }).addTo(measure.group);
  measure.line = L.polyline([], { color: "#FF6A13", weight: 4, interactive: false }).addTo(measure.group);
  measure.preview = L.polyline([], { color: "#fff", weight: 3, opacity: 0.95, dashArray: "6 7", interactive: false }).addTo(measure.group);
  map.doubleClickZoom.disable(); // a double tap would add two points
  map.on("move", updateMeasurePreview);
  map.on("zoomend", redrawMeasure);
  document.body.classList.add("measuring");
  $("#measureBar").hidden = false;
  const b = $("#btnMeasure");
  b.classList.add("on"); b.setAttribute("aria-pressed", "true");
  drawMeasure();
}
function stopMeasure() {
  if (!measure.on) return;
  measure.on = false;
  map.off("move", updateMeasurePreview);
  map.off("zoomend", redrawMeasure);
  map.doubleClickZoom.enable();
  if (measure.group) map.removeLayer(measure.group);
  measure.group = null; measure.pts = []; measure.marks = []; measure.labels = [];
  document.body.classList.remove("measuring");
  $("#measureBar").hidden = true;
  const b = $("#btnMeasure");
  b.classList.remove("on"); b.setAttribute("aria-pressed", "false");
}
function addMeasurePoint(ll) {
  const p = { lat: ll.lat, lng: ll.lng };
  // tapping back on the first point closes the shape
  if (measure.pts.length >= 3 && !measure.area) {
    const a = map.latLngToContainerPoint([measure.pts[0].lat, measure.pts[0].lng]), b = map.latLngToContainerPoint(ll);
    if (a.distanceTo(b) < 18) { measure.area = true; return drawMeasure(); }
  }
  if (measure.area) measure.area = false; // adding after closing reopens it as a line
  measure.pts.push(p);
  const i = measure.pts.length - 1;
  const m = L.marker([p.lat, p.lng], { icon: measureVertexIcon(i === 0), draggable: true, keyboard: false, zIndexOffset: 1000, bubblingMouseEvents: false }).addTo(measure.group);
  m.on("drag", () => { const q = m.getLatLng(); measure.pts[measure.marks.indexOf(m)] = { lat: q.lat, lng: q.lng }; drawMeasure(true); });
  m.on("dragend", () => drawMeasure());
  m.on("click", () => { if (measure.marks.indexOf(m) === 0 && measure.pts.length >= 3) { measure.area = !measure.area; drawMeasure(); } });
  measure.marks.push(m);
  drawMeasure();
}
// true when the tap went into the measurement (so pins and markers don't open their sheets)
function measureTap(ll) {
  if (!measure.on) return false;
  addMeasurePoint(ll);
  return true;
}
function undoMeasure() {
  if (measure.area) { measure.area = false; return drawMeasure(); }
  const m = measure.marks.pop();
  if (m) measure.group.removeLayer(m);
  measure.pts.pop();
  drawMeasure();
}
function drawMeasure(dragging) {
  const pts = measure.pts, closed = measure.area && pts.length >= 3;
  const lls = pts.map((p) => [p.lat, p.lng]);
  const ring = closed ? [...lls, lls[0]] : lls;
  measure.line.setLatLngs(ring);
  measure.casing.setLatLngs(ring);
  measure.poly.setLatLngs(closed ? lls : []);
  // a length label on each leg
  for (const l of measure.labels) measure.group.removeLayer(l);
  measure.labels = [];
  const legs = closed ? pts.length : pts.length - 1;
  if (legs <= 30) {
    for (let i = 0; i < legs; i++) {
      const a = pts[i], b = pts[(i + 1) % pts.length];
      const d = distM(a, b);
      if (map.latLngToContainerPoint([a.lat, a.lng]).distanceTo(map.latLngToContainerPoint([b.lat, b.lng])) < 56) continue;
      const mid = L.latLng((a.lat + b.lat) / 2, (a.lng + b.lng) / 2);
      measure.labels.push(L.marker(mid, { icon: L.divIcon({ className: "", html: `<span class="mlabel">${esc(fmtDist(d))}</span>`, iconSize: [0, 0] }), interactive: false, keyboard: false }).addTo(measure.group));
    }
  }
  measure.marks.forEach((m, i) => m.setIcon(measureVertexIcon(i === 0)));
  if (!dragging) updateMeasurePreview();
  else renderMeasureBar();
}
// leg labels hide when a leg is too short on screen, so they're redone after zooming
function redrawMeasure() { if (measure.on) drawMeasure(); }
function updateMeasurePreview() {
  if (!measure.on) return;
  const last = measure.pts[measure.pts.length - 1];
  measure.preview.setLatLngs(last && !measure.area ? [[last.lat, last.lng], map.getCenter()] : []);
  renderMeasureBar();
}
function renderMeasureBar() {
  const pts = measure.pts, n = pts.length, c = map.getCenter();
  const total = $("#mTotal"), sub = $("#mSub");
  if (!total) return;
  let big, small;
  if (measure.area && n >= 3) {
    big = fmtArea(geodesicArea(pts));
    small = `Perimeter ${fmtDist(pathLength(pts, true))}, ${n} points. Undo reopens the line.`;
  } else if (n === 0) {
    big = "Tap the map to start";
    small = "Or line up the crosshair and tap Point. Pins count too.";
  } else {
    const last = pts[n - 1], toC = distM(last, c), brgC = bearingDeg(last, c);
    if (n === 1) {
      big = `${fmtDist(toC)} to the crosshair`;
      small = `${dir16(brgC)} (${Math.round(brgC)}°), ${fmtFeet(toC)}`;
    } else {
      const len = pathLength(pts, false), leg = distM(pts[n - 2], last), brg = bearingDeg(pts[n - 2], last);
      big = fmtDist(len);
      small = `Last leg ${fmtDist(leg)} ${dir16(brg)} (${Math.round(brg)}°). With the crosshair: ${fmtDist(len + toC)}.`;
    }
  }
  total.textContent = big;
  sub.textContent = small;
  const shape = $("#mShapeBtn");
  $("#mShape").textContent = measure.area ? "Line" : "Area";
  shape.setAttribute("aria-pressed", String(measure.area));
  shape.setAttribute("aria-label", measure.area ? "Reopen the shape as a line" : "Close the shape to measure area");
  shape.disabled = n < 3;
  $("#mUndo").disabled = n === 0;
}

/* ================= guide-to ================= */
let guide = null, guideLine = null;
function startGuide(target) {
  guide = target;
  closeSheet();
  if (me) map.fitBounds(L.latLngBounds([[me.lat, me.lng], [target.lat, target.lng]]).pad(0.35), { maxZoom: 17 });
  else map.setView([target.lat, target.lng], 17);
  updateGuide();
  if (!compassOn && typeof DeviceOrientationEvent !== "undefined") toast("Tip: turn on the compass in Layers so the arrow follows your heading", 3800);
}
function stopGuide() {
  guide = null;
  if (guideLine) { map.removeLayer(guideLine); guideLine = null; }
  renderChips();
}
function updateGuide() {
  if (!guide) return;
  if (me) {
    const ll = [[me.lat, me.lng], [guide.lat, guide.lng]];
    if (!guideLine) guideLine = L.polyline(ll, { color: "#FF6A13", weight: 3, dashArray: "2 8", lineCap: "round", interactive: false }).addTo(map);
    else guideLine.setLatLngs(ll);
  }
  renderChips();
}

/* ================= tracks ================= */
// Recording always writes to the phone first so a crash or dead battery loses nothing.
// When you stop, the track moves to your account if you're signed in.
let rec = null, recLine = null, recTicker = null, wakeLock = null;
const shownTracks = new Map();
let trackList = [];
const wakeReasons = new Set();
// Holds the screen awake while any reason (recording, pocket mode) needs it. Returns true if the lock is held.
async function syncWake() {
  try {
    if (wakeReasons.size) {
      if (!("wakeLock" in navigator)) return false;
      if (!wakeLock || wakeLock.released) wakeLock = await navigator.wakeLock.request("screen");
      return true;
    }
    if (wakeLock) { await wakeLock.release(); wakeLock = null; }
  } catch (e) { return false; }
  return false;
}
function keepAwake(on, reason = "rec") {
  if (on) wakeReasons.add(reason); else wakeReasons.delete(reason);
  return syncWake();
}
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState !== "visible") { if (NativeHttp) Cloud.primeToken(); return; }
  if (wakeReasons.size) syncWake(); // the lock drops whenever the app is hidden
  updateStatus();
  refreshWeather();
  maybeSendLive(true);
});
async function startRec() {
  rec = { id: uid(), name: `Track ${fmtDay(new Date())}`, start: Date.now(), end: null, points: [], dist: 0 };
  recLine = L.polyline([], { color: "#FF6A13", weight: 4, opacity: 0.95, interactive: false }).addTo(map);
  if (prefs.keepAwake && !NativeGeo) keepAwake(true);
  await DB.put("tracks", rec);
  recTicker = setInterval(() => { renderChips(); if (sheetKind === "tracks") renderTracks(); }, 5000);
  if (me) onTrackPoint(me);
  renderChips();
  toast(me ? "Recording" : "Recording. Waiting for GPS…");
}
function onTrackPoint(p) {
  if (!rec || !p || p.acc > 40) return;
  const last = rec.points[rec.points.length - 1];
  if (last) {
    const d = distM({ lat: last[0], lng: last[1] }, p);
    if (d < Math.max(4, p.acc * 0.5)) return;
    rec.dist += d;
  }
  rec.points.push([+p.lat.toFixed(6), +p.lng.toFixed(6), p.alt != null ? Math.round(p.alt * 10) / 10 : null, p.t]);
  recLine.addLatLng([p.lat, p.lng]);
  if (rec.points.length % 10 === 0) DB.put("tracks", { ...rec });
  renderChipsThrottled();
}
async function stopRec() {
  if (!rec) return;
  rec.end = Date.now();
  const done = { ...rec };
  clearInterval(recTicker);
  map.removeLayer(recLine);
  recLine = null;
  rec = null;
  keepAwake(false);
  if (Cloud.signedIn()) {
    Cloud.saveTrack(done).catch(() => toast("Track saved on this phone. It will sync later.", 3600));
    await DB.del("tracks", done.id);
    trackCache.set(done.id, { ...done, src: "cloud" });
  } else {
    await DB.put("tracks", done);
  }
  if (done.points.length > 1) toggleTrack(done.id, true);
  renderChips();
  toast(`Saved ${fmtDist(done.dist)} track`);
}
const trackCache = new Map();
async function loadTrack(id) {
  if (trackCache.has(id)) return trackCache.get(id);
  let t = await DB.get("tracks", id);
  if (t) t = { ...t, src: "local" };
  else if (Cloud.signedIn()) t = await Cloud.getTrack(id).catch(() => null);
  if (t) trackCache.set(id, t);
  return t;
}
async function listAllTracks() {
  const local = ((await DB.all("tracks")) || []).filter((t) => !rec || t.id !== rec.id).map((t) => ({ ...t, src: "local" }));
  let cloud = [];
  if (Cloud.signedIn()) { try { cloud = await Cloud.listTracks(); } catch (e) { cloud = []; } }
  const byId = new Map();
  [...local, ...cloud].forEach((t) => byId.set(t.id, t));
  return [...byId.values()].sort((a, b) => b.start - a.start);
}
async function toggleTrack(id, on) {
  if (!on) { const l = shownTracks.get(id); if (l) map.removeLayer(l); shownTracks.delete(id); return; }
  const t = await loadTrack(id);
  if (!t || !t.points || t.points.length < 2) return;
  const l = L.polyline(t.points.map((p) => [p[0], p[1]]), { color: "#E8A33D", weight: 4, opacity: 0.9, dashArray: "1 7", lineCap: "round", interactive: false }).addTo(map);
  shownTracks.set(id, l);
}
async function renderTracks(open) {
  trackList = await listAllTracks();
  let html = `<div class="sec">`;
  if (rec) {
    html += `<div class="row"><div class="grow"><div class="big">${fmtDist(rec.dist)}</div><div class="muted">${fmtClock(Date.now() - rec.start)} recording, ${rec.points.length} points</div></div>
      <button class="btn primary" data-act="rec-stop">Stop and save</button></div>
      ${NativeGeo ? "" : `<button class="btn block" style="margin-top:10px" data-act="pocket">Pocket mode: black screen, keeps recording</button>`}`;
  } else {
    html += `<button class="btn primary block" data-act="rec-start">Start recording</button>`;
  }
  html += NativeGeo
    ? `<p class="note">Recording keeps going with the screen off. ${IS_ANDROID_APP ? "Android shows a notification" : "Your iPhone shows a blue location indicator"} while it runs.</p></div>`
    : `<button class="toggle" data-act="awake-toggle" aria-pressed="${prefs.keepAwake}"><span class="t-text">Keep screen on while recording<small>Phones pause GPS when the screen locks, so a locked phone leaves gaps</small></span><span class="switch"></span></button></div>`;
  html += `<div class="sec"><h3>Saved tracks</h3>`;
  if (trackList.length) {
    html += `<ul class="list">${trackList.map((t) => {
      const shown = shownTracks.has(t.id);
      const last = t.points && t.points.length ? t.points[t.points.length - 1][3] : null;
      const dur = (t.end || last || t.start) - t.start;
      const menu = renderTracks.menu === t.id;
      const where = Cloud.signedIn() && t.src === "local" ? ", on this phone only" : "";
      return `<li><div class="item"><span class="meta"><b>${esc(t.name)}</b><small>${fmtDist(t.dist)}, ${fmtDur(dur)}, ${esc(fmtShort(new Date(t.start)))}${where}</small></span>
        <span class="row"><button class="btn" style="min-height:40px;padding:0 12px" data-act="track-toggle" data-id="${t.id}" aria-pressed="${shown}">${shown ? "Hide" : "Show"}</button>
        <button class="btn" style="min-height:40px;padding:0 12px" data-act="track-more" data-id="${t.id}" aria-expanded="${menu}" aria-label="More actions for ${esc(t.name)}">More</button></span></div>
        ${menu ? `<div class="actions" style="margin:0 0 12px"><button class="btn" data-act="track-zoom" data-id="${t.id}">Zoom to track</button><button class="btn" data-act="track-gpx" data-id="${t.id}">Export GPX</button><button class="btn" data-act="track-rename" data-id="${t.id}">Rename</button><button class="btn danger" data-act="track-delete" data-id="${t.id}">Delete</button></div>` : ""}</li>`;
    }).join("")}</ul>`;
  } else html += `<p class="empty">No tracks yet. Start recording on the walk in to remember your route out in the dark.</p>`;
  html += `</div>`;
  if (open || sheetKind !== "tracks") openSheet("Tracks", html, { kind: "tracks", tall: true });
  else $("#sheetBody").innerHTML = html;
}
async function trackAction(act, id) {
  const t = await loadTrack(id);
  if (!t) return toast("That track couldn’t be loaded");
  if (act === "track-zoom") {
    if (!t.points || t.points.length < 2) return toast("This track has no points yet");
    if (!shownTracks.has(id)) await toggleTrack(id, true);
    closeSheet();
    map.fitBounds(L.latLngBounds(t.points.map((p) => [p[0], p[1]])).pad(0.2));
    return;
  }
  if (act === "track-gpx") return saveFile(`${t.name.replace(/[^\w-]+/g, "_")}.gpx`, gpx([], [t]), "application/gpx+xml");
  if (act === "track-rename") {
    const n = prompt("Track name", t.name);
    if (n && n.trim()) {
      t.name = n.trim().slice(0, 60);
      trackCache.set(id, t);
      if (t.src === "local") { const { src, ...rest } = t; await DB.put("tracks", rest); }
      else Cloud.renameTrack(id, t.name).catch(() => {});
    }
  }
  if (act === "track-delete") {
    if (!confirm(`Delete “${t.name}”?`)) return;
    await toggleTrack(id, false);
    if (t.src === "local") await DB.del("tracks", id);
    else Cloud.deleteTrack(id).catch(() => {});
    trackCache.delete(id);
    renderTracks.menu = null;
    toast("Track deleted");
  }
  renderTracks();
}

/* ================= pocket mode ================= */
// A black, touch-proof screen that keeps GPS, recording and sharing running.
// Black pixels are switched off on OLED screens, so this costs far less battery than the map.
let pocket = null;
async function enterPocket() {
  if (pocket) return;
  closeSheet();
  const el = document.createElement("div");
  el.className = "pocket";
  el.setAttribute("role", "dialog");
  el.setAttribute("aria-label", "Pocket mode is on. Press and hold anywhere to unlock.");
  el.innerHTML = `<div class="pk-box"><div class="pk-time"></div><div class="pk-line"></div><div class="pk-gps"></div>
    <div class="pk-intro">GPS keeps running. Turn your brightness down, and don’t press the side button: that locks the phone and pauses GPS.</div>
    <div class="pk-hint"><svg class="pk-ring" viewBox="0 0 40 40" aria-hidden="true"><circle cx="20" cy="20" r="16"/></svg>Press and hold to unlock</div></div>`;
  document.body.appendChild(el);
  document.body.classList.add("pocketed");
  pocket = { el, hold: null, start: Date.now() };
  const held = await keepAwake(true, "pocket");
  if (!held) el.classList.add("nowake");
  if (!held) el.querySelector(".pk-intro").textContent = "This phone won’t let the app keep the screen awake. Set Auto-Lock to Never in Settings while you hunt, or GPS will stop when the screen sleeps.";
  const begin = (e) => {
    e.preventDefault();
    el.classList.add("holding");
    pocket.hold = setTimeout(exitPocket, 1200);
  };
  const cancel = () => { if (!pocket) return; el.classList.remove("holding"); clearTimeout(pocket.hold); };
  el.addEventListener("pointerdown", begin);
  ["pointerup", "pointercancel", "pointerleave"].forEach((t) => el.addEventListener(t, cancel));
  ["click", "contextmenu", "touchmove"].forEach((t) => el.addEventListener(t, (e) => e.preventDefault(), { passive: false }));
  pocketTick();
  pocket.timer = setInterval(pocketTick, 15000);
  setTimeout(() => pocket && pocket.el.classList.add("settled"), 12000);
}
function pocketTick() {
  if (!pocket) return;
  const el = pocket.el;
  el.querySelector(".pk-time").textContent = new Date().toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
  const parts = [];
  if (rec) parts.push(`Recording ${fmtDist(rec.dist)}, ${fmtDur(Date.now() - rec.start)}`);
  if (share.on && share.groups.length) parts.push(share.groups.length > 1 ? `Sharing location with ${share.groups.length} groups` : "Sharing location");
  el.querySelector(".pk-line").textContent = parts.join(". ") || "Screen blacked out";
  el.querySelector(".pk-gps").textContent = me ? `GPS within ${Math.round(me.acc * 1.09361)} yd` : "Waiting for GPS";
  // drift the readout so nothing stays lit in one spot
  const box = el.querySelector(".pk-box");
  box.style.transform = `translate(${Math.round((Math.random() - 0.5) * 40)}vw, ${Math.round((Math.random() - 0.5) * 50)}vh)`;
}
function exitPocket() {
  if (!pocket) return;
  clearInterval(pocket.timer);
  clearTimeout(pocket.hold);
  pocket.el.remove();
  pocket = null;
  document.body.classList.remove("pocketed");
  keepAwake(false, "pocket");
  map.invalidateSize();
  if (follow && me) map.panTo([me.lat, me.lng]);
  renderChips();
  updateStatus();
}

/* ================= weather, wind, sun ================= */
let wx = null;
try { wx = JSON.parse(localStorage.getItem("greylock.wx") || "null"); } catch (e) { wx = null; }
const WMO = { 0: "Clear", 1: "Mostly clear", 2: "Partly cloudy", 3: "Overcast", 45: "Fog", 48: "Freezing fog", 51: "Light drizzle", 53: "Drizzle", 55: "Heavy drizzle", 56: "Freezing drizzle", 57: "Freezing drizzle", 61: "Light rain", 63: "Rain", 65: "Heavy rain", 66: "Freezing rain", 67: "Freezing rain", 71: "Light snow", 73: "Snow", 75: "Heavy snow", 77: "Snow grains", 80: "Showers", 81: "Showers", 82: "Heavy showers", 85: "Snow showers", 86: "Snow showers", 95: "Thunderstorms", 96: "Storms, hail", 99: "Storms, hail" };
let wxBusy = false;
async function refreshWeather(force) {
  const loc = here();
  if (!loc || wxBusy) return;
  const fresh = wx && Date.now() - wx.fetched < 30 * 60000 && distM(loc, wx.loc) < 5000;
  if (!force && fresh) { renderWind(); return; }
  if (navigator.onLine === false) { renderWind(); return; }
  wxBusy = true;
  const q = new URLSearchParams({
    latitude: loc.lat.toFixed(4), longitude: loc.lng.toFixed(4),
    current: "temperature_2m,apparent_temperature,relative_humidity_2m,weather_code,wind_speed_10m,wind_direction_10m,wind_gusts_10m,pressure_msl",
    hourly: "temperature_2m,precipitation_probability,weather_code,wind_speed_10m,wind_direction_10m,wind_gusts_10m,pressure_msl",
    daily: "weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max,wind_speed_10m_max,wind_gusts_10m_max,wind_direction_10m_dominant",
    temperature_unit: "fahrenheit", wind_speed_unit: "mph", precipitation_unit: "inch", timezone: "America/New_York", past_days: "1", forecast_days: "7",
  });
  try {
    const data = await getJSON(`${SRC.weather}?${q}`, 15000);
    wx = { data, loc: { lat: loc.lat, lng: loc.lng, gps: loc.gps }, fetched: Date.now() };
    try { localStorage.setItem("greylock.wx", JSON.stringify(wx)); } catch (e) { /* full */ }
  } catch (e) {
    if (force) toast("Couldn't reach the forecast. Showing the last one saved.");
  } finally { wxBusy = false; }
  renderWind();
  if (sheetKind === "weather") renderWeather();
  if (coneOn) drawCone();
}
function currentWind() {
  if (!wx || !wx.data || !wx.data.current) return null;
  const c = wx.data.current;
  return { dir: c.wind_direction_10m, spd: c.wind_speed_10m, gust: c.wind_gusts_10m };
}
function renderWind() {
  const w = currentWind();
  if (!w) return;
  $("#windArrow").style.transform = `rotate(${Math.round(w.dir)}deg)`;
  $("#windText").textContent = `${dir8(w.dir)} ${Math.round(w.spd)}`;
  $("#windChip").setAttribute("aria-label", `Wind from the ${dir16(w.dir)} at ${Math.round(w.spd)} mph. Open weather.`);
}
function hourIndex(times) {
  const n = new Date();
  const key = `${ymd(n)}T${pad2(n.getHours())}:00`;
  const i = times.indexOf(key);
  return i >= 0 ? i : 0;
}
const moonName = (ph) => ph < 0.03 || ph > 0.97 ? "New moon" : ph < 0.22 ? "Waxing crescent" : ph < 0.28 ? "First quarter" : ph < 0.47 ? "Waxing gibbous" : ph < 0.53 ? "Full moon" : ph < 0.72 ? "Waning gibbous" : ph < 0.78 ? "Last quarter" : "Waning crescent";

function renderWeather(open) {
  const loc = here();
  const now = new Date();
  let html = "";
  if (wx && wx.data) {
    const d = wx.data, c = d.current, h = d.hourly;
    const i = hourIndex(h.time);
    const p0 = h.pressure_msl[i], p3 = h.pressure_msl[Math.max(0, i - 3)];
    const dp = p0 - p3;
    const trend = dp > 0.6 ? "rising" : dp < -0.6 ? "falling" : "steady";
    const age = Date.now() - wx.fetched;
    html += `<div class="sec"><div class="wx-now"><div class="wx-temp">${Math.round(c.temperature_2m)}°</div>
        <div><b>${esc(WMO[c.weather_code] || "–")}</b><div class="muted small">Feels ${Math.round(c.apparent_temperature)}°, humidity ${Math.round(c.relative_humidity_2m)}%</div>
        <div class="muted small">Pressure ${(c.pressure_msl * 0.02953).toFixed(2)} inHg, ${trend}</div></div></div>
      <div class="wx-wind"><span class="arrow">${windArrow(c.wind_direction_10m)}</span>
        <div><div class="big">${dir16(c.wind_direction_10m)} ${Math.round(c.wind_speed_10m)} mph</div><div class="muted small">Gusts ${Math.round(c.wind_gusts_10m)} mph. Scent drifts ${dir16(c.wind_direction_10m + 180)}.</div></div></div>
      <p class="note">${age > 3 * 3600000 ? "Saved forecast from " : "Updated "}${fmtTime(new Date(wx.fetched))}${age > 86400000 ? ` on ${fmtShort(new Date(wx.fetched))}` : ""}, ${wx.loc.gps ? "at your location" : "at the map center"}. <button class="btn" style="min-height:34px;padding:0 10px" data-act="wx-refresh">Refresh</button></p></div>`;

    // stands that suit the wind now
    const sector = dir8(c.wind_direction_10m);
    const good = pins.filter((p) => WIND_TYPES.includes(p.type) && (p.winds || []).includes(sector));
    const rated = pins.filter((p) => WIND_TYPES.includes(p.type) && (p.winds || []).length).length;
    html += `<div class="sec"><h3>Stands for a ${sector} wind</h3>`;
    if (good.length) html += `<ul class="list">${good.map((p) => `<li><button class="item" data-act="open-pin" data-id="${p.id}">${typeIcon(PIN_TYPES[p.type])}<span class="meta"><b>${esc(pinName(p))}</b><small>Works in ${esc(p.winds.join(", "))}</small></span><span class="end">${fmtDist(distM(loc, p))}</span></button></li>`).join("")}</ul>`;
    else html += `<p class="empty">${rated ? "None of your rated stands list this wind." : "Edit a stand or blind and mark the winds it works in. Matching stands show up here."}</p>`;
    html += `</div>`;

    html += `<div class="sec"><h3>Next 18 hours</h3><div class="hours">`;
    for (let k = i; k < Math.min(h.time.length, i + 18); k++) {
      const t = new Date(h.time[k]);
      html += `<div class="hour ${k === i ? "now" : ""}"><div>${k === i ? "Now" : t.toLocaleTimeString([], { hour: "numeric" })}</div>${windArrow(h.wind_direction_10m[k])}<div>${dir8(h.wind_direction_10m[k])} ${Math.round(h.wind_speed_10m[k])}</div><div class="muted">${Math.round(h.temperature_2m[k])}°</div><div class="muted">${h.precipitation_probability[k] ?? 0}%</div></div>`;
    }
    html += `</div><p class="note">Wind from, mph, temperature, chance of precipitation.</p></div>`;

    html += `<div class="sec"><h3>7 days</h3><table class="days"><tbody>`;
    d.daily.time.forEach((day, k) => {
      const dt = parseYmd(day);
      if (dt < parseYmd(ymd(now))) return;
      html += `<tr><td>${k === d.daily.time.indexOf(ymd(now)) ? "Today" : dt.toLocaleDateString([], { weekday: "short" })}</td><td>${esc(WMO[d.daily.weather_code[k]] || "")}</td><td class="n">${dir8(d.daily.wind_direction_10m_dominant[k])} ${Math.round(d.daily.wind_speed_10m_max[k])}</td><td class="n">${Math.round(d.daily.temperature_2m_max[k])}° / ${Math.round(d.daily.temperature_2m_min[k])}°</td><td class="n">${d.daily.precipitation_probability_max[k] ?? 0}%</td></tr>`;
    });
    html += `</tbody></table></div>`;
  } else {
    html += `<div class="sec"><p class="empty">${navigator.onLine === false ? "No forecast saved yet. Open this tab once with signal." : "Loading forecast…"}</p></div>`;
  }
  // sun and moon (works offline)
  const lt = legalTimes(now, loc);
  const mt = SunCalc.getMoonTimes(noonOf(now), loc.lat, loc.lng);
  const mi = SunCalc.getMoonIllumination(now);
  const lightRows = [["First light (civil dawn)", lt.dawn, false], ["Legal shooting starts", lt.start, true], ["Sunrise", lt.sunrise, false],
    ["Sunset", lt.sunset, false], ["Last light (civil dusk)", lt.dusk, false], ["Legal shooting ends", lt.end, true]]
    .filter((r) => r[1] instanceof Date && !isNaN(r[1])).sort((a, b) => a[1] - b[1]);
  html += `<div class="sec"><h3>Light today</h3><div class="suntimes">
      ${lightRows.map(([label, t, legal]) => `<span class="${legal ? "legal" : ""}">${label}</span><span class="t ${legal ? "legal" : ""}">${fmtTime(t)}</span>`).join("")}
    </div>${now.getDay() === 0 ? `<p class="note">Sunday. No hunting in Massachusetts.</p>` : ""}</div>
    <div class="sec"><h3>Moon</h3><div class="suntimes">
      <span>${moonName(mi.phase)}</span><span class="t">${Math.round(mi.fraction * 100)}% lit</span>
      <span>Moonrise</span><span class="t">${mt.rise ? fmtTime(mt.rise) : "None today"}</span>
      <span>Moonset</span><span class="t">${mt.set ? fmtTime(mt.set) : "None today"}</span>
    </div></div>
    <p class="note">Forecast by Open-Meteo. Sun and moon times are calculated on the phone and work offline.</p>`;
  if (open || sheetKind !== "weather") openSheet("Wind and weather", html, { kind: "weather", tall: true });
  else $("#sheetBody").innerHTML = html;
}

/* scent cone */
let coneOn = !!prefs.cone, coneLayer = null;
function coneOrigin() {
  if (openPinId) { const p = pins.find((x) => x.id === openPinId); if (p && WIND_TYPES.includes(p.type)) return { lat: p.lat, lng: p.lng }; }
  return me ? { lat: me.lat, lng: me.lng } : map.getCenter();
}
function drawCone() {
  if (coneLayer) { map.removeLayer(coneLayer); coneLayer = null; }
  if (!coneOn) return;
  const w = currentWind();
  if (!w) return;
  const o = coneOrigin();
  const down = norm360(w.dir + 180);
  const spread = w.spd < 3 ? 70 : w.spd < 7 ? 35 : 22;   // light air swirls
  const len = clamp(150 + w.spd * 20, 150, 520);          // metres
  const pts = [[o.lat, o.lng]];
  for (let a = -spread; a <= spread + 0.01; a += spread / 6) { const q = destPoint(o, down + a, len); pts.push([q.lat, q.lng]); }
  coneLayer = L.polygon(pts, { color: "#FF6A13", weight: 1.5, dashArray: "4 4", fillColor: "#FF6A13", fillOpacity: 0.18, interactive: false }).addTo(map);
}
const drawConeThrottled = throttle(drawCone, 4000);
function setCone(on) {
  coneOn = on;
  prefs.cone = on;
  savePrefs();
  const b = $("#btnCone");
  b.classList.toggle("on", on);
  b.setAttribute("aria-pressed", String(on));
  if (on && !currentWind()) { toast("Loading wind…"); refreshWeather(true); }
  else if (on) { const w = currentWind(); toast(`Scent drifts ${dir16(w.dir + 180)} on a ${dir16(w.dir)} wind`); }
  drawCone();
}

/* ================= seasons ================= */
const zoneNumber = (z) => { const n = parseInt(String(z || ""), 10); return isNaN(n) ? null : n; };
function inShotgun(d) { const s = ymd(d); return REGS.shotgunWindows.some(([a, b]) => s >= a && s <= b); }
function seasonOpen(season, date, zoneNum) {
  if (date.getDay() === 0) return false;
  if (season.days && !season.days.includes(date.getDay())) return false;
  if (zoneNum && season.zones !== "all" && !season.zones.includes(zoneNum)) return false;
  const s = ymd(date);
  if (!season.ranges.some(([a, b]) => s >= a && s <= b)) return false;
  if (season.closedDuringShotgun && inShotgun(date)) return false;
  return true;
}
const seasonLabel = (s) => s.name + (s.waterfowlZone ? ` (${s.waterfowlZone})` : "");
const zonesLabel = (s) => (s.waterfowlZone ? `${s.waterfowlZone} waterfowl zone` : s.zones === "all" ? "All zones" : `Zones ${compactZones(s.zones)}`);
function compactZones(z) {
  const out = []; let a = z[0], b = z[0];
  for (let i = 1; i <= z.length; i++) {
    if (z[i] === b + 1) b = z[i];
    else { out.push(a === b ? `${a}` : `${a}–${b}`); a = b = z[i]; }
  }
  return out.join(", ");
}
function fmtRange([a, b]) {
  const A = parseYmd(a), B = parseYmd(b);
  const sameYear = A.getFullYear() === B.getFullYear();
  return `${A.toLocaleDateString([], { month: "short", day: "numeric", ...(sameYear ? {} : { year: "numeric" }) })} – ${B.toLocaleDateString([], { month: "short", day: "numeric", year: "numeric" })}`;
}
function groupedList(list) {
  const groups = new Map();
  for (const s of list) {
    if (!groups.has(s.group)) groups.set(s.group, new Map());
    const g = groups.get(s.group);
    if (!g.has(s.name)) g.set(s.name, []);
    if (s.waterfowlZone) g.get(s.name).push(s.waterfowlZone);
  }
  return `<ul>${[...groups].map(([group, names]) => `<li><b>${esc(group)}:</b> ${[...names].map(([n, z]) => esc(n) + (z.length ? ` (${esc(z.join(", "))})` : "")).join("; ")}</li>`).join("")}</ul>`;
}
function renderRegs(open) {
  const now = new Date(), today = ymd(now);
  const zn = zoneNumber(zoneNow);
  const loc = here();
  const lt = legalTimes(now, loc);
  const openToday = REGS.seasons.filter((s) => seasonOpen(s, now, zn));
  let html = `<div class="sec"><div class="today-card"><h3>${esc(fmtDay(now))}${zoneNow ? `, WMZ ${esc(zoneNow)}` : ""}</h3>`;
  if (now.getDay() === 0) {
    const nd = nextHuntDay(now);
    const tomorrow = REGS.seasons.filter((s) => seasonOpen(s, nd, zn));
    html += `<div class="big">No hunting today</div><p style="margin:6px 0 0">Sunday hunting is prohibited in Massachusetts.</p>`;
    if (tomorrow.length) html += `<p style="margin:10px 0 0">Open ${esc(nd.toLocaleDateString([], { weekday: "long" }))}:</p>${groupedList(tomorrow)}`;
  } else if (openToday.length) {
    html += `<div class="big">Open today</div>${groupedList(openToday)}`;
    html += `<p style="margin:10px 0 0">Legal hours ${fmtTime(lt.start)} to ${fmtTime(lt.end)}</p>`;
  } else {
    html += `<div class="big">Nothing open today</div>`;
  }
  if (!zoneNow) html += `<p style="margin:10px 0 0;font-size:14px">Zone unknown, so zone-limited seasons are included. Turn on location for your zone.</p>`;
  html += `</div></div>`;

  // upcoming within 30 days
  const soon = [];
  const limit = ymd(new Date(now.getTime() + 30 * 864e5));
  for (const s of REGS.seasons) {
    if (zn && s.zones !== "all" && !s.zones.includes(zn)) continue;
    for (const r of s.ranges) if (r[0] > today && r[0] <= limit) soon.push({ s, start: r[0] });
  }
  soon.sort((a, b) => (a.start < b.start ? -1 : 1));
  if (soon.length) {
    html += `<div class="sec"><h3>Opening in the next 30 days</h3>${soon.map(({ s, start }) => `<div class="season"><span class="st"></span><span class="nm">${esc(seasonLabel(s))}</span><span class="dt">${esc(parseYmd(start).toLocaleDateString([], { weekday: "short", month: "short", day: "numeric" }))}</span></div>`).join("")}</div>`;
  }

  const groups = [...new Set(REGS.seasons.map((s) => s.group))];
  for (const g of groups) {
    html += `<div class="sec"><h3>${esc(g)}</h3>`;
    for (const s of REGS.seasons.filter((x) => x.group === g)) {
      const isOpen = seasonOpen(s, now, zn) || (now.getDay() === 0 && s.ranges.some(([a, b]) => today >= a && today <= b) && (!zn || s.zones === "all" || s.zones.includes(zn)));
      const ranges = s.ranges.map((r) => `<span class="${r[1] < today ? "past" : ""}">${esc(fmtRange(r))}</span>`).join("<br>");
      html += `<div class="season ${isOpen ? "open" : ""}"><span class="st" aria-label="${isOpen ? "Open" : "Closed"}"></span><span class="nm">${esc(s.name)}</span><span class="dt">${ranges}</span>
        <span class="nt">${esc(zonesLabel(s))}${s.closedDuringShotgun ? ". Closed during shotgun deer season" : ""}${s.note ? `. ${esc(s.note)}` : ""}</span></div>`;
    }
    html += `</div>`;
  }
  html += `<div class="sec"><h3>Rules to remember</h3>${REGS.rules.map((r) => `<p class="rule"><b>${esc(r.title)}</b>${esc(r.text)}</p>`).join("")}</div>`;
  html += `<div class="sec links"><h3>Official sources</h3>${REGS.sources.map((s) => `<a href="${esc(s.url)}" target="_blank" rel="noopener">${esc(s.label)}</a>`).join("")}
    <p class="note">Dates checked against MassWildlife on ${esc(fmtShort(parseYmd(REGS.checked)))}, ${parseYmd(REGS.checked).getFullYear()}. This is a summary, not the law. Check the current abstracts before you hunt.</p></div>`;
  if (open || sheetKind !== "regs") openSheet("Seasons", html, { kind: "regs", tall: true });
  else $("#sheetBody").innerHTML = html;
}

/* ================= offline areas ================= */
let areasMem = null, areaOutlines = null;
async function getAreas() { if (!areasMem) areasMem = (await DB.all("areas")) || []; return areasMem; }
async function drawAreaOutlines() {
  if (areaOutlines) { map.removeLayer(areaOutlines); areaOutlines = null; }
  if (!prefs.overlays.areas) return;
  const areas = await getAreas();
  areaOutlines = L.layerGroup(areas.map((a) => L.rectangle([[a.bounds.s, a.bounds.w], [a.bounds.n, a.bounds.e]], { color: "#FFFFFF", weight: 2, dashArray: "3 6", fill: false, interactive: false, opacity: 0.85 }))).addTo(map);
}
const lng2x = (lng, n) => Math.floor(((lng + 180) / 360) * n);
const lat2y = (lat, n) => { const r = lat * toR; return Math.floor(((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * n); };
function tileJobs(b, layers, maxZoom) {
  const jobs = [];
  for (const id of layers) {
    const t = TILESETS[id];
    const zMin = Math.max(t.minZoom || 0, 10), zMax = Math.min(maxZoom, t.maxNative);
    for (let z = zMin; z <= zMax; z++) {
      const n = 2 ** z;
      const x0 = lng2x(b.w, n), x1 = lng2x(b.e, n), y0 = lat2y(b.n, n), y1 = lat2y(b.s, n);
      for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) jobs.push(`${id}/${z}/${x}/${y}`);
    }
  }
  return jobs;
}
function estimate(b, layers, maxZoom) {
  let tiles = 0, kb = 0;
  for (const id of layers) {
    const t = TILESETS[id];
    const zMin = Math.max(t.minZoom || 0, 10), zMax = Math.min(maxZoom, t.maxNative);
    for (let z = zMin; z <= zMax; z++) {
      const n = 2 ** z;
      const c = (lng2x(b.e, n) - lng2x(b.w, n) + 1) * (lat2y(b.s, n) - lat2y(b.n, n) + 1);
      tiles += c;
      kb += c * (t.kb || 15);
    }
  }
  return { tiles, mb: kb / 1024 };
}
const MAX_TILES = 30000;
let dlState = null, dlBox = null;
function clearDownloadBox() { if (dlBox) { map.removeLayer(dlBox); dlBox = null; } }
function boundsNow() { const b = map.getBounds(); return { s: b.getSouth(), w: b.getWest(), n: b.getNorth(), e: b.getEast() }; }

function renderDownload() {
  if (dlState && dlState.running) return;
  const b = boundsNow();
  clearDownloadBox();
  dlBox = L.rectangle([[b.s, b.w], [b.n, b.e]], { color: "#FF6A13", weight: 3, dashArray: "6 6", fill: false, interactive: false }).addTo(map);
  const sel = dlState?.layers || [currentBase, ...TILE_OVERLAYS.filter((id) => prefs.overlays[id])];
  const maxZoom = dlState?.maxZoom || 17;
  dlState = { bounds: b, layers: sel, maxZoom, features: dlState?.features ?? true, running: false };
  const choices = [...BASES, ...TILE_OVERLAYS];
  const est = estimate(b, sel, maxZoom);
  const tooBig = est.tiles > MAX_TILES;
  const html = `<div class="sec">
    <p class="note" style="margin-top:0">Saves the area inside the orange box: the whole screen, including what’s behind this panel.</p>
    <label class="f" for="dlName">Name</label>
    <input class="input" id="dlName" value="${esc(dlState.name || `Area saved ${fmtShort(new Date())}`)}" maxlength="50">
    <label class="f">Detail</label>
    <div class="seg" role="group" aria-label="Detail level">${[[16, "Standard"], [17, "Detailed"], [18, "Max"]].map(([z, l]) => `<button class="${maxZoom === z ? "on" : ""}" data-act="dl-zoom" data-z="${z}">${l}</button>`).join("")}</div>
    <label class="f">Layers</label>
    ${choices.map((id) => `<button class="toggle" data-act="dl-layer" data-id="${id}" aria-pressed="${sel.includes(id)}"><span class="t-text">${esc(TILESETS[id].label)}</span><span class="switch"></span></button>`).join("")}
    <button class="toggle" data-act="dl-features" aria-pressed="${dlState.features}"><span class="t-text">Owner details and safety zones<small>Lets you tap a parcel and see safety zones offline</small></span><span class="switch"></span></button>
    <p class="${tooBig ? "warn" : "note"}" id="dlEst">${est.tiles.toLocaleString()} tiles, about ${est.mb < 1 ? "<1" : Math.round(est.mb)} MB${tooBig ? ". That’s too many; zoom in or lower the detail." : ""}</p>
    <div class="actions"><button class="btn primary" data-act="dl-start" ${tooBig || !sel.length ? "disabled" : ""}>Download</button><button class="btn" data-act="tab" data-tab="layers">Back</button></div>
  </div>`;
  openSheet("Save for offline", html, { kind: "download" });
}
async function runDownload() {
  const st = dlState;
  st.name = ($("#dlName")?.value || "").trim() || `Area saved ${fmtShort(new Date())}`;
  if (estimate(st.bounds, st.layers, st.maxZoom).tiles > MAX_TILES) return;
  st.running = true;
  st.cancel = false;
  if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
  const jobs = tileJobs(st.bounds, st.layers, st.maxZoom);
  const total = jobs.length;
  let done = 0, failed = 0, bytes = 0;
  const keys = [];
  $("#sheetBody").innerHTML = `<div class="sec"><div class="big" id="dlPct">0%</div><div class="muted" id="dlTxt">Starting…</div><div class="bar"><i id="dlBar"></i></div>
    <div class="actions"><button class="btn" data-act="dl-cancel">Cancel</button></div><p class="note">Keep this screen open until it finishes.</p></div>`;
  const ui = throttle(() => {
    const pct = Math.round((done / total) * 100);
    const e1 = $("#dlPct"), e2 = $("#dlTxt"), e3 = $("#dlBar");
    if (e1) e1.textContent = `${pct}%`;
    if (e2) e2.textContent = `${done.toLocaleString()} of ${total.toLocaleString()} tiles, ${(bytes / 1048576).toFixed(1)} MB${failed ? `, ${failed} empty` : ""}`;
    if (e3) e3.style.width = `${pct}%`;
  }, 250);
  const cache = await caches.open(OFFLINE_TILES);
  const queue = jobs.slice();
  const worker = async () => {
    while (queue.length && !st.cancel) {
      const key = queue.pop();
      const [id, z, x, y] = key.split("/");
      const url = tileUrl(id, +z, +x, +y);
      try {
        if (!(await cache.match(url))) {
          let res;
          try { res = await fetch(url, { mode: "cors", credentials: "omit" }); }
          catch (e) { res = await fetch(url, { mode: "no-cors" }); }
          if (res.type !== "opaque" && !res.ok) throw new Error(String(res.status));
          if (res.type !== "opaque") { const len = +res.headers.get("content-length"); bytes += len || (await res.clone().blob()).size; }
          await cache.put(url, res);
        }
        keys.push(key);
      } catch (e) { failed++; }
      done++;
      ui();
    }
  };
  await Promise.all(Array.from({ length: 6 }, worker));
  if (st.cancel) {
    st.running = false;
    toast("Download canceled. Tiles already saved stay cached.");
    if (sheetKind === "download") renderLayers(true);
    return;
  }
  let feats = { parcels: [], openspace: [] };
  if (st.features) {
    const txt = $("#dlTxt"); if (txt) txt.textContent = "Saving owner and public-land details…";
    feats.parcels = await pageFeatures(SRC.parcels, st.bounds, PARCEL_FIELDS, 0.00001, 15000);
    feats.openspace = await pageFeatures(SRC.openspaceFS, st.bounds, OS_FIELDS, 0.00002, 5000);
    const sFailed = await saveSafetyForArea(st.bounds, (d, t) => { const e = $("#dlTxt"); if (e) e.textContent = `Saving safety zones (${d} of ${t})…`; });
    if (sFailed) toast("Some safety zones couldn’t be saved. Save the area again with better signal.", 4200);
    refreshSafety();
  }
  const area = { id: uid(), name: st.name, bounds: st.bounds, maxZoom: st.maxZoom, layers: st.layers, keys, tiles: keys.length, bytes, created: Date.now(), parcels: feats.parcels.length, openspace: feats.openspace.length };
  await DB.put("areas", area);
  if (st.features) await DB.put("kv", feats, "feat:" + area.id);
  areasMem = null;
  areaFeatCache.delete(area.id);
  dlState = null;
  drawAreaOutlines();
  toast(`Saved “${area.name}” for offline use`);
  if (sheetKind === "download") renderLayers(true);
}
async function pageFeatures(base, b, fields, simplify, cap, strict) {
  const out = [];
  const size = 1000;
  for (let off = 0; off < cap; off += size) {
    try {
      const fc = await getJSON(bboxQuery(base, b, fields, off, size, simplify), 30000);
      const fs = fc.features || [];
      out.push(...fs);
      if (fs.length < size) break;
    } catch (e) { if (strict) throw e; break; }
  }
  return out;
}
async function deleteArea(id) {
  const areas = await getAreas();
  const target = areas.find((a) => a.id === id);
  if (!target || !confirm(`Delete saved area “${target.name}”?`)) return;
  const keep = new Set();
  areas.filter((a) => a.id !== id).forEach((a) => a.keys.forEach((k) => keep.add(k)));
  const cache = await caches.open(OFFLINE_TILES);
  const drop = target.keys.filter((k) => !keep.has(k));
  for (let i = 0; i < drop.length; i += 200) {
    await Promise.all(drop.slice(i, i + 200).map((k) => { const [l, z, x, y] = k.split("/"); return cache.delete(tileUrl(l, +z, +x, +y)); }));
  }
  await DB.del("areas", id);
  await DB.del("kv", "feat:" + id);
  areaFeatCache.delete(id);
  areasMem = null;
  drawAreaOutlines();
  toast("Saved area deleted");
  renderLayers();
}

/* ================= safety zones ================= */
// Red buffers where Massachusetts law limits hunting: 150 ft from roads and 500 ft from
// homes. Each road or building is traced with a line exactly twice the buffer distance
// wide, rescaled at every zoom, and drawn opaque inside a translucent pane so overlaps
// merge into one even shade.
const SAFE = {
  roads: "https://services1.arcgis.com/hGdibHYSPO59RG1h/arcgis/rest/services/MassDOTRoads_gdb/FeatureServer/0",
  buildings: "https://services1.arcgis.com/hGdibHYSPO59RG1h/arcgis/rest/services/Building_Structures/FeatureServer/0",
  minZoom: 15, tileZ: 14, roadFt: 150, homeFt: 500, maxAgeDays: 60, color: "#E0201B",
};
const FT_M = 0.3048;
const safeTiles = new Map();      // "x:y" -> { data, layers }
const safeLoading = new Map();    // "x:y" -> promise
let safeRenderers = null, safeWarned = false;
const x2lng = (x, n) => (x / n) * 360 - 180;
const y2lat = (y, n) => Math.atan(Math.sinh(Math.PI - (2 * Math.PI * y) / n)) / toR;

function initSafePanes() {
  const p = map.createPane("safe");
  p.style.zIndex = 410;
  p.style.opacity = 0.42;
  p.style.pointerEvents = "none";
  const r = L.canvas({ pane: "safe", padding: 0.1 });
  safeRenderers = { dirt: r, main: r };
}
function safeWeights() {
  const pxPerM = (256 * Math.pow(2, map.getZoom())) / (40075016.686 * Math.cos(map.getCenter().lat * toR));
  return { road: 2 * SAFE.roadFt * FT_M * pxPerM, home: 2 * SAFE.homeFt * FT_M * pxPerM };
}
// DOR use codes: 101-129 residential (except 106, accessory land), 0xx mixed use with a residential part
function isResidential(p) {
  const c3 = String(p.USE_CODE || "").replace(/[^0-9]/g, "").slice(0, 3);
  if (/^1[0-2]\d$/.test(c3) && c3 !== "106") return true;
  if (/^0\d\d$/.test(c3) && c3.slice(1).includes("1")) return true;
  return /RESID|SINGLE|FAMILY|CONDO|MOBILE|DWELL|HOUSE|APART|MULTI/.test(String(p.USE_DESC || "").toUpperCase());
}
const ringBox = (ring) => ring.reduce((b, [x, y]) => [Math.min(b[0], x), Math.min(b[1], y), Math.max(b[2], x), Math.max(b[3], y)], [Infinity, Infinity, -Infinity, -Infinity]);
const linesOf = (g) => (!g ? [] : g.type === "LineString" ? [g.coordinates] : g.type === "MultiLineString" ? g.coordinates : []);
const toLL = (coords) => coords.map(([x, y]) => [+y.toFixed(6), +x.toFixed(6)]);

async function fetchSafeTile(x, y) {
  const n = 2 ** SAFE.tileZ;
  const b = { w: x2lng(x, n), e: x2lng(x + 1, n), n: y2lat(y, n), s: y2lat(y + 1, n) };
  // reach 160 m past the tile edge so zones from just-outside houses and roads still show
  const padLat = 160 / 111320, padLng = 160 / (111320 * Math.cos(((b.n + b.s) / 2) * toR));
  const q = { w: b.w - padLng, e: b.e + padLng, s: b.s - padLat, n: b.n + padLat };
  const [roads, parcels, bldgs] = await Promise.all([
    pageFeatures(SAFE.roads, q, "SURFACE_TP", 0.00002, 20000, true),
    pageFeatures(SRC.parcels, q, "USE_CODE,USE_DESC", 0.00002, 20000, true),
    pageFeatures(SAFE.buildings, q, "AREA_SQ_FT", 0.00001, 20000, true),
  ]);
  const data = { t: Date.now(), paved: [], dirt: [], homes: [] };
  for (const f of roads) {
    const dirt = [1, 2].includes(Number(f.properties && f.properties.SURFACE_TP)); // earth, gravel
    for (const line of linesOf(f.geometry)) (dirt ? data.dirt : data.paved).push(toLL(line));
  }
  // bucket residential parcels into a grid so each building only checks parcels near it
  const CELL = 0.002, grid = new Map();
  for (const f of parcels) {
    if (!f.geometry || !isResidential(f.properties || {})) continue;
    const r = { g: f.geometry, bb: ringBox(polysOf(f.geometry).flat(2)) };
    for (let gx = Math.floor(r.bb[0] / CELL); gx <= Math.floor(r.bb[2] / CELL); gx++) {
      for (let gy = Math.floor(r.bb[1] / CELL); gy <= Math.floor(r.bb[3] / CELL); gy++) {
        const k = gx + ":" + gy;
        if (!grid.has(k)) grid.set(k, []);
        grid.get(k).push(r);
      }
    }
  }
  for (const f of bldgs) {
    for (const poly of polysOf(f.geometry)) {
      const ring = poly[0];
      if (!ring || ring.length < 3) continue;
      const cx = ring.reduce((t, c) => t + c[0], 0) / ring.length, cy = ring.reduce((t, c) => t + c[1], 0) / ring.length;
      const near = grid.get(Math.floor(cx / CELL) + ":" + Math.floor(cy / CELL)) || [];
      const home = near.some((r) => cx >= r.bb[0] && cx <= r.bb[2] && cy >= r.bb[1] && cy <= r.bb[3] && geomContains(r.g, cx, cy));
      if (home) data.homes.push(toLL(ring));
    }
  }
  return data;
}
function drawSafeTile(key) {
  const st = safeTiles.get(key);
  if (!st || st.layers || !st.data) return;
  const w = safeWeights();
  const g = L.layerGroup();
  const line = (pts, opacity) => { const l = L.polyline(pts, { renderer: safeRenderers.main, color: SAFE.color, weight: w.road, opacity, lineCap: "round", lineJoin: "round", interactive: false, smoothFactor: 1.5 }); l._safe = "road"; g.addLayer(l); };
  st.data.dirt.forEach((pts) => line(pts, 0.55));
  st.data.paved.forEach((pts) => line(pts, 1));
  st.data.homes.forEach((ring) => {
    const p = L.polygon(ring, { renderer: safeRenderers.main, color: SAFE.color, weight: w.home, opacity: 1, fill: true, fillColor: SAFE.color, fillOpacity: 1, lineJoin: "round", interactive: false });
    p._safe = "home";
    g.addLayer(p);
  });
  g.addTo(map);
  st.layers = g;
}
function undrawSafeTile(key) {
  const st = safeTiles.get(key);
  if (st && st.layers) { map.removeLayer(st.layers); st.layers = null; }
}
async function loadSafeTile(x, y) {
  const key = `${x}:${y}`;
  if (safeTiles.has(key)) return safeTiles.get(key);
  if (safeLoading.has(key)) return safeLoading.get(key);
  const job = (async () => {
    let data = await DB.get("kv", `safe:${SAFE.tileZ}:${key}`).catch(() => null);
    const stale = !data || Date.now() - data.t > SAFE.maxAgeDays * 864e5;
    if (stale && navigator.onLine !== false) {
      try {
        data = await fetchSafeTile(x, y);
        await DB.put("kv", data, `safe:${SAFE.tileZ}:${key}`).catch(() => {});
      } catch (e) {
        if (!data && !safeWarned) { safeWarned = true; toast("Couldn’t load safety zones for part of the map. They’ll retry when you move the map.", 4200); }
      }
    }
    safeLoading.delete(key);
    if (!data) return null;
    const st = { data, layers: null };
    safeTiles.set(key, st);
    return st;
  })();
  safeLoading.set(key, job);
  return job;
}
function visibleSafeTiles(pad = 0) {
  const b = map.getBounds(), n = 2 ** SAFE.tileZ;
  const x0 = lng2x(b.getWest(), n) - pad, x1 = lng2x(b.getEast(), n) + pad;
  const y0 = lat2y(b.getNorth(), n) - pad, y1 = lat2y(b.getSouth(), n) + pad;
  const out = [];
  for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) out.push([x, y]);
  return out;
}
let safeRefreshing = false;
async function refreshSafety() {
  if (!safeRenderers) return;
  const on = !!prefs.overlays.safety && map.getZoom() >= SAFE.minZoom;
  map.getPane("safe").style.display = on ? "" : "none";
  if (!on) return;
  const want = visibleSafeTiles();
  const keep = new Set(visibleSafeTiles(1).map(([x, y]) => `${x}:${y}`));
  for (const key of safeTiles.keys()) if (!keep.has(key)) undrawSafeTile(key);
  if (safeRefreshing) return;
  safeRefreshing = true;
  try {
    for (const [x, y] of want) {
      const st = await loadSafeTile(x, y);
      if (st && prefs.overlays.safety && map.getZoom() >= SAFE.minZoom) drawSafeTile(`${x}:${y}`);
    }
  } finally { safeRefreshing = false; }
}
function updateSafeWeights() {
  if (!safeRenderers) return;
  const w = safeWeights();
  for (const st of safeTiles.values()) {
    if (!st.layers) continue;
    st.layers.eachLayer((l) => l.setStyle({ weight: l._safe === "home" ? w.home : w.road }));
  }
}
const refreshSafetySoon = (() => { let t; return () => { clearTimeout(t); t = setTimeout(refreshSafety, 350); }; })();

// distance from a point to the nearest home and roads, using whatever data is loaded
function safetyAt(pt) {
  const n = 2 ** SAFE.tileZ;
  const st = safeTiles.get(`${lng2x(pt.lng, n)}:${lat2y(pt.lat, n)}`);
  if (!st || !st.data) return null;
  const kx = 111320 * Math.cos(pt.lat * toR), ky = 110540;
  const xy = ([la, ln]) => [(ln - pt.lng) * kx, (la - pt.lat) * ky];
  const segDist = (a, b) => {
    const dx = b[0] - a[0], dy = b[1] - a[1], L2 = dx * dx + dy * dy;
    const t = L2 ? clamp(-(a[0] * dx + a[1] * dy) / L2, 0, 1) : 0;
    return Math.hypot(a[0] + t * dx, a[1] + t * dy);
  };
  const nearestLine = (lines) => {
    let best = Infinity;
    for (const ln of lines) for (let i = 1; i < ln.length; i++) best = Math.min(best, segDist(xy(ln[i - 1]), xy(ln[i])));
    return best;
  };
  let home = Infinity;
  for (const ring of st.data.homes) {
    const pts = ring.map(xy);
    if (ringHit(pts, 0, 0)) { home = 0; break; }
    for (let i = 1; i < pts.length; i++) home = Math.min(home, segDist(pts[i - 1], pts[i]));
  }
  return { home, paved: nearestLine(st.data.paved), dirt: nearestLine(st.data.dirt) };
}
async function saveSafetyForArea(b, onProgress) {
  const n = 2 ** SAFE.tileZ;
  const tiles = [];
  for (let x = lng2x(b.w, n); x <= lng2x(b.e, n); x++) for (let y = lat2y(b.n, n); y <= lat2y(b.s, n); y++) tiles.push([x, y]);
  let done = 0, failed = 0;
  for (const [x, y] of tiles) {
    const key = `${x}:${y}`;
    try {
      const have = await DB.get("kv", `safe:${SAFE.tileZ}:${key}`).catch(() => null);
      if (!have || Date.now() - have.t > 7 * 864e5) {
        const data = await fetchSafeTile(x, y);
        await DB.put("kv", data, `safe:${SAFE.tileZ}:${key}`);
        undrawSafeTile(key);
        safeTiles.set(key, { data, layers: null });
      }
    } catch (e) { failed++; }
    onProgress && onProgress(++done, tiles.length);
  }
  return failed;
}

/* ================= layers panel ================= */
const isStandalone = () => window.matchMedia("(display-mode: standalone)").matches || navigator.standalone === true;
async function renderLayers(open) {
  const areas = await getAreas();
  let storage = "";
  try {
    if (navigator.storage && navigator.storage.estimate) {
      const e = await navigator.storage.estimate();
      storage = `Using ${(e.usage / 1048576).toFixed(0)} MB of about ${(e.quota / 1073741824).toFixed(1)} GB available to the app.`;
    }
  } catch (e) { /* ignore */ }
  const ov = (id, label, sub) => `<button class="toggle" data-act="overlay" data-id="${id}" aria-pressed="${!!prefs.overlays[id]}"><span class="t-text">${label}${sub ? `<small>${sub}</small>` : ""}</span><span class="switch"></span></button>`;
  let html = "";
  if (!CAP && /android/i.test(navigator.userAgent)) {
    html += `<div class="sec"><div class="warn">There’s an Android app that keeps recording and sharing with the screen off. <a href="${ANDROID_APK}" style="font-weight:700">Download Greylock.apk</a>, open it, and allow your browser to install apps if asked.</div></div>`;
  }
  if (!CAP && !isStandalone() && /iphone|ipad|ipod/i.test(navigator.userAgent)) {
    html += `<div class="sec"><div class="warn">For full screen and offline use, tap Share, then “Add to Home Screen”, and open Greylock from there.</div></div>`;
  }
  html += `<div class="sec"><h3>Base map</h3><div class="bases">${BASES.map((id) => `<button class="${currentBase === id ? "on" : ""}" data-act="base" data-id="${id}" aria-pressed="${currentBase === id}"><div class="swatch" style="background:${TILESETS[id].swatch}"></div><span>${esc(TILESETS[id].label)}</span></button>`).join("")}</div></div>
    <div class="sec"><h3>On the map</h3>
      ${ov("openspace", "Public and conservation land", "Shaded by owner. Tap any spot for details")}
      <div class="legend"><span><i style="background:#04DB00"></i>MassWildlife</span><span><i style="background:#008200"></i>DCR parks and forests</span><span><i style="background:#3DF2BC"></i>DCR water supply</span><span><i style="background:#F8A6FF"></i>Town</span><span><i style="background:#6280BD"></i>Federal</span><span><i style="background:#C900DB"></i>Land trust</span><span><i style="background:#FFAE00"></i>Private, restricted</span></div>
      ${ov("parcels", "Property lines", "Visible when zoomed in close")}
      ${ov("lidar", "LiDAR hillshade", "Shows benches, draws, stone walls and old roads")}
      ${ov("labels", "Roads and labels")}
      ${ov("safety", "Safety zones", "150 ft from roads, 500 ft from homes. Zoom in close to see them")}
      <div class="legend"><span><i style="background:rgba(224,32,27,.6)"></i>Paved road or home</span><span><i style="background:rgba(224,32,27,.25)"></i>Dirt or gravel road</span></div>
      ${ov("wmz", "Wildlife Management Zones")}
      ${ov("areas", "Outlines of saved areas")}
    </div>
    <div class="sec"><h3>Display</h3>
      <div class="seg" role="group" aria-label="Color theme">${[["auto", "Auto"], ["light", "Day"], ["dark", "Dark"], ["night", "Red night"]].map(([k, l]) => `<button class="${prefs.theme === k ? "on" : ""}" data-act="theme" data-theme="${k}">${l}</button>`).join("")}</div>
      <p class="note">Red night dims the map and turns everything red so your eyes stay adjusted before first light.</p>
      <button class="toggle" data-act="compass" aria-pressed="${compassOn}"><span class="t-text">Compass heading<small>Shows which way you face on the location dot and guide arrow</small></span><span class="switch"></span></button>
    </div>
    <div class="sec"><h3>Offline maps</h3>
      <p class="note" style="margin-top:0">Save an area while you have signal. Saved areas keep the map, property lines and owner details working with no service.</p>
      <div class="actions"><button class="btn primary" data-act="dl-open">Save this view for offline</button></div>
      ${areas.length ? `<ul class="list" style="margin-top:8px">${areas.sort((a, b) => b.created - a.created).map((a) => `<li><div class="item"><span class="meta"><b>${esc(a.name)}</b><small>${a.tiles.toLocaleString()} tiles, ${(a.bytes / 1048576).toFixed(0)} MB${a.parcels ? `, ${a.parcels.toLocaleString()} parcels` : ""}</small></span><span class="row"><button class="btn" style="min-height:40px;padding:0 12px" data-act="area-go" data-id="${a.id}">Show</button><button class="btn danger" style="min-height:40px;padding:0 12px" data-act="area-del" data-id="${a.id}">Delete</button></span></div></li>`).join("")}</ul>` : ""}
      ${storage ? `<p class="note">${storage}</p>` : ""}
    </div>
    <div class="sec"><h3>Your pins and tracks</h3>
      <p class="note" style="margin-top:0">Everything is stored only on this phone. Back up now and then.</p>
      <div class="actions"><button class="btn" data-act="export-gpx">Export GPX</button><button class="btn" data-act="backup">Back up</button><label class="btn">Restore<input type="file" accept=".json,application/json" id="restoreFile" class="vh"></label></div>
    </div>
    <p class="note">Map data from MassGIS (parcels, 2025 imagery, LiDAR, basemap), EEA open space, MassWildlife zones and the USGS National Map. Forecasts from Open-Meteo.</p>`;
  if (open || sheetKind !== "layers") openSheet("Layers", html, { kind: "layers", tall: true });
  else $("#sheetBody").innerHTML = html;
  const rf = $("#restoreFile");
  if (rf) rf.addEventListener("change", (e) => restore(e.target.files && e.target.files[0]));
}

/* ================= export, backup ================= */
const xml = (s) => esc(s).replace(/&#39;/g, "&apos;");
function gpx(pinList, trackList) {
  let out = `<?xml version="1.0" encoding="UTF-8"?>\n<gpx version="1.1" creator="Greylock" xmlns="http://www.topografix.com/GPX/1/1">\n`;
  for (const p of pinList) {
    out += `<wpt lat="${p.lat.toFixed(6)}" lon="${p.lng.toFixed(6)}"><time>${new Date(p.created).toISOString()}</time><name>${xml(pinName(p))}</name>${p.notes ? `<desc>${xml(p.notes)}</desc>` : ""}<type>${xml(PIN_TYPES[p.type]?.label || p.type)}</type></wpt>\n`;
  }
  for (const t of trackList) {
    out += `<trk><name>${xml(t.name)}</name><trkseg>\n`;
    for (const q of t.points) out += `<trkpt lat="${q[0]}" lon="${q[1]}">${q[2] != null ? `<ele>${q[2]}</ele>` : ""}${q[3] ? `<time>${new Date(q[3]).toISOString()}</time>` : ""}</trkpt>\n`;
    out += `</trkseg></trk>\n`;
  }
  return out + `</gpx>\n`;
}
async function saveFile(name, text, type) {
  const blob = new Blob([text], { type });
  try {
    const file = new File([blob], name, { type });
    if (navigator.canShare && navigator.canShare({ files: [file] })) { await navigator.share({ files: [file], title: name }); return; }
  } catch (e) { if (e.name === "AbortError") return; }
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = name;
  document.body.appendChild(a);
  a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 3000);
}
const blobToDataURL = (b) => new Promise((res) => { const r = new FileReader(); r.onload = () => res(r.result); r.readAsDataURL(b); });
async function fullTracks() {
  const out = [];
  for (const t of await listAllTracks()) { const full = await loadTrack(t.id); if (full) out.push(full); }
  return out;
}
const mineOnly = () => pins.filter((p) => !isOthers(p));
async function exportGpx() {
  await saveFile(`greylock-${ymd(new Date())}.gpx`, gpx(mineOnly(), await fullTracks()), "application/gpx+xml");
}
async function backup() {
  const tracks = (await fullTracks()).map(({ src, ...t }) => t);
  const photos = {};
  const list = mineOnly();
  for (const p of list) { const b = await pinPhoto(p); if (b) photos[p.id] = await blobToDataURL(b); }
  const data = { app: "greylock", version: 1, exported: new Date().toISOString(), pins: list.map(({ src, ...p }) => p), tracks, photos };
  await saveFile(`greylock-backup-${ymd(new Date())}.json`, JSON.stringify(data), "application/json");
}
async function restore(file) {
  if (!file) return;
  try {
    const data = JSON.parse(await file.text());
    if (data.app !== "greylock") throw new Error("not a Greylock backup");
    let n = 0;
    for (const p of data.pins || []) {
      const { src, ...clean } = p;
      await DB.put("pins", clean);
      if (data.photos && data.photos[p.id]) await DB.put("photos", await (await fetch(data.photos[p.id])).blob(), p.id);
      n++;
    }
    for (const t of data.tracks || []) await DB.put("tracks", t);
    await loadPins();
    toast(`Restored ${n} pins and ${(data.tracks || []).length} tracks`);
  } catch (e) {
    toast("That file isn't a Greylock backup");
  }
}

/* ================= actions ================= */
document.addEventListener("click", async (e) => {
  const el = e.target.closest("[data-act]");
  if (!el) return;
  const a = el.dataset.act, id = el.dataset.id;
  switch (a) {
    case "tab": return showTab(el.dataset.tab);
    case "close-sheet": return closeSheet();
    case "locate":
      if (!me) { toast("Waiting for GPS…"); startGPS(); return; }
      follow = !follow;
      el.classList.toggle("follow", follow);
      if (follow) map.setView([me.lat, me.lng], Math.max(map.getZoom(), 16));
      toast(follow ? "Following your location" : "Stopped following");
      return;
    case "cone": return setCone(!coneOn);
    case "pocket": return enterPocket();
    case "drop-pin": closeSheet(); return newPinAt(map.getCenter(), "stand");
    case "pin-me": if (me) return newPinAt({ lat: me.lat, lng: me.lng }, "stand"); return;
    case "pin-here": return newPinAt({ lat: +el.dataset.lat, lng: +el.dataset.lng }, "stand");
    case "guide-here": return startGuide({ lat: +el.dataset.lat, lng: +el.dataset.lng, name: "Marked spot" });
    case "guide-pin": { const p = pins.find((x) => x.id === id); if (p) startGuide({ lat: p.lat, lng: p.lng, name: pinName(p), id: p.id }); return; }
    case "stop-guide": stopGuide(); return toast("Stopped guiding");
    case "copy": return copyText(el.dataset.text);
    case "open-pin": {
      const p = pins.find((x) => x.id === id);
      if (p) { map.setView([p.lat, p.lng], Math.max(map.getZoom(), 16)); showPin(id); }
      return;
    }
    case "pin-filter": renderPins.filter = el.dataset.type; return renderPins();
    case "edit-pin": return editPin(id);
    case "pin-type":
      readEditorFields();
      editing.pin.type = el.dataset.type;
      (editing.isNew ? editing.temp : pinMarkers.get(editing.pin.id)).setIcon(pinIcon({ ...editing.pin }));
      return renderEditor();
    case "wind-toggle": {
      const d = el.dataset.dir, w = editing.pin.winds;
      const i = w.indexOf(d);
      if (i >= 0) w.splice(i, 1); else w.push(d);
      w.sort((x, y) => DIRS8.indexOf(x) - DIRS8.indexOf(y));
      el.classList.toggle("on", i < 0);
      el.setAttribute("aria-pressed", String(i < 0));
      return;
    }
    case "photo-remove": readEditorFields(); editing.photo = null; return renderEditor();
    case "pin-private":
      readEditorFields();
      editing.pin.private = !editing.pin.private;
      return renderEditor();
    case "pin-game": {
      readEditorFields();
      const g = el.dataset.game, list = pinGames(editing.pin);
      editing.pin.game = list.includes(g) ? list.filter((x) => x !== g) : [...list, g];
      return renderEditor();
    }
    case "pin-game-filter":
      prefs.pinGame = el.dataset.game || "";
      savePrefs();
      refreshPins();
      return renderPins();
    case "pin-game-clear":
      prefs.pinGame = "";
      savePrefs();
      return refreshPins();
    case "pin-save": return savePin();
    case "auth-mode": renderGroup.mode = el.dataset.mode; return renderGroup();
    case "auth-submit": return authSubmit();
    case "auth-reset": {
      const email = ($("#authEmail") || {}).value || "";
      if (!email.trim()) return showErr("authErr", "Enter your email first, then tap Forgot password.");
      try { await Cloud.resetPassword(email.trim()); toast("Check your email for a reset link", 3600); } catch (err) { showErr("authErr", friendlyError(err)); }
      return;
    }
    case "auth-signout":
      if (share.on) stopAllSharing();
      await Cloud.signOut();
      return toast("Signed out");
    case "group-create": {
      try { await Cloud.createGroup(($("#groupName").value || "").trim()); $("#sheetBody").scrollTop = 0; toast("Group created. Send the invite code to your crew."); }
      catch (err) { showErr("groupErr", friendlyError(err)); }
      return;
    }
    case "group-join": {
      try { await Cloud.joinGroup($("#joinCode").value); $("#sheetBody").scrollTop = 0; toast("You’re in"); }
      catch (err) {
        showErr("groupErr", friendlyError(err));
        if (err.code === "group-missing") {
          const box = $("#groupErr");
          if (box) box.insertAdjacentHTML("beforeend", `<div class="actions" style="margin-top:8px"><button class="btn primary" data-act="group-restore" data-code="${esc(err.groupCode)}">Restore this group</button></div>`);
        }
      }
      return;
    }
    case "group-share": {
      const g = Cloud.state.group;
      if (!g) return;
      const code = `${g.id.slice(0, 4)}-${g.id.slice(4)}`;
      try { await navigator.share({ title: "Join my Greylock group", text: `Join “${g.name}” in Greylock with invite code ${code}: ${location.origin}${location.pathname}` }); } catch (err) { /* closed */ }
      return;
    }
    case "group-remove": {
      const g = Cloud.state.group, who = (g.names || {})[el.dataset.uid] || "this member";
      if (!confirm(`Remove ${who} from the group?`)) return;
      try { await Cloud.removeMember(el.dataset.uid); } catch (err) { toast(friendlyError(err), 4000); }
      return;
    }
    case "group-lock":
      try { await Cloud.setLocked(!Cloud.state.group.locked); } catch (err) { toast(friendlyError(err), 4000); }
      return;
    case "group-leave": {
      const g = Cloud.state.group;
      const owner = g.ownerUid === Cloud.uid();
      if (!confirm(owner
        ? `Delete “${g.name}” for everyone?\n\nIts chat and location sharing end. Shared pins aren’t affected.`
        : `Leave “${g.name}”?\n\nYou’ll stop seeing its chat and locations.${Cloud.state.groups.size === 1 ? " It’s your last group, so you’ll also stop seeing other people’s shared pins (yours stay)." : ""}`)) return;
      if (share.groups.includes(g.id)) setSharing(false, g.id);
      toast(owner ? "Deleting group…" : "Leaving group…");
      try {
        const r = await Cloud.leaveGroup(g.id);
        const kept = r.kept ? ` ${r.kept} of your pin${r.kept === 1 ? "" : "s"} ${Cloud.state.poolOk ? "moved to the shared pins" : owner ? "moved to your private pins" : "copied to your private pins"}.` : "";
        toast((owner ? "Group deleted." : "You left the group.") + kept, 4200);
      } catch (err) { toast(friendlyError(err), 4000); }
      return;
    }
    case "group-restore": {
      const code = el.dataset.code;
      const past = ((Cloud.state.profile || {}).pastGroups || {})[code];
      const name = past ? past.name : prompt("Name for the restored group", "Restored group");
      if (name === null) return;
      try {
        await Cloud.restoreGroup(code, name);
        $("#sheetBody").scrollTop = 0;
        toast("Group restored. Its saved pins will reappear, and you can share the code again.", 4200);
      } catch (err) { showErr("groupErr", friendlyError(err)); }
      return;
    }
    case "share-toggle": { const gid = Cloud.activeId(); return setSharing(!share.groups.includes(gid), gid); }
    case "share-stop-all": return stopAllSharing();
    case "group-switch": {
      Cloud.switchGroup(el.dataset.gid);
      $("#sheetBody").scrollTop = 0;
      toast(`Showing ${groupName(el.dataset.gid)}`);
      return;
    }
    case "mate-go": { const l = Cloud.state.live.find((x) => x.uid === el.dataset.uid); if (l) { closeSheet(); map.setView([l.lat, l.lng], Math.max(map.getZoom(), 16)); showMate(l.uid); } return; }
    case "guide-mate": { const l = Cloud.state.live.find((x) => x.uid === el.dataset.uid); if (l) startGuide({ lat: l.lat, lng: l.lng, name: firstName(l.name), uid: l.uid }); return; }
    case "move-local": return moveLocalToAccount();
    case "name-edit": renderGroup.editName = true; renderGroup(); setTimeout(() => $("#nameInput") && $("#nameInput").focus(), 50); return;
    case "name-cancel": renderGroup.editName = false; return renderGroup();
    case "name-save": {
      const n = ($("#nameInput").value || "").trim();
      if (!n) return showErr("nameErr", "Enter a name so your group knows who you are.");
      try {
        await Cloud.rename(n);
        renderGroup.editName = false;
        if (share.on) maybeSendLive(true);
        toast("Name updated");
        renderGroup();
      } catch (err) { showErr("nameErr", friendlyError(err)); }
      return;
    }
    case "account-delete": {
      if (!confirm("Delete your account? Your private pins, tracks and shared pins are removed for good.")) return;
      const pw = prompt("Enter your password to confirm");
      if (!pw) return;
      try { if (share.on) stopAllSharing(); await Cloud.deleteAccount(pw); toast("Account deleted"); }
      catch (err) { toast(friendlyError(err), 4200); }
      return;
    }
    case "pin-delete": return deletePin();
    case "rec-start": await startRec(); return renderTracks();
    case "rec-stop": await stopRec(); return renderTracks();
    case "awake-toggle":
      prefs.keepAwake = !prefs.keepAwake; savePrefs();
      el.setAttribute("aria-pressed", String(prefs.keepAwake));
      if (rec) keepAwake(prefs.keepAwake);
      return;
    case "track-toggle": await toggleTrack(id, !shownTracks.has(id)); return renderTracks();
    case "track-more": renderTracks.menu = renderTracks.menu === id ? null : id; return renderTracks();
    case "track-zoom": case "track-gpx": case "track-rename": case "track-delete": return trackAction(a, id);
    case "wx-refresh": return refreshWeather(true);
    case "base": setBase(id); return renderLayers();
    case "overlay": setOverlay(id, !prefs.overlays[id]); el.setAttribute("aria-pressed", String(!!prefs.overlays[id])); return;
    case "theme": prefs.theme = el.dataset.theme; savePrefs(); applyTheme(); return renderLayers();
    case "compass":
      if (compassOn) disableCompass(); else await enableCompass();
      el.setAttribute("aria-pressed", String(compassOn));
      return;
    case "dl-open": dlState = null; return renderDownload();
    case "dl-zoom": dlState.maxZoom = +el.dataset.z; dlState.name = $("#dlName").value; return renderDownload();
    case "dl-layer": {
      const s = dlState.layers, i = s.indexOf(id);
      if (i >= 0) s.splice(i, 1); else s.push(id);
      dlState.name = $("#dlName").value;
      return renderDownload();
    }
    case "dl-features": dlState.features = !dlState.features; dlState.name = $("#dlName").value; return renderDownload();
    case "dl-start": return runDownload();
    case "dl-cancel": if (dlState) dlState.cancel = true; return;
    case "area-go": {
      const ar = (await getAreas()).find((x) => x.id === id);
      if (ar) { closeSheet(); map.fitBounds([[ar.bounds.s, ar.bounds.w], [ar.bounds.n, ar.bounds.e]]); }
      return;
    }
    case "area-del": return deleteArea(id);
    case "export-gpx": return exportGpx();
    case "backup": return backup();
    case "search-pick": {
      const list = el.dataset.recent ? recentSearches() : search.results || [];
      const r = list[+el.dataset.i];
      if (r) pickSearch(r);
      return;
    }
    case "search-clear-recent": try { localStorage.removeItem(RECENT_KEY); } catch (err) { /* ignore */ } return renderSearch();
    case "search-mark-go": if (searchMark) { flyTo(searchMark); if (!AREA_KINDS.has(searchMark.kind)) showLandInfo(L.latLng(searchMark.lat, searchMark.lng), { title: searchMark.name }); } return;
    case "search-mark-clear": return clearSearchMark();
    case "chat-group": chatDraft = ($("#chatInput") || {}).value || ""; return openChat(el.dataset.gid);
    case "chat-earlier": {
      el.disabled = true;
      el.textContent = "Loading…";
      renderChat.keepTop = true;
      try { await Cloud.loadEarlier(chatGid); } catch (err) { toast("Couldn’t load earlier messages"); renderChat(); }
      return;
    }
    case "chat-share-spot": {
      if (!me) { toast("Waiting for GPS to find you…"); startGPS(); return; }
      return sendChatMessage({ spot: { lat: me.lat, lng: me.lng, acc: me.acc } });
    }
    case "chat-spot": {
      const m = chatAll(el.dataset.gid).find((x) => x.id === el.dataset.id);
      if (!m || !m.spot) return;
      const label = m.spot.label || `${firstName(m.name)}’s spot`;
      setSearchMark({ kind: "coord", name: label, lat: m.spot.lat, lng: m.spot.lng, zoom: 17 });
      map.setView([m.spot.lat, m.spot.lng], Math.max(map.getZoom(), 16));
      return showLandInfo(L.latLng(m.spot.lat, m.spot.lng), { title: label });
    }
    case "chat-own": {
      if (e.target.closest("a")) return;
      const m = chatAll(chatGid).find((x) => x.id === el.dataset.id);
      if (!m || !confirm(m.uid === Cloud.uid() ? "Delete this message for everyone?" : `Delete ${firstName(m.name)}’s message for everyone?`)) return;
      Cloud.deleteChat(chatGid, m.id).catch((err) => toast(friendlyError(err), 4000));
      return;
    }
    case "chat-alerts": return setChatAlerts(!prefs.chatAlerts);
    case "measure": return measure.on ? stopMeasure() : startMeasure();
    case "m-add": return addMeasurePoint(map.getCenter());
    case "m-me":
      if (!me) { toast("Waiting for GPS to find you…"); startGPS(); return; }
      addMeasurePoint(L.latLng(me.lat, me.lng));
      return;
    case "m-undo": return undoMeasure();
    case "m-shape": if (measure.pts.length >= 3) { measure.area = !measure.area; drawMeasure(); } return;
    case "m-done": return stopMeasure();
    case "land-to-chat": {
      const g = Cloud.state.group;
      if (!g) return;
      shareSpotToChat(g.id, { lat: +el.dataset.lat, lng: +el.dataset.lng, label: el.dataset.label || "" });
      return toast(`Sent to ${g.name}`);
    }
  }
});

map.on("click", (e) => {
  if (sheetKind === "edit-pin" && editing) {
    const m = editing.isNew ? editing.temp : pinMarkers.get(editing.pin.id);
    m.setLatLng(e.latlng);
    editing.pin.lat = e.latlng.lat; editing.pin.lng = e.latlng.lng;
    const c = $("#editCoords"); if (c) c.textContent = fmtCoord(editing.pin);
    return;
  }
  if (sheetKind === "download") return;
  if (measureTap(e.latlng)) return;
  showLandInfo(e.latlng);
});
document.addEventListener("keydown", (e) => { if (e.key === "Escape") { if (pocket) exitPocket(); else if (sheetKind) closeSheet(); else if (measure.on) stopMeasure(); } });

/* ================= start ================= */
(async function init() {
  $("#btnCone").classList.toggle("on", coneOn);
  $("#btnCone").setAttribute("aria-pressed", String(coneOn));
  updateStatus();
  renderWind();
  renderChips();
  startGPS();
  try { await loadPins(); } catch (e) { toast("Couldn't open saved pins on this device"); }
  let lastGroupId = null, groupsKnown = false;
  // a tapped message alert opens that group's chat
  let pendingChat = new URLSearchParams(location.search).get("chat");
  const openPendingChat = () => {
    if (!pendingChat || !Cloud.state.groups.has(pendingChat)) return;
    const gid = pendingChat;
    pendingChat = null;
    try { history.replaceState(null, "", location.pathname); } catch (e) { /* ignore */ }
    openChat(gid);
  };
  if (NativeNotify && NativeNotify.addListener) {
    NativeNotify.addListener("localNotificationActionPerformed", (ev) => {
      const gid = ev && ev.notification && ev.notification.extra && ev.notification.extra.gid;
      if (gid) { pendingChat = gid; openPendingChat(); }
    }).catch?.(() => {});
  }
  if (navigator.serviceWorker) {
    navigator.serviceWorker.addEventListener("message", (ev) => {
      if (ev.data && ev.data.openChat) { pendingChat = ev.data.openChat; openPendingChat(); }
    });
  }
  Cloud.on((what, data) => {
    if (what === "pins") refreshPins();
    if (what === "live") renderTeam();
    if (what === "chat") onChatUpdate(data);
    if (what === "auth") {
      refreshPins();
      renderChips();
      renderChatBadge();
      openPendingChat();
      if (sheetKind === "chat" && chatGid && !Cloud.state.groups.has(chatGid)) closeSheet();
      const gid = Cloud.activeId();
      // sharing saved by the single-group version: carry it over to the active group
      if (share.on && !share.groups.length && gid) { share.groups = [gid]; saveShare(); }
      // forget groups you've left or been removed from
      const ids = Cloud.groupIds();
      if (ids && share.groups.some((g) => !ids.includes(g))) {
        share.groups = share.groups.filter((g) => ids.includes(g));
        if (!share.groups.length) { share.on = false; share.until = 0; }
        saveShare();
      }
      if (gid !== lastGroupId) {
        const switched = groupsKnown && !!gid;
        groupsKnown = groupsKnown || !!gid;
        lastGroupId = gid;
        // switching groups while sharing keeps the old group and adds the new one
        if (switched && share.on && !share.groups.includes(gid)) { share.groups.push(gid); saveShare(); }
        if (share.on && gid) maybeSendLive(true);
      }
      if (sheetKind === "group") renderGroup();
      if (sheetKind === "tracks") renderTracks();
    }
  });
  Cloud.init();
  setInterval(() => { maybeSendLive(); renderTeam(); }, 30000);
  setInterval(chatBackgroundCheck, 60000);
  drawAreaOutlines();
  initSafePanes();
  refreshSafety();
  loadWMZ();
  loadOsDomains();
  setTimeout(() => { if (!wx || Date.now() - wx.fetched > 30 * 60000) refreshWeather(); }, me ? 0 : 4000);
  setInterval(updateStatus, 30000);
  if (coneOn) setTimeout(drawCone, 1500);
  if ("serviceWorker" in navigator && (location.protocol === "https:" || location.hostname === "localhost" || location.hostname === "127.0.0.1")) {
    navigator.serviceWorker.register("sw.js").catch(() => {});
  }
  // the launch screen shows the logo for about a second, then the map
  const splash = $("#splash");
  if (splash) setTimeout(() => { splash.classList.add("gone"); setTimeout(() => splash.remove(), 600); }, Math.max(0, 1100 - performance.now()));
})();
})();
