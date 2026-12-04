// Caches the app shell so it opens without signal. Live A&E/police lookups
// still need a connection; the bundled trauma centre list works offline.
const CACHE = "nearest-help-v2";
const SHELL = [
  "./", "./index.html", "./styles.css", "./app.js", "./geo.js", "./map.js", "./config.js",
  "./data/trauma-centres.js", "./manifest.webmanifest", "./icon.svg",
  "./vendor/leaflet/leaflet.js", "./vendor/leaflet/leaflet.css",
];
self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});
self.addEventListener("activate", (e) => {
  e.waitUntil(
    caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});
self.addEventListener("fetch", (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== "GET" || url.origin !== location.origin) return;
  // Network first so updates land quickly; fall back to cache offline.
  e.respondWith(
    fetch(e.request)
      .then((res) => { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(e.request, copy)); return res; })
      .catch(() => caches.match(e.request))
  );
});
