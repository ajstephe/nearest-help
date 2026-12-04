import { test } from "node:test";
import assert from "node:assert/strict";
import handler from "../api/nearby.js";

function mockRes() {
  const r = { statusCode: 200, headers: {}, body: null };
  r.status = (c) => ((r.statusCode = c), r);
  r.json = (b) => ((r.body = b), r);
  r.setHeader = (k, v) => (r.headers[k] = v);
  return r;
}

test("rejects non-UK or missing coordinates", async () => {
  for (const q of [{}, { lat: "40.7", lon: "-74" }, { lat: "abc", lon: "1" }]) {
    const res = mockRes();
    await handler({ query: q }, res);
    assert.equal(res.statusCode, 400);
  }
});

test("queries mirrors in parallel and returns the first good answer", async () => {
  const calls = [];
  const orig = globalThis.fetch;
  globalThis.fetch = async (url, opts) => {
    calls.push({ url, ua: opts.headers["User-Agent"] });
    if (calls.length === 1) return { ok: false, status: 429, text: async () => "<p>Too many requests</p>" };
    return {
      ok: true,
      text: async () => JSON.stringify({ elements: [
        { type: "node", id: 1, lat: 53.79, lon: -1.55, tags: { amenity: "police", name: "Test Station" } },
      ] }),
    };
  };
  try {
    const res = mockRes();
    await handler({ query: { lat: "53.7997", lon: "-1.5492", radius: "15000" } }, res);
    assert.equal(res.statusCode, 200);
    assert.equal(res.body.police[0].name, "Test Station");
    assert.ok(res.body.attempts.some((a) => a.error === "HTTP 429:  Too many requests "));
    assert.equal(calls.length, 4);
    assert.match(calls[0].ua, /nearest-help/);
    assert.match(res.headers["Cache-Control"], /s-maxage/);
  } finally {
    globalThis.fetch = orig;
  }
});

test("returns 502 with per-server errors when all mirrors fail", async () => {
  const orig = globalThis.fetch;
  globalThis.fetch = async () => { throw new Error("boom"); };
  try {
    const res = mockRes();
    await handler({ query: { lat: "51.5", lon: "-0.12" } }, res);
    assert.equal(res.statusCode, 502);
    assert.equal(res.body.attempts.length, 4);
  } finally {
    globalThis.fetch = orig;
  }
});
