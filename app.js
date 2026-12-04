import { TRAUMA_CENTRES } from "./data/trauma-centres.js";
import {
  nearest,
  formatDistance,
  buildOverpassQuery,
  parseOverpass,
  directionsUrl,
  appleMapsUrl,
  looksLikePostcode,
} from "./geo.js";
import { getMap } from "./map.js";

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

function setStatus(msg, isError = false) {
  statusEl.textContent = msg;
  statusEl.classList.toggle("error", isError);
  statusEl.hidden = !msg;
}

async function fetchOverpass(origin, radiusM) {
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
      return parseOverpass(await res.json());
    } catch (e) {
      lastErr = e;
    }
  }
  throw lastErr || new Error("Map data service unavailable");
}

async function findNearby(origin) {
  let best = { hospitals: [], police: [] };
  for (const r of RADII_M) {
    setStatus(`Searching within ${Math.round(r / 1609)} miles…`);
    const found = await fetchOverpass(origin, r);
    best = found;
    if (found.hospitals.length && found.police.length) break;
  }
  return {
    hospitals: nearest(origin, best.hospitals, 3),
    police: nearest(origin, best.police, 3),
  };
}

function escapeHtml(s) {
  return String(s ?? "").replace(/[&<>"']/g, (c) =>
    ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]
  );
}

function placeCard(p, { primary = false } = {}) {
  const phone = p.phone ? `<a class="btn" href="tel:${escapeHtml(p.phone.replace(/\s+/g, ""))}">Call</a>` : "";
  const site = p.website ? `<a class="btn ghost" href="${escapeHtml(p.website)}" target="_blank" rel="noopener">Website</a>` : "";
  const extra = [p.town, p.address, p.typeLabel].filter(Boolean).map(escapeHtml).join(" · ");
  return `
    <li class="place${primary ? " primary" : ""}">
      <div class="place-head">
        <span class="place-name">${escapeHtml(p.name)}</span>
        <span class="place-dist">${formatDistance(p.distanceKm)}</span>
      </div>
      ${extra ? `<div class="place-meta">${extra}</div>` : ""}
      <div class="place-actions">
        <a class="btn" href="${directionsUrl(p)}" target="_blank" rel="noopener">Directions</a>
        <a class="btn ghost" href="${appleMapsUrl(p)}" target="_blank" rel="noopener">Apple Maps</a>
        ${phone}${site}
      </div>
    </li>`;
}

function section(id, title, icon, items, emptyMsg) {
  const body = items.length
    ? `<ol class="places">${items.map((p, i) => placeCard(p, { primary: i === 0 })).join("")}</ol>`
    : `<p class="empty">${emptyMsg}</p>`;
  return `<section class="card" id="${id}"><h2><span aria-hidden="true">${icon}</span> ${title}</h2>${body}</section>`;
}

const TYPE_LABEL = { adult: "Adults", children: "Children", both: "Adults & children" };

async function render(origin, { trauma, hospitals, police }) {
  resultsEl.innerHTML =
    section("trauma", "Major trauma centre", "🏥", trauma, "No major trauma centre found.") +
    section("ae", "A&amp;E department", "🚑", hospitals, "No A&amp;E found nearby in map data.") +
    section("police", "Police station", "🚓", police, "No police station found nearby in map data.");
  resultsEl.hidden = false;

  const map = await getMap($("#map"));
  if (!map) return;
  map.clear();
  const pts = [[origin.lat, origin.lon]];
  map.addMarker({ lat: origin.lat, lon: origin.lon, color: "#1d4ed8", label: "You are here", popupHtml: "You are here" });
  const add = (p, color) => {
    pts.push([p.lat, p.lon]);
    map.addMarker({
      lat: p.lat, lon: p.lon, color, label: p.name,
      popupHtml: `<strong>${escapeHtml(p.name)}</strong><br>${formatDistance(p.distanceKm)}`,
    });
  };
  if (trauma[0]) add(trauma[0], "#b91c1c");
  if (hospitals[0]) add(hospitals[0], "#ea580c");
  if (police[0]) add(police[0], "#1e3a8a");
  map.fit(pts);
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
  await render(origin, { trauma, hospitals: [], police: [] });
  try {
    const { hospitals, police } = await findNearby(origin);
    await render(origin, { trauma, hospitals, police });
    setStatus("");
  } catch (e) {
    console.error(e);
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

window.addEventListener("mapproviderchange", () => {
  if (last) run(last.origin, last.label);
});
$("#locate").addEventListener("click", useMyLocation);
$("#postcode-form").addEventListener("submit", usePostcode);
$("#child-mode").addEventListener("change", () => {
  if (last) run(last.origin, last.label);
});

if ("serviceWorker" in navigator && location.protocol === "https:") {
  navigator.serviceWorker.register("./sw.js").catch(() => {});
}
