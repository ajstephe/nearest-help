// Pure helpers: distance maths, Overpass query building and parsing.
// No DOM access here so it can be unit-tested in Node.

const R_KM = 6371;
const toRad = (d) => (d * Math.PI) / 180;

export function haversineKm(a, b) {
  const dLat = toRad(b.lat - a.lat);
  const dLon = toRad(b.lon - a.lon);
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLon / 2) ** 2;
  return 2 * R_KM * Math.asin(Math.sqrt(h));
}

export const kmToMiles = (km) => km * 0.621371;

export function formatDistance(km) {
  const mi = kmToMiles(km);
  return mi < 0.1 ? "< 0.1 mi" : `${mi.toFixed(1)} mi`;
}

// Sort places by distance from origin and annotate each with distanceKm.
export function nearest(origin, places, limit = 3) {
  return places
    .map((p) => ({ ...p, distanceKm: haversineKm(origin, p) }))
    .sort((a, b) => a.distanceKm - b.distanceKm)
    .slice(0, limit);
}

// Overpass QL: hospitals with an emergency department, and police stations,
// within radiusM metres. `nwr` covers nodes, ways and relations; `out center`
// gives a single coordinate for buildings/areas.
export function buildOverpassQuery({ lat, lon }, radiusM) {
  const around = `(around:${radiusM},${lat},${lon})`;
  return `[out:json][timeout:25];
(
  nwr["amenity"="hospital"]["emergency"="yes"]${around};
  nwr["healthcare"="hospital"]["emergency"="yes"]${around};
  nwr["amenity"="police"]${around};
);
out center tags;`;
}

function addressOf(tags) {
  const parts = [
    [tags["addr:housenumber"], tags["addr:street"]].filter(Boolean).join(" "),
    tags["addr:city"] || tags["addr:town"],
    tags["addr:postcode"],
  ].filter(Boolean);
  return parts.join(", ");
}

// Turn an Overpass JSON response into { hospitals: [], police: [] }.
// "Active" police station = currently tagged amenity=police (closed ones are
// normally re-tagged disused:amenity / removed in OSM). Facilities that are
// clearly not stations (custody-only, etc.) are kept, since they're still
// staffed police premises.
export function parseOverpass(json) {
  const hospitals = [];
  const police = [];
  const seen = new Set();
  for (const el of json.elements || []) {
    const tags = el.tags || {};
    const lat = el.lat ?? el.center?.lat;
    const lon = el.lon ?? el.center?.lon;
    if (lat == null || lon == null) continue;
    const key = `${el.type}/${el.id}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const place = {
      id: key,
      name: tags.name || tags["official_name"] || null,
      lat,
      lon,
      phone: tags.phone || tags["contact:phone"] || null,
      website: tags.website || tags["contact:website"] || null,
      address: addressOf(tags),
      openingHours: tags.opening_hours || null,
      private: tags["operator:type"] === "private" || tags.operator_type === "private",
    };
    if (tags.amenity === "police") {
      police.push({ ...place, name: place.name || "Police station" });
    } else {
      hospitals.push({ ...place, name: place.name || "Hospital (A&E)" });
    }
  }
  return { hospitals, police };
}

export function directionsUrl({ lat, lon }) {
  return `https://www.google.com/maps/dir/?api=1&destination=${lat},${lon}`;
}

export function appleMapsUrl({ lat, lon, name }) {
  return `https://maps.apple.com/?daddr=${lat},${lon}&q=${encodeURIComponent(name || "")}`;
}

// Loose UK postcode check (full postcodes only).
export function looksLikePostcode(s) {
  return /^[A-Z]{1,2}\d[A-Z\d]?\s*\d[A-Z]{2}$/i.test(s.trim());
}

// Police premises that aren't stations the public can go to.
const NON_PUBLIC_POLICE = /data cent(re|er)|learning|training|development cent|npas|air support|helicopter|garage|workshop|stores|firearms|dog (section|unit)|mounted|marine unit|complex|control room|call cent|former|old police|forensic|laborator|crime agency|custody|no public desk/i;

export const isPublicPoliceStation = (p) =>
  !NON_PUBLIC_POLICE.test(p.name || "") && !NON_PUBLIC_POLICE.test(p.openingHours || "");

// Places tagged emergency=yes that aren't general A&Es: specialist and
// private hospitals, minor injuries units and walk-in clinics.
const NOT_GENERAL_AE = /mental health|psychiatric|eye hospital|dental|maternity|hospice|\bMIU\b|minor injur|walk-in|urgent treatment|nuffield|spire |\bBMI\b|circle health|ramsay|\bHCA\b|private|priory|bupa|\bclinic\b|duchy hospital/i;
export const isGeneralAE = (p) => !p.private && !NOT_GENERAL_AE.test(p.name || "");

const UNNAMED = new Set(["Police station", "Hospital (A&E)"]);
const infoScore = (p) =>
  (UNNAMED.has(p.name) ? 0 : 4) + (p.phone ? 2 : 0) + (p.address ? 1 : 0) + (p.website ? 1 : 0);

// Collapse entries within `metres` of each other (e.g. a hospital mapped as
// both a building and an A&E entrance point), keeping the most informative.
export function dedupeNearby(places, metres = 300) {
  const sorted = [...places].sort((a, b) => infoScore(b) - infoScore(a));
  const kept = [];
  for (const p of sorted) {
    if (!kept.some((k) => haversineKm(k, p) * 1000 < metres)) kept.push(p);
  }
  return kept;
}

// Mainland UK, Northern Ireland, the islands, Scilly and Shetland. The UK-wide
// download also catches British overseas territories (Turks and Caicos,
// Tristan da Cunha...), which this keeps out.
export const inUK = (p) => p.lat > 49.8 && p.lat < 61 && p.lon > -8.7 && p.lon < 2;

export function cleanResults({ hospitals, police }) {
  return {
    hospitals: dedupeNearby(hospitals.filter(inUK), 400).filter(isGeneralAE),
    // Dedupe before filtering so an unnamed pin on a non-public site
    // (e.g. a helicopter base) is absorbed by the named one, then dropped.
    police: dedupeNearby(police.filter(inUK), 150).filter(isPublicPoliceStation),
  };
}

// Children's hospitals: hidden from the A&E list unless the patient is a child.
const CHILDRENS = /child|paediatric|pediatric|sick kids|alder hey|great ormond/i;
export const isChildrensHospital = (p) => CHILDRENS.test(p.name || "");

// Every major trauma centre has an emergency department, but OpenStreetMap
// doesn't always tag it (e.g. Royal Infirmary of Edinburgh). Add any MTC
// that isn't already within `metres` of a listed A&E.
// A children's hospital on the same campus doesn't count as covering an
// adult trauma centre (e.g. Edinburgh's Little France site).
export function withTraumaCentres(hospitals, centres, metres = 400) {
  const near = (h, c) => haversineKm(h, c) * 1000 < metres && (c.type === "children" || !isChildrensHospital(h));
  // An A&E that is also a trauma centre takes the centre's checked phone
  // number when it has none of its own.
  const merged = hospitals.map((h) => {
    if (h.phone) return h;
    const c = centres.find((c) => c.phone && near(h, c));
    return c ? { ...h, phone: c.phone } : h;
  });
  const extra = centres
    .filter((c) => !hospitals.some((h) => near(h, c)))
    .map(({ name, town, lat, lon, phone }) => ({ name, lat, lon, address: town, ...(phone && { phone }) }));
  return [...merged, ...extra];
}

export function pickAE(hospitals, centres, { childMode = false } = {}) {
  const all = withTraumaCentres(hospitals, centres);
  return childMode ? all : all.filter((h) => !isChildrensHospital(h));
}

// Combine venues that sit on the same spot (e.g. a trauma centre that is also
// the nearest A&E) into one pin carrying every label.
export function groupPins(venues, metres = 150) {
  const pins = [];
  for (const v of venues) {
    const hit = pins.find((p) => p.kind === v.kind && haversineKm(p, v) * 1000 < metres);
    if (hit) hit.items.push(v);
    else pins.push({ kind: v.kind, lat: v.lat, lon: v.lon, items: [v] });
  }
  return pins;
}
