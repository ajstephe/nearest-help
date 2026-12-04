# Nearest Help

A mobile-friendly web app (PWA) that shows the closest **major trauma centre**, **A&E department** and **police station** to you anywhere in the UK.

> In an emergency, call **999**. Ambulance crews decide which hospital a patient goes to: a seriously injured person may be taken past the nearest A&E straight to a major trauma centre. This app is for information only.

## How it works

| What | Source | Notes |
|---|---|---|
| Your location | Browser geolocation, or a postcode via [postcodes.io](https://postcodes.io) | Geolocation needs HTTPS (or `localhost`). |
| Major trauma centres | Bundled list in `data/trauma-centres.js` | ~35 UK sites, adult/children flagged. Works offline. Verify against official NHS trauma network listings periodically. |
| A&E departments | `data/places.json`: UK-wide snapshot from [OpenStreetMap](https://www.openstreetmap.org) via [Overpass](https://wiki.openstreetmap.org/wiki/Overpass_API), rebuilt weekly by `.github/workflows/refresh-places.yml` | Hospitals tagged `emergency=yes`, plus every major trauma centre (OSM sometimes misses their A&E tag). Children's hospitals only shown when "Patient is a child" is ticked. |
| Police stations | Same snapshot | "Active" = tagged `amenity=police`. Data centres, training/forensic/custody sites, "former" stations and "no public desk" sites are filtered out. |
| Live fallback | `/api/nearby` (Vercel function), then direct Overpass | Only used if the snapshot can't load. Public Overpass servers are often slow or down. |

The app shows when the list was last updated, and **↻ Refresh data** re-downloads the latest snapshot (bypassing the phone's cache) and re-runs the current search. To pull brand-new data from OpenStreetMap right away, run the *Refresh places data* workflow from GitHub → Actions → Run workflow.

Searches run in the browser against the snapshot, so they're instant and work offline once the app has been opened. Distances are straight-line, not driving distance.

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
