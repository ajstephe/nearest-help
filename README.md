# Nearest Help

A mobile-friendly web app (PWA) that shows the closest **major trauma centre**, **A&E department** and **police station** to you anywhere in the UK.

> In an emergency, call **999**. Ambulance crews decide which hospital a patient goes to: a seriously injured person may be taken past the nearest A&E straight to a major trauma centre. This app is for information only.

## How it works

| What | Source | Notes |
|---|---|---|
| Your location | Browser geolocation, or a postcode via [postcodes.io](https://postcodes.io) | Geolocation needs HTTPS (or `localhost`). |
| Major trauma centres | Bundled list in `data/trauma-centres.js` | ~35 UK sites, adult/children flagged. Works offline. Verify against official NHS trauma network listings periodically. |
| A&E departments | [OpenStreetMap](https://www.openstreetmap.org) via the [Overpass API](https://wiki.openstreetmap.org/wiki/Overpass_API) | Hospitals tagged `emergency=yes`. |
| Police stations | OpenStreetMap via Overpass | "Active" = currently tagged `amenity=police` (closed stations are normally retagged in OSM). |

The search starts at a 15 km radius and widens to 40 km, then 80 km, until it finds both an A&E and a police station. Distances are straight-line, not driving distance.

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
