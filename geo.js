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
