// Server-side proxy for Overpass (OpenStreetMap) lookups.
// Browsers often get rate-limited or blocked by public Overpass servers;
// from here we can send a proper User-Agent, try several mirrors with
// timeouts, and cache results at Vercel's edge.
import { buildOverpassQuery, parseOverpass, cleanResults } from "../geo.js";

const ENDPOINTS = [
  "https://overpass-api.de/api/interpreter",
  "https://overpass.private.coffee/api/interpreter",
  "https://maps.mail.ru/osm/tools/overpass/api/interpreter",
  "https://overpass.kumi.systems/api/interpreter",
];
const USER_AGENT = "nearest-help/1.0 (+https://nearest-help.vercel.app)";

// Rough UK bounding box (incl. Northern Ireland, Channel Islands, Shetland).
const inUK = (lat, lon) => lat > 49 && lat < 61.5 && lon > -11 && lon < 2.5;

export default async function handler(req, res) {
  const lat = Number(req.query.lat);
  const lon = Number(req.query.lon);
  const radius = Math.min(Math.max(Number(req.query.radius) || 15000, 1000), 80000);
  if (!Number.isFinite(lat) || !Number.isFinite(lon) || !inUK(lat, lon)) {
    return res.status(400).json({ error: "lat/lon must be a UK location" });
  }
  // Round to ~1 km so nearby users share cached results (the browser
  // re-measures distances from the exact location, so this costs nothing).
  const origin = { lat: Math.round(lat * 100) / 100, lon: Math.round(lon * 100) / 100 };
  const body = "data=" + encodeURIComponent(buildOverpassQuery(origin, radius));

  // Ask every mirror at once and take the first good answer: public
  // Overpass servers are often down, rate-limiting or very slow.
  const attempts = [];
  const controllers = ENDPOINTS.map(() => new AbortController());
  const tryOne = async (url, i) => {
    const started = Date.now();
    const host = new URL(url).host;
    try {
      const r = await fetch(url, {
        method: "POST",
        headers: {
          "Content-Type": "application/x-www-form-urlencoded",
          "User-Agent": USER_AGENT,
          Accept: "application/json",
        },
        body,
        signal: AbortSignal.any([controllers[i].signal, AbortSignal.timeout(25000)]),
      });
      const text = await r.text();
      if (!r.ok) throw new Error(`HTTP ${r.status}: ${text.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").slice(0, 160)}`);
      let json;
      try {
        json = JSON.parse(text);
      } catch {
        throw new Error("Non-JSON reply: " + text.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim().slice(0, 200));
      }
      if (json.remark && /error|timed out/i.test(json.remark)) throw new Error(json.remark);
      attempts.push({ host, ok: true, ms: Date.now() - started });
      return { host, data: cleanResults(parseOverpass(json)) };
    } catch (e) {
      attempts.push({ host, ok: false, ms: Date.now() - started, error: String(e.message || e).slice(0, 240) });
      throw e;
    }
  };

  try {
    const { host, data } = await Promise.any(ENDPOINTS.map(tryOne));
    controllers.forEach((c) => c.abort());
    res.setHeader("Cache-Control", "public, s-maxage=86400, stale-while-revalidate=604800");
    return res.status(200).json({ ...data, source: host, attempts });
  } catch {
    res.setHeader("Cache-Control", "no-store");
    return res.status(502).json({ error: "All map data servers failed", attempts });
  }
}
