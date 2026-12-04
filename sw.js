// Caches the app shell so it opens without signal. Live A&E/police lookups
// still need a connection; the bundled trauma centre list works offline.
const CACHE = "nearest-help-v10";
const SHELL = [
  "./", "./index.html", "./styles.css", "./app.js", "./geo.js",
  "./data/trauma-centres.js", "./data/places.json", "./data/extra-ae.js", "./manifest.webmanifest", "./icon.svg", "./favicon.ico",
  "./icons/apple-touch-icon.png", "./icons/icon-192.png",
  "./vendor/leaflet/leaflet.js", "./vendor/leaflet/leaflet.css",
];
self.addEventListener("install", (e) => {
  // Cache files one by one so a single missing file can't break install.
  e.waitUntil(
    caches.open(CACHE)
      .then((c) => Promise.allSettled(SHELL.map((u) => c.add(u))))
      .then(() => self.skipWaiting())
  );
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
