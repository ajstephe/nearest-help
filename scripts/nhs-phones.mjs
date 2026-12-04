// Looks up official switchboard numbers for hospitals in England and Wales.
//
// For each hospital we search the NHS Organisation Data Service (ODS) by
// name for hospital sites registered nearby, then:
//   England: read the number from that site's page on the NHS website
//            (nhs.uk), keeping it only if the page puts the hospital within
//            1 km of the map position;
//   Wales:   use the health board site's / board's switchboard from ODS.
// Scotland and Northern Ireland aren't covered by either source.
//
//   NODE_USE_ENV_PROXY=1 node scripts/nhs-phones.mjs   # report matches
//   import { lookupPhones } from "./nhs-phones.mjs"
import { haversineKm } from "../geo.js";

const ODS = "https://directory.spineservices.nhs.uk/ORD/2-0-0/organisations";
const SITE_ROLES = new Set(["RO198", "RO148"]); // NHS trust site, Welsh health board site
const MAX_KM = 2;
const STOP = new Set(["the", "hospital", "hospitals", "university", "and", "of", "nhs", "a&e", "ae", "site", "general", "campus", "district", "county", "emergency", "department"]);

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function getJson(url, opts = {}, tries = 3) {
  for (let i = 0; ; i++) {
    try {
      const r = await fetch(url, { ...opts, signal: AbortSignal.timeout(30_000) });
      if (r.status === 404) return null;
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      return await r.json();
    } catch (e) {
      if (i >= tries - 1) throw e;
      await sleep(1000 * (i + 1));
    }
  }
}

const words = (s) =>
  String(s).toLowerCase().replace(/['’]/g, "").replace(/\(.*?\)/g, " ").replace(/:.*$/, " ").replace(/[^a-z0-9& ]+/g, " ").split(/\s+/).filter(Boolean);
const keyWords = (s) => words(s).filter((w) => !STOP.has(w) && w.length > 1);

// Share of the hospital's significant words found in the candidate's name.
function similarity(a, b) {
  const ka = keyWords(a), kb = new Set(keyWords(b));
  if (!ka.length) return 0;
  return ka.filter((w) => kb.has(w)).length / ka.length;
}

// Search strings to try, most specific first. ODS spells names both with
// and without apostrophes (KING'S / KINGS), so try both.
function searchTerms(name) {
  const plain = words(name).filter((w) => !["a&e", "ae", "the"].includes(w)).join(" ");
  const kw = keyWords(name);
  const withApos = String(name).toLowerCase().replace(/’/g, "'").replace(/\(.*?\)/g, " ").replace(/[^a-z0-9&' ]+/g, " ").replace(/\s+/g, " ").trim();
  const specific = [plain, withApos, kw.join(" ")];
  const broad = [kw.slice(0, 2).join(" "), kw[0]];
  const ok = (t) => t && t.length >= 4;
  return { specific: [...new Set(specific.filter(ok))], broad: [...new Set(broad.filter(ok))] };
}

const postcodeCache = new Map();
async function locatePostcodes(pcs) {
  const todo = [...new Set(pcs)].filter((p) => p && !postcodeCache.has(p));
  for (let i = 0; i < todo.length; i += 100) {
    const json = await getJson("https://api.postcodes.io/postcodes", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ postcodes: todo.slice(i, i + 100) }),
    });
    for (const { query, result } of json?.result || [])
      postcodeCache.set(query, result ? { lat: result.latitude, lon: result.longitude } : null);
  }
  return pcs.map((p) => postcodeCache.get(p) || null);
}

const orgCache = new Map();
function org(id) {
  if (!orgCache.has(id)) orgCache.set(id, getJson(`${ODS}/${id}`).then((j) => j?.Organisation || null));
  return orgCache.get(id);
}

const telOf = (o) => o?.Contacts?.Contact?.find((c) => c.type === "tel")?.value?.trim() || null;
const parentOf = (site) =>
  site?.Rels?.Rel?.find((r) => r.Status === "Active" && /^RO(197|142)$/.test(r.Target?.PrimaryRoleId?.id))?.Target?.OrgId?.extension;

// UK numbers only, spaced as "0113 243 3144" / "020 7188 7188" / "01603 286286".
export function tidyPhone(raw) {
  const d = String(raw || "").replace(/[^\d+]/g, "").replace(/^\+44/, "0");
  if (!/^0\d{9,10}$/.test(d)) return null;
  if (/^02\d{9}$/.test(d)) return `${d.slice(0, 3)} ${d.slice(3, 7)} ${d.slice(7)}`;
  if (/^01\d1\d{7}$/.test(d) || /^011\d{8}$/.test(d)) return `${d.slice(0, 4)} ${d.slice(4, 7)} ${d.slice(7)}`;
  if (/^0[38]\d{9}$/.test(d)) return `${d.slice(0, 4)} ${d.slice(4, 7)} ${d.slice(7)}`;
  return `${d.slice(0, 5)} ${d.slice(5)}`;
}

// The NHS website's page for a site, e.g. /services/hospital/x/RR801, carries
// schema.org data with the hospital's own phone number and position. Only
// sites the NHS website lists have a page (look-alike referral sites 404).
async function nhsPage(code) {
  for (let i = 0; ; i++) {
    try {
      const r = await fetch(`https://www.nhs.uk/services/hospital/x/${code}`, { signal: AbortSignal.timeout(30_000) });
      if (r.status === 404 || r.status === 410) return null;
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      const m = (await r.text()).match(/<script[^>]*ld(?:\+|&#x2B;)json[^>]*>([\s\S]*?)<\/script>/);
      if (!m) return null;
      const j = JSON.parse(m[1]);
      const lat = +j.geo?.latitude, lon = +j.geo?.longitude;
      return { name: j.name, phone: tidyPhone(j.telephone), lat, lon };
    } catch (e) {
      if (i >= 2) throw e;
      await sleep(1000 * (i + 1));
    }
  }
}

// ODS sites that could be this hospital: active hospital sites with a
// similar name, registered within MAX_KM of it.
export async function candidates(h) {
  const seen = new Map();
  const { specific, broad } = searchTerms(h.name);
  for (const group of [specific, broad]) {
    for (const term of group) {
      const json = await getJson(`${ODS}?Name=${encodeURIComponent(term)}&Status=Active&Limit=200`);
      const cands = (json?.Organisations || []).filter(
        (o) => SITE_ROLES.has(o.PrimaryRoleId) && /^(R[A-Z0-9]{2}|7A\d)[A-Z0-9]{2}$/.test(o.OrgId) && !seen.has(o.OrgId)
      );
      const locs = await locatePostcodes(cands.map((c) => c.PostCode?.replace(/\s+/g, " ").trim()));
      cands.forEach((c, i) => {
        const sim = similarity(h.name, c.Name);
        if (locs[i] && haversineKm(h, locs[i]) <= MAX_KM && sim >= 0.5) seen.set(c.OrgId, { c, sim, km: haversineKm(h, locs[i]) });
      });
    }
    if (seen.size) break;
  }
  return [...seen.values()].sort((a, b) => b.sim - a.sim || a.km - b.km);
}

async function findPhone(h) {
  const cands = await candidates(h);
  // England: the NHS website page, accepted only if it puts the hospital
  // within 1 km of where the map has it.
  for (const { c } of cands.filter((x) => x.c.OrgId.startsWith("R")).slice(0, 15)) {
    const page = await nhsPage(c.OrgId);
    if (page?.phone && Number.isFinite(page.lat) && haversineKm(h, page) <= 1)
      return { phone: page.phone, phoneSource: "nhs.uk", odsSite: c.OrgId, odsName: page.name, url: `https://www.nhs.uk/services/hospital/x/${c.OrgId}` };
  }
  // Wales: health board sites (7A…) are owned by one board, so the site's
  // or the board's switchboard from ODS is used. When boards were
  // reorganised some sites stayed listed under two boards; if the
  // equally good matches disagree on the number, we leave it out.
  const welsh = cands.filter((x) => x.c.OrgId.startsWith("7A"));
  const best = welsh.filter((x) => x.sim === welsh[0]?.sim).slice(0, 4);
  const found = [];
  for (const { c } of best) {
    const site = await org(c.OrgId);
    const parent = parentOf(site);
    if (!parent || !c.OrgId.startsWith(parent)) continue;
    const own = tidyPhone(telOf(site));
    const board = await org(parent);
    const phone = own || tidyPhone(telOf(board));
    if (phone) found.push({ phone, phoneSource: own ? "ODS site" : `ODS ${board?.Name}`, odsSite: c.OrgId, odsName: site?.Name });
  }
  if (found.length && found.every((f) => f.phone === found[0].phone)) return found[0];
  return null;
}

// Returns, for each place, { phone, phoneSource, odsSite, odsName, url } or
// null. Looks up `concurrency` places at a time.
export async function lookupPhones(places, { log = () => {}, concurrency = 4 } = {}) {
  const out = new Array(places.length).fill(null);
  let next = 0;
  async function worker() {
    while (next < places.length) {
      const i = next++, h = places[i];
      try {
        out[i] = await findPhone(h);
      } catch (e) {
        log(`  ! ${h.name}: ${e.message}`);
      }
      const r = out[i];
      log(`${r ? "✓" : "·"} ${h.name}${r ? ` → ${r.phone} (${r.odsName} ${r.odsSite}; ${r.phoneSource})` : ""}`);
    }
  }
  await Promise.all(Array.from({ length: concurrency }, worker));
  return out;
}

// CLI: report matches without changing anything.
//   node scripts/nhs-phones.mjs          # A&Es in data/places.json
//   node scripts/nhs-phones.mjs mtc      # major trauma centres
if (import.meta.url === `file://${process.argv[1]}`) {
  const { readFileSync } = await import("node:fs");
  const list = process.argv[2] === "mtc"
    ? (await import("../data/trauma-centres.js")).TRAUMA_CENTRES
    : JSON.parse(readFileSync(new URL("../data/places.json", import.meta.url))).hospitals;
  const res = await lookupPhones(list, { log: console.log });
  console.log(`\nMatched ${res.filter(Boolean).length}/${list.length}`);
}
