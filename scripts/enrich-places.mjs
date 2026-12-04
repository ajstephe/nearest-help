// Adds phone numbers to the A&E list in data/places.json.
//
// Priority for each hospital:
//   1. data/phone-overrides.json: hand-checked numbers (mainly Northern
//      Ireland, which the NHS sources don't cover), each with the official
//      page it came from.
//   2. data/hospital-phones.json: switchboards found by scripts/nhs-phones.mjs
//      (NHS website for England, NHS Wales organisation data for Wales).
//      Checking takes a few seconds per hospital, so results are kept in
//      that file and only hospitals not in it yet are looked up.
//   3. The number OpenStreetMap has, if any.
//
// Used by scripts/build-places.mjs, and on its own:
//   NODE_USE_ENV_PROXY=1 node scripts/enrich-places.mjs            # new hospitals only
//   NODE_USE_ENV_PROXY=1 node scripts/enrich-places.mjs --recheck  # look every hospital up again
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { haversineKm, inUK } from "../geo.js";
import { lookupPhones, tidyPhone } from "./nhs-phones.mjs";

const OVERRIDES = new URL("../data/phone-overrides.json", import.meta.url);
const CACHE = new URL("../data/hospital-phones.json", import.meta.url);
const SAME_PLACE_KM = 0.3;

const firstNumber = (raw) => tidyPhone(String(raw).split(/;|,|\s(?:x|ext\.?)\s*\d/i)[0]) || null;
const readJson = (url, fallback) => (existsSync(url) ? JSON.parse(readFileSync(url)) : fallback);
// England and Wales only: the NHS sources don't cover Scotland or NI.
const inEnglandOrWales = (h) => !(h.lat > 55.8 || (h.lat > 54.6 && h.lon < -3.1) || (h.lon < -5.3 && h.lat > 54));

export async function addPhones(hospitals, { log = () => {}, recheck = false } = {}) {
  const overrides = readJson(OVERRIDES, []);
  const cache = recheck ? [] : readJson(CACHE, []);
  const cached = (h) => cache.find((c) => haversineKm(c, h) < SAME_PLACE_KM && c.name === h.name);

  const todo = hospitals.filter((h) => !cached(h) && inEnglandOrWales(h));
  if (todo.length) {
    log(`Looking up ${todo.length} hospital phone numbers…`);
    try {
      const found = await lookupPhones(todo, { log });
      // A failed lookup is cached as null too, so it isn't retried every week;
      // run with --recheck to try everything again.
      todo.forEach((h, i) =>
        cache.push({ name: h.name, lat: h.lat, lon: h.lon, phone: found[i]?.phone ?? null, source: found[i]?.url ?? found[i]?.phoneSource ?? null })
      );
    } catch (e) {
      log(`NHS lookup failed, keeping existing numbers: ${e.message}`);
    }
  }
  // Keep the cache to hospitals still on the list.
  const kept = cache.filter((c) => hospitals.some((h) => h.name === c.name && haversineKm(c, h) < SAME_PLACE_KM));
  writeFileSync(CACHE, JSON.stringify(kept.sort((a, b) => a.name.localeCompare(b.name)), null, 1) + "\n");

  const count = { override: 0, nhs: 0, osm: 0, none: 0 };
  for (const h of hospitals) {
    const manual = overrides.find((o) => haversineKm(o, h) < 1);
    const nhs = cached(h)?.phone;
    const osm = h.phone && firstNumber(h.phone);
    if (manual) { h.phone = manual.phone; count.override++; }
    else if (nhs) { h.phone = nhs; count.nhs++; }
    else if (osm) { h.phone = osm; count.osm++; }
    else { delete h.phone; count.none++; }
  }
  return count;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const url = new URL("../data/places.json", import.meta.url);
  const data = JSON.parse(readFileSync(url));
  data.hospitals = data.hospitals.filter(inUK);
  data.police = data.police.filter(inUK);
  const count = await addPhones(data.hospitals, { log: console.log, recheck: process.argv.includes("--recheck") });
  console.log("Phones:", count);
  writeFileSync(url, JSON.stringify(data));
}
