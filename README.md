# Nearest Help

A mobile-friendly web app (PWA) that shows the closest **major trauma centre**, **A&E department** and **police station** to you anywhere in the UK.

> In an emergency, call **999**. Ambulance crews decide which hospital a patient goes to: a seriously injured person may be taken past the nearest A&E straight to a major trauma centre. This app is for information only.

## How it works

| What | Source | Notes |
|---|---|---|
| Your location | Browser geolocation, or a postcode via [postcodes.io](https://postcodes.io) | Geolocation needs HTTPS (or `localhost`). |
| Map | Google Maps JS API, or OpenStreetMap tiles via Leaflet if no key | See below. |
| Major trauma centres | Bundled list in `data/trauma-centres.js` | ~35 UK sites, adult/children flagged. Works offline. Verify against official NHS trauma network listings periodically. |
| A&E departments | [OpenStreetMap](https://www.openstreetmap.org) via the [Overpass API](https://wiki.openstreetmap.org/wiki/Overpass_API) | Hospitals tagged `emergency=yes`. |
| Police stations | OpenStreetMap via Overpass | "Active" = currently tagged `amenity=police` (closed stations are normally retagged in OSM). |

The search starts at a 15 km radius and widens to 40 km, then 80 km, until it finds both an A&E and a police station. Distances are straight-line, not driving distance.

## Map provider: Google Maps (with OpenStreetMap fallback)

The map uses **Google Maps** when a key is configured, and falls back to Leaflet + OpenStreetMap when there's no key or Google rejects it.

1. In [Google Cloud Console](https://console.cloud.google.com/google/maps-apis), create a project, enable billing and enable **Maps JavaScript API**.
2. Create an API key and restrict it:
   - *Application restriction:* Websites, e.g. `https://nearest-help.vercel.app/*`, `https://*-adams-projects-d75f318e.vercel.app/*`, `https://ajstephe.github.io/*`, `http://localhost:8080/*`
   - *API restriction:* Maps JavaScript API only
3. Add it as an environment variable named `GOOGLE_MAPS_API_KEY`:
   - **Vercel:** Project → Settings → Environment Variables (Production + Preview), then redeploy.
   - **GitHub Pages:** repo Settings → Secrets and variables → Actions → `GOOGLE_MAPS_API_KEY`.

`scripts/build-config.mjs` writes the key into `config.js` at deploy time, so it never lives in git. Browser map keys are always visible to visitors, which is why the domain restriction matters.

## Run locally

```sh
npm start      # serves on http://localhost:8080
npm test       # unit tests (Node 18+)
```

There's no build step. It's static files, so any static host works.

## Hosting

- **Vercel:** import the GitHub repo at vercel.com/new (framework preset: *Other*, no build command, output directory `.`). Every push to `main` deploys to production and every other branch gets a preview URL. `vercel.json` sets the headers.
- **GitHub Pages:** `.github/workflows/pages.yml` runs the tests and publishes on every push to `main`. Enable it once under Settings → Pages → Source: *GitHub Actions*. Pages on a private repo needs a paid GitHub plan.

Both serve over HTTPS, which the browser needs before it will share your location.

## Ideas for next steps

- Driving time ranking via a routing API (OSRM / Mapbox / Google)
- NHS Directory of Healthcare Services API for authoritative A&E data and live opening status (needs an API key, so it needs a small backend)
- Police front-counter opening hours per force
- Minor injuries units / urgent treatment centres as a separate category
