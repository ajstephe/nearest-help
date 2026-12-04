// Downloads every A&E (hospital with emergency=yes) and police station in
// the UK from OpenStreetMap via Overpass, cleans it, and writes
// data/places.json. Run weekly by .github/workflows/refresh-places.yml.
// Exits non-zero (leaving the old file alone) if the download looks wrong.
import { writeFileSync } from "node:fs";
import { parseOverpass, cleanResults } from "../geo.js";
import { addPhones } from "./enrich-places.mjs";

const ENDPOINTS = [
  "https://maps.mail.ru/osm/tools/overpass/api/interpreter",
  "https://overpass-api.de/api/interpreter",
  "https://overpass.private.coffee/api/interpreter",
  "https://overpass.kumi.systems/api/interpreter",
];
const QUERY = `[out:json][timeout:300];
area["ISO3166-1"="GB"][admin_level=2]->.uk;
(
  nwr["amenity"="hospital"]["emergency"="yes"](area.uk);
  nwr["healthcare"="hospital"]["emergency"="yes"](area.uk);
  nwr["amenity"="police"](area.uk);
);
out center tags;`;

async function download() {
  for (const url of ENDPOINTS) {
    const started = Date.now();
    try {
      const r = await fetch(url, {
        method: "POST",
        headers: {
          "Content-Type": "application/x-www-form-urlencoded",
          "User-Agent": "nearest-help-data-refresh/1.0 (+https://github.com/ajstephe/nearest-help)",
        },
        body: "data=" + encodeURIComponent(QUERY),
        signal: AbortSignal.timeout(330_000),
      });
      const text = await r.text();
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      const json = JSON.parse(text);
      if (json.remark) throw new Error(json.remark);
      console.log(`${new URL(url).host}: ${json.elements.length} elements in ${Date.now() - started} ms`);
      return json;
    } catch (e) {
      console.warn(`${new URL(url).host} failed: ${String(e.message || e).slice(0, 200)}`);
    }
  }
  throw new Error("All Overpass servers failed");
}

const compact = (p) => {
  const o = { name: p.name, lat: +p.lat.toFixed(5), lon: +p.lon.toFixed(5) };
  for (const k of ["phone", "address", "website", "openingHours"]) if (p[k]) o[k] = p[k];
  return o;
};

const json = await download();
const { hospitals, police } = cleanResults(parseOverpass(json));
console.log(`After cleaning: ${hospitals.length} A&Es, ${police.length} police stations`);
if (hospitals.length < 100 || police.length < 500) {
  console.error("Suspiciously few results - not overwriting data/places.json");
  process.exit(1);
}
// Official switchboard numbers (NHS directory + hand-checked overrides).
console.log("Phones:", await addPhones(hospitals));

const out = {
  generated: new Date().toISOString(),
  source: "OpenStreetMap contributors (ODbL)",
  hospitals: hospitals.map(compact),
  police: police.map(compact),
};
writeFileSync(new URL("../data/places.json", import.meta.url), JSON.stringify(out));
console.log("Wrote data/places.json");
