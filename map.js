// Map provider abstraction. Uses Google Maps when an API key is configured
// (window.APP_CONFIG.googleMapsKey), otherwise falls back to Leaflet +
// OpenStreetMap tiles. Both expose the same small interface:
//   clear(), addMarker({ lat, lon, color, label, popupHtml }), fit(points)

const UK_CENTRE = { lat: 54.5, lon: -3 };

function loadGoogleMaps(key) {
  if (window.google?.maps?.Map) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const cb = "__onGoogleMapsLoaded";
    window[cb] = () => { delete window[cb]; resolve(); };
    const s = document.createElement("script");
    s.src =
      "https://maps.googleapis.com/maps/api/js?key=" + encodeURIComponent(key) +
      "&callback=" + cb + "&loading=async&region=GB&language=en-GB";
    s.async = true;
    s.onerror = () => reject(new Error("Google Maps failed to load"));
    document.head.appendChild(s);
  });
}

async function createGoogleMap(el, key) {
  await loadGoogleMaps(key);
  // With loading=async, classes must be pulled in via importLibrary.
  const gm = window.google.maps;
  const [maps, marker, core] = await Promise.all([
    gm.importLibrary("maps"),
    gm.importLibrary("marker"),
    gm.importLibrary("core"),
  ]);
  const g = {
    Map: maps.Map,
    InfoWindow: maps.InfoWindow,
    Marker: marker.Marker,
    LatLngBounds: core.LatLngBounds ?? gm.LatLngBounds,
    SymbolPath: core.SymbolPath ?? gm.SymbolPath,
    event: core.event ?? gm.event,
  };
  const map = new g.Map(el, {
    center: { lat: UK_CENTRE.lat, lng: UK_CENTRE.lon },
    zoom: 5,
    mapTypeControl: false,
    streetViewControl: false,
    fullscreenControl: true,
    gestureHandling: "cooperative",
  });
  const info = new g.InfoWindow();
  let markers = [];
  return {
    provider: "google",
    clear() {
      markers.forEach((m) => m.setMap(null));
      markers = [];
      info.close();
    },
    addMarker({ lat, lon, color, label, popupHtml }) {
      const m = new g.Marker({
        map,
        position: { lat, lng: lon },
        title: label,
        icon: {
          path: g.SymbolPath.CIRCLE,
          scale: 9,
          fillColor: color,
          fillOpacity: 0.95,
          strokeColor: "#ffffff",
          strokeWeight: 2,
        },
      });
      m.addListener("click", () => {
        info.setContent(popupHtml);
        info.open({ map, anchor: m });
      });
      markers.push(m);
    },
    fit(points) {
      if (points.length === 1) {
        map.setCenter({ lat: points[0][0], lng: points[0][1] });
        map.setZoom(14);
        return;
      }
      const b = new g.LatLngBounds();
      points.forEach(([lat, lng]) => b.extend({ lat, lng }));
      map.fitBounds(b, 40);
      g.event.addListenerOnce(map, "idle", () => {
        if (map.getZoom() > 15) map.setZoom(15);
      });
    },
  };
}

function createLeafletMap(el) {
  const L = window.L;
  if (!L) return null;
  el.innerHTML = "";
  const map = L.map(el, { zoomControl: true });
  L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
    maxZoom: 19,
    attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
  }).addTo(map);
  const layer = L.layerGroup().addTo(map);
  map.setView([UK_CENTRE.lat, UK_CENTRE.lon], 5);
  return {
    provider: "leaflet",
    clear: () => layer.clearLayers(),
    addMarker({ lat, lon, color, popupHtml }) {
      L.circleMarker([lat, lon], { radius: 8, color, fillOpacity: 0.85 })
        .bindPopup(popupHtml)
        .addTo(layer);
    },
    fit: (points) => map.fitBounds(points, { padding: [30, 30], maxZoom: 14 }),
  };
}

let mapPromise;

export function getMap(el) {
  if (!mapPromise) {
    // Google calls this when the key is rejected (bad key, billing off,
    // wrong referrer) - possibly after the map was already created. Swap to
    // OpenStreetMap and let the app redraw its markers.
    window.gm_authFailure = () => {
      console.warn("Google Maps key rejected - falling back to OpenStreetMap");
      mapPromise = Promise.resolve(createLeafletMap(el));
      window.dispatchEvent(new Event("mapproviderchange"));
    };
    const key = window.APP_CONFIG?.googleMapsKey;
    mapPromise = key
      ? createGoogleMap(el, key).catch((e) => {
          console.warn(e.message, "- falling back to OpenStreetMap");
          return createLeafletMap(el);
        })
      : Promise.resolve(createLeafletMap(el));
  }
  return mapPromise;
}
