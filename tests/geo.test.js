import { test } from "node:test";
import assert from "node:assert/strict";
import {
  haversineKm, nearest, parseOverpass, buildOverpassQuery, looksLikePostcode, formatDistance,
} from "../geo.js";
import { TRAUMA_CENTRES } from "../data/trauma-centres.js";

test("haversine: London to Manchester is ~262 km", () => {
  const d = haversineKm({ lat: 51.5074, lon: -0.1278 }, { lat: 53.4808, lon: -2.2426 });
  assert.ok(d > 255 && d < 270, `got ${d}`);
});

test("nearest trauma centre to central Leeds is Leeds General Infirmary", () => {
  const [first] = nearest({ lat: 53.7997, lon: -1.5492 }, TRAUMA_CENTRES, 1);
  assert.equal(first.name, "Leeds General Infirmary");
});

test("nearest trauma centre to Glasgow city centre is QEUH", () => {
  const [first] = nearest({ lat: 55.8609, lon: -4.2514 }, TRAUMA_CENTRES, 1);
  assert.equal(first.name, "Queen Elizabeth University Hospital");
});

test("trauma centre coordinates all fall inside the UK", () => {
  for (const c of TRAUMA_CENTRES) {
    assert.ok(c.lat > 49.8 && c.lat < 60.9 && c.lon > -8.7 && c.lon < 1.8, c.name);
    assert.ok(["adult", "children", "both"].includes(c.type), c.name);
  }
});

test("parseOverpass splits hospitals and police, handles ways and dedupes", () => {
  const json = {
    elements: [
      { type: "node", id: 1, lat: 51.5, lon: -0.1, tags: { amenity: "police", name: "Charing Cross Police Station", phone: "101" } },
      { type: "way", id: 2, center: { lat: 51.49, lon: -0.11 }, tags: { amenity: "hospital", emergency: "yes", name: "St Thomas' Hospital" } },
      { type: "way", id: 2, center: { lat: 51.49, lon: -0.11 }, tags: { healthcare: "hospital", emergency: "yes", name: "St Thomas' Hospital" } },
      { type: "node", id: 3, tags: { amenity: "police" } }, // no coords: skipped
      { type: "node", id: 4, lat: 51.4, lon: -0.2, tags: { amenity: "police" } }, // unnamed
    ],
  };
  const { hospitals, police } = parseOverpass(json);
  assert.equal(hospitals.length, 1);
  assert.equal(hospitals[0].name, "St Thomas' Hospital");
  assert.equal(police.length, 2);
  assert.equal(police[1].name, "Police station");
  assert.equal(police[0].phone, "101");
});

test("overpass query includes radius and both categories", () => {
  const q = buildOverpassQuery({ lat: 51.5, lon: -0.1 }, 15000);
  assert.match(q, /around:15000,51.5,-0.1/);
  assert.match(q, /"amenity"="police"/);
  assert.match(q, /"emergency"="yes"/);
});

test("postcode validation", () => {
  for (const ok of ["SW1A 1AA", "m1 1ae", "LS11AZ", "EH1 1YZ", "BT1 5GS"]) assert.ok(looksLikePostcode(ok), ok);
  for (const bad of ["", "London", "SW1A", "12345"]) assert.ok(!looksLikePostcode(bad), bad);
});

test("formatDistance uses miles", () => {
  assert.equal(formatDistance(1.609344), "1.0 mi");
  assert.equal(formatDistance(0.05), "< 0.1 mi");
});

import { cleanResults } from "../geo.js";

test("cleanResults drops non-public police sites and merges duplicates", () => {
  const P = (name, lat, lon, extra = {}) => ({ name, lat, lon, phone: null, address: "", website: null, ...extra });
  const { hospitals, police } = cleanResults({
    hospitals: [
      P("St James's Hospital A&E", 53.806396, -1.5213303, { phone: "+44 113 243 3144" }),
      P("St. James's University Hospital", 53.8071812, -1.5215566),
      P("Leeds General Infirmary", 53.8023566, -1.5528519),
    ],
    police: [
      P("West Yorkshire Police Data Centre", 53.7756, -1.7257),
      P("NPAS 31 - Carr Gate", 53.7110137, -1.5390263),
      P("Police station", 53.711495, -1.5392739),
      P("West Yorkshire Police Learning & Development Centre", 53.71266, -1.53899),
      P("Stainbeck Police Station", 53.8278956, -1.5457918),
      P("Police station", 53.8279328, -1.5457454, { address: "Leeds, LS7 3QU" }),
      P("Leeds Central Police Station", 53.8003617, -1.5527326),
    ],
  });
  assert.deepEqual(hospitals.map((h) => h.name).sort(), ["Leeds General Infirmary", "St James's Hospital A&E"]);
  assert.deepEqual(police.map((p) => p.name).sort(), ["Leeds Central Police Station", "Stainbeck Police Station"]);
});

test("filters specialist hospitals and non-public police sites", () => {
  const { hospitals, police } = cleanResults({
    hospitals: [
      { name: "Moorfields Eye Hospital (City Road campus)", lat: 51.527, lon: -0.090 },
      { name: "Highgate Mental Health Centre", lat: 51.566, lon: -0.142 },
      { name: "St Thomas' Hospital", lat: 51.499, lon: -0.118 },
    ],
    police: [
      { name: "Former smallest police station of England", lat: 51.5079, lon: -0.1272 },
      { name: "Metropolitan Police Forensic Science Laboratory", lat: 51.494, lon: -0.117 },
      { name: "Croydon Custody Centre", lat: 51.385, lon: -0.099 },
      { name: "Holloway Police Station", lat: 51.562, lon: -0.116, openingHours: 'Mo-Su "by appointment - no public desk"' },
      { name: "Charing Cross Police Station", lat: 51.5097, lon: -0.1250 },
    ],
  });
  assert.deepEqual(hospitals.map((h) => h.name), ["St Thomas' Hospital"]);
  assert.deepEqual(police.map((p) => p.name), ["Charing Cross Police Station"]);
});

import { pickAE } from "../geo.js";

test("pickAE adds untagged trauma centres and hides children's hospitals for adults", () => {
  // Edinburgh: OSM only tags the children's hospital as having an A&E.
  const osm = [{ name: "Royal Hospital for Children and Young People", lat: 55.92090, lon: -3.13960 }];
  const origin = { lat: 55.9533, lon: -3.1883 };
  const adult = nearest(origin, pickAE(osm, TRAUMA_CENTRES), 1);
  assert.equal(adult[0].name, "Royal Infirmary of Edinburgh");
  const child = pickAE(osm, TRAUMA_CENTRES, { childMode: true }).map((h) => h.name);
  assert.ok(child.includes("Royal Hospital for Children and Young People"));
});

test("pickAE doesn't duplicate a trauma centre already in the A&E list", () => {
  const osm = [{ name: "Leeds General Infirmary", lat: 53.80236, lon: -1.55285 }];
  const names = pickAE(osm, TRAUMA_CENTRES).map((h) => h.name);
  assert.equal(names.filter((n) => n === "Leeds General Infirmary").length, 1);
});

import { isGeneralAE } from "../geo.js";

test("isGeneralAE drops private hospitals and minor injuries units", () => {
  for (const name of ["The Duchy Hospital", "Tunbridge Wells Nuffield Hospital", "Guisborough Priory Hospital MIU", "Potters Bar Clinic"])
    assert.ok(!isGeneralAE({ name }), name);
  assert.ok(!isGeneralAE({ name: "Some Hospital", private: true }));
  assert.ok(isGeneralAE({ name: "Raigmore Hospital" }));
});

test("Cardiff's trauma centre is University Hospital of Wales", () => {
  const [first] = nearest({ lat: 51.4816, lon: -3.1791 }, TRAUMA_CENTRES, 1);
  assert.equal(first.name, "University Hospital of Wales");
});

import { groupPins } from "../geo.js";

test("groupPins merges a trauma centre that is also the nearest A&E", () => {
  const pins = groupPins([
    { kind: "hospital", letter: "T", lat: 53.8020, lon: -1.5520 },
    { kind: "hospital", letter: "A", lat: 53.80236, lon: -1.55285 },
    { kind: "police", letter: "P", lat: 53.80036, lon: -1.55273 },
  ]);
  assert.equal(pins.length, 2);
  assert.deepEqual(pins[0].items.map((i) => i.letter), ["T", "A"]);
  assert.equal(pins[1].kind, "police");
});

test("cleanResults drops places outside the UK (overseas territories)", () => {
  const { hospitals, police } = cleanResults({
    hospitals: [
      { name: "Grace Bay Medical Center", lat: 21.79262, lon: -72.17703 },
      { name: "Camogli Hospital", lat: -37.06814, lon: -12.3138 },
      { name: "Gilbert Bain Hospital", lat: 60.15103, lon: -1.15596 },
    ],
    police: [{ name: "Grand Turk Police Station", lat: 21.46, lon: -71.14 }],
  });
  assert.deepEqual(hospitals.map((h) => h.name), ["Gilbert Bain Hospital"]);
  assert.equal(police.length, 0);
});

import { withTraumaCentres } from "../geo.js";

test("withTraumaCentres carries trauma centre phone numbers", () => {
  const centres = [
    { name: "Big MTC", town: "X", lat: 51.5, lon: -0.1, type: "adult", phone: "020 1111 1111" },
    { name: "Far MTC", town: "Y", lat: 52.5, lon: -1.1, type: "adult", phone: "0121 222 2222" },
  ];
  const out = withTraumaCentres([{ name: "Big MTC A&E", lat: 51.5001, lon: -0.1 }], centres);
  assert.equal(out[0].phone, "020 1111 1111");
  assert.equal(out.find((h) => h.name === "Far MTC").phone, "0121 222 2222");
  const own = withTraumaCentres([{ name: "Own", lat: 51.5001, lon: -0.1, phone: "020 9999 9999" }], centres);
  assert.equal(own[0].phone, "020 9999 9999");
});
