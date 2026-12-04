import { TRAUMA_CENTRES } from "./data/trauma-centres.js";
import { EXTRA_AE } from "./data/extra-ae.js";
import {
  nearest,
  formatDistance,
  buildOverpassQuery,
  parseOverpass,
  cleanResults,
  pickAE,
  groupPins,
  isGeneralAE,
  directionsUrl,
  appleMapsUrl,
  looksLikePostcode,
} from "./geo.js";

const OVERPASS_ENDPOINTS = [
  "https://overpass-api.de/api/interpreter",
  "https://overpass.private.coffee/api/interpreter",
  "https://maps.mail.ru/osm/tools/overpass/api/interpreter",
];
// Search progressively wider until both A&E and police results are found.
const RADII_M = [15000, 40000, 80000];

const $ = (sel) => document.querySelector(sel);
const statusEl = $("#status");
const resultsEl = $("#results");

let map;
let markersLayer;

function setStatus(msg, isError = false) {
  statusEl.textContent = msg;
  statusEl.classList.toggle("error", isError);
  statusEl.hidden = !msg;
}

function initMap() {
  if (map || !window.L) return;
  map = L.map("map", { zoomControl: true });
  L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
    maxZoom: 19,
    attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
  }).addTo(map);
  markersLayer = L.layerGroup().addTo(map);
  map.setView([54.5, -3], 5);
}

async function fetchDirect(origin, radiusM) {
  const body = "data=" + encodeURIComponent(buildOverpassQuery(origin, radiusM));
  let lastErr;
  for (const url of OVERPASS_ENDPOINTS) {
    try {
      const res = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body,
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return cleanResults(parseOverpass(await res.json()));
    } catch (e) {
      lastErr = e;
    }
  }
  throw lastErr || new Error("Map data service unavailable");
}

// Prefer our own server-side proxy (/api/nearby); fall back to calling
// Overpass directly from the browser if the proxy isn't available
// (e.g. on GitHub Pages or a plain static server).
async function fetchOverpass(origin, radiusM) {
  try {
    const qs = new URLSearchParams({ lat: origin.lat, lon: origin.lon, radius: radiusM });
    const res = await fetch(`/api/nearby?${qs}`);
    const json = await res.json().catch(() => null);
    if (res.ok && json?.hospitals && json?.police) return json;
    console.warn("Proxy failed", res.status, json);
  } catch (e) {
    console.warn("Proxy unavailable", e);
  }
  return fetchDirect(origin, radiusM);
}

// UK-wide snapshot of A&Es and police stations, rebuilt weekly from
// OpenStreetMap (see scripts/build-places.mjs). Loaded once and cached.
let snapshotPromise;
function loadSnapshot({ force = false } = {}) {
  if (force) snapshotPromise = null;
  // cache: "reload" skips the browser's HTTP cache; the service worker then
  // stores the fresh copy for offline use.
  snapshotPromise ??= fetch("./data/places.json", force ? { cache: "reload" } : {})
    .then((r) => (r.ok ? r.json() : null))
    .then((d) => (d?.hospitals?.length && d?.police?.length ? d : null))
    .catch(() => null);
  return snapshotPromise;
}

async function refreshData() {
  const btn = $("#refresh-data");
  const label = btn.querySelector(".label");
  btn.disabled = true;
  btn.classList.add("spin");
  label.textContent = "Refreshing…";
  const snap = await loadSnapshot({ force: true });
  btn.disabled = false;
  btn.classList.remove("spin");
  label.textContent = "Refresh";
  if (!snap) {
    setStatus("Couldn't download the latest data. You're offline, or the server is unreachable - try again shortly.", true);
    return;
  }
  setDataNote(snap.generated);
  setStatus(
    `Data refreshed: ${snap.hospitals.length} A&Es and ${snap.police.length} police stations, updated ${fmtDate(snap.generated)}.`
  );
  if (last) {
    await run(last.origin, last.label);
    setStatus(`Data refreshed and results updated: ${snap.hospitals.length} A&Es and ${snap.police.length} police stations, updated ${fmtDate(snap.generated)}.`);
  }
}

async function fetchLive(origin) {
  let best = { hospitals: [], police: [] };
  for (const r of RADII_M) {
    setStatus(`Searching within ${Math.round(r / 1609)} miles…`);
    const found = await fetchOverpass(origin, r);
    best = found;
    if (found.hospitals.length && found.police.length) break;
  }
  return best;
}

async function findNearby(origin, { childMode }) {
  const snap = await loadSnapshot();
  const data = snap || (await fetchLive(origin));
  if (snap) setDataNote(snap.generated);
  return {
    hospitals: nearest(origin, pickAE([...data.hospitals.filter(isGeneralAE), ...EXTRA_AE], TRAUMA_CENTRES, { childMode }), 3),
    police: nearest(origin, data.police, 3),
  };
}

const fmtDate = (iso) =>
  new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });

function setDataNote(iso) {
  const el = document.querySelector("#data-date");
  if (el && iso) el.textContent = ` · ${fmtDate(iso)}`;
}

function escapeHtml(s) {
  return String(s ?? "").replace(/[&<>"']/g, (c) =>
    ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]
  );
}

const icon = (id) => `<svg class="ic"><use href="#i-${id}"/></svg>`;

function topCard(p) {
  const phone = p.phone
    ? `<a class="btn btn-soft" href="tel:${escapeHtml(p.phone.replace(/\s+/g, ""))}">${icon("phone")}Call</a>`
    : "";
  const site = p.website
    ? `<a class="btn btn-soft" href="${escapeHtml(p.website)}" target="_blank" rel="noopener">${icon("globe")}Website</a>`
    : "";
  const extra = [p.town, p.address, p.typeLabel].filter(Boolean).map(escapeHtml).join(" · ");
  return `
    <li class="top">
      <div class="top-row">
        <span class="top-name">${escapeHtml(p.name)}</span>
        <span class="dist">${formatDistance(p.distanceKm)}</span>
      </div>
      ${extra ? `<div class="place-meta">${extra}</div>` : ""}
      <div class="actions">
        <a class="btn btn-go" href="${directionsUrl(p)}" target="_blank" rel="noopener">${icon("nav")}Directions</a>
        <a class="btn btn-soft" href="${appleMapsUrl(p)}" target="_blank" rel="noopener">${icon("map")}Apple Maps</a>
        ${phone}${site}
      </div>
    </li>`;
}

const altRow = (p) => `
  <a class="alt" href="${directionsUrl(p)}" target="_blank" rel="noopener">
    <span class="alt-name">${escapeHtml(p.name)}</span>
    <span class="alt-dist">${formatDistance(p.distanceKm)}</span>${icon("chevron")}
  </a>`;

const SKELETON = `<div class="skel l1"></div><div class="skel l2"></div><div class="skel l3"></div>`;

function section(kind, title, sub, ic, items, { loading = false, emptyMsg }) {
  let body;
  if (items.length) {
    const [top, ...alts] = items;
    body = `<ol class="places">${topCard(top)}</ol>` +
      (alts.length ? `<div class="alts"><div class="alts-title">Also nearby</div>${alts.map(altRow).join("")}</div>` : "");
  } else {
    body = loading ? SKELETON : `<p class="empty">${emptyMsg}</p>`;
  }
  return `
    <section class="card result" data-kind="${kind}" aria-busy="${loading}">
      <header class="result-head">
        <span class="tile">${icon(ic)}</span>
        <div><h2>${title}</h2><p>${sub}</p></div>
      </header>
      ${body}
    </section>`;
}

const TYPE_LABEL = { adult: "Adults", children: "Children", both: "Adults & children" };

// Keep popups clear of the zoom buttons in the top-left corner.
const POPUP_OPTS = { autoPanPaddingTopLeft: [60, 20], autoPanPaddingBottomRight: [20, 20] };

const PIN_COLOURS = { hospital: "#e11d48", police: "#2563eb", you: "#10b981" };

// Teardrop map pin as an inline SVG, with a short label inside the head.
// Secondary pins (2nd/3rd closest) are smaller and faded.
function pinIcon(colour, label, { small = false } = {}) {
  const [w, h] = small ? [26, 36] : [34, 46];
  const font = label.length > 3 ? 8 : label.length > 1 ? (small ? 9 : 10) : 15;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 34 46" aria-hidden="true">
    <path d="M17 45c-1-4-4-8-8-13C5 27 1 23 1 17A16 16 0 0 1 33 17c0 6-4 10-8 15-4 5-7 9-8 13z"
      fill="${colour}" stroke="#fff" stroke-width="${small ? 2.5 : 2}"/>
    <text x="17" y="${17 + font * 0.36}" text-anchor="middle" font-family="system-ui,sans-serif"
      font-size="${font * (small ? 34 / 26 : 1)}" font-weight="700" fill="#fff">${escapeHtml(label)}</text>
  </svg>`;
  return L.divIcon({
    className: small ? "pin pin-alt" : "pin",
    html: svg,
    iconSize: [w, h],
    iconAnchor: [w / 2, h - 1],
    popupAnchor: [0, -h + 6],
  });
}

const ORDINAL = ["Nearest", "2nd nearest", "3rd nearest"];

// Every place shown in the lists, tagged for the map: the closest of each
// kind is a big pin (T, A, P), the runners-up small faded ones (T2, A2, A3…).
function mapVenues({ trauma, hospitals, police }) {
  const out = [];
  const add = (list, kind, letter, role, max) =>
    list.slice(0, max).forEach((p, i) =>
      out.push({ ...p, kind, primary: i === 0, label: i === 0 ? letter : letter + (i + 1), role: `${ORDINAL[i]} ${role}` })
    );
  add(trauma, "hospital", "T", "major trauma centre", 2);
  add(hospitals, "hospital", "A", "A&E", 3);
  add(police, "police", "P", "police station", 3);
  return out;
}

function render(origin, { trauma, hospitals, police }, { loading = false } = {}) {
  resultsEl.innerHTML =
    section("trauma", "Major trauma centre", "Specialist care for serious injuries", "cross", trauma,
      { emptyMsg: "No major trauma centre found." }) +
    section("ae", "A&amp;E department", "Accident &amp; emergency", "pulse", hospitals,
      { loading, emptyMsg: "No A&amp;E found nearby in map data." }) +
    section("police", "Police station", "Open to the public", "shield", police,
      { loading, emptyMsg: "No police station found nearby in map data." });
  resultsEl.hidden = false;

  initMap();
  if (!map) return;
  markersLayer.clearLayers();
  const pts = [[origin.lat, origin.lon]];

  const venues = mapVenues({ trauma, hospitals, police });
  // Fit the map to the closest places plus runners-up within reach (5 km,
  // or twice the furthest closest place), so one distant hospital doesn't
  // zoom the map right out. Pins outside the view are there when you pan.
  const reach = Math.max(0, ...venues.filter((v) => v.primary).map((v) => v.distanceKm));
  const inView = (v) => v.primary || v.distanceKm <= Math.max(reach * 2, 5);

  for (const pin of groupPins(venues)) {
    const primary = pin.items.filter((v) => v.primary);
    const label = (primary.length ? primary : pin.items).map((v) => v.label).join("");
    if (pin.items.some(inView)) pts.push([pin.lat, pin.lon]);
    const body = pin.items
      .map((v) => `<div class="pop-role">${escapeHtml(v.role)}</div><strong>${escapeHtml(v.name)}</strong> · ${formatDistance(v.distanceKm)}`)
      .join("<hr>");
    L.marker([pin.lat, pin.lon], {
      icon: pinIcon(PIN_COLOURS[pin.kind], label, { small: !primary.length }),
      title: pin.items.map((v) => `${v.role}: ${v.name}`).join(" / "),
      riseOnHover: true,
      zIndexOffset: primary.length ? 500 : 0,
    })
      .bindPopup(`${body}<div class="pop-actions"><a href="${directionsUrl(pin)}" target="_blank" rel="noopener">Directions</a></div>`, POPUP_OPTS)
      .addTo(markersLayer);
  }

  // "You" is a pulsing dot rather than a pin, so it never hides a pin.
  L.marker([origin.lat, origin.lon], {
    icon: L.divIcon({ className: "you-dot", html: "<span></span>", iconSize: [22, 22], iconAnchor: [11, 11], popupAnchor: [0, -10] }),
    title: "You are here",
    zIndexOffset: 1000,
    keyboard: false,
  })
    .bindPopup("<strong>You are here</strong>", POPUP_OPTS)
    .addTo(markersLayer);

  // Extra room at the top for the pin heads; zoom in further when everything
  // is close together so pins don't overlap.
  map.fitBounds(pts, { paddingTopLeft: [40, 60], paddingBottomRight: [40, 20], maxZoom: 17 });
}

let last = null;

async function run(origin, label) {
  last = { origin, label };
  $("#location-label").textContent = label;
  const childOnly = $("#child-mode").checked;
  const centres = TRAUMA_CENTRES.filter((c) =>
    childOnly ? c.type !== "adult" : c.type !== "children"
  ).map((c) => ({ ...c, typeLabel: TYPE_LABEL[c.type] }));
  const trauma = nearest(origin, centres, 2);

  // Show trauma centres immediately; they're bundled and need no network.
  render(origin, { trauma, hospitals: [], police: [] }, { loading: true });
  try {
    const { hospitals, police } = await findNearby(origin, { childMode: childOnly });
    render(origin, { trauma, hospitals, police });
    setStatus("");
  } catch (e) {
    console.error(e);
    render(origin, { trauma, hospitals: [], police: [] });
    setStatus("Couldn't load A&E and police data right now. Check your connection and try again.", true);
  }
}

function useMyLocation() {
  if (!("geolocation" in navigator)) {
    setStatus("Location isn't available in this browser. Enter a postcode instead.", true);
    return;
  }
  setStatus("Getting your location…");
  navigator.geolocation.getCurrentPosition(
    (pos) => {
      const { latitude: lat, longitude: lon, accuracy } = pos.coords;
      run({ lat, lon }, `Your location (±${Math.round(accuracy)} m)`);
    },
    (err) => {
      setStatus(
        err.code === err.PERMISSION_DENIED
          ? "Location permission was denied. Enter a postcode instead."
          : "Couldn't get your location. Enter a postcode instead.",
        true
      );
    },
    { enableHighAccuracy: true, timeout: 15000, maximumAge: 60000 }
  );
}

async function usePostcode(e) {
  e.preventDefault();
  const pc = $("#postcode").value.trim();
  if (!looksLikePostcode(pc)) {
    setStatus("That doesn't look like a full UK postcode (e.g. SW1A 1AA).", true);
    return;
  }
  setStatus("Looking up postcode…");
  try {
    const res = await fetch(`https://api.postcodes.io/postcodes/${encodeURIComponent(pc)}`);
    const json = await res.json();
    if (json.status !== 200 || !json.result) throw new Error("not found");
    const { latitude: lat, longitude: lon, postcode } = json.result;
    run({ lat, lon }, postcode);
  } catch {
    setStatus("Postcode not found. Check it and try again.", true);
  }
}

$("#refresh-data").addEventListener("click", refreshData);
loadSnapshot().then((d) => (d ? setDataNote(d.generated) : ($("#data-date").textContent = " · not downloaded")));
$("#locate").addEventListener("click", useMyLocation);
$("#postcode-form").addEventListener("submit", usePostcode);
$("#child-mode").addEventListener("change", () => {
  if (last) run(last.origin, last.label);
});

if ("serviceWorker" in navigator && location.protocol === "https:") {
  navigator.serviceWorker.register("./sw.js").catch(() => {});
}
