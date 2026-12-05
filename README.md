# Seat Signal

A bus journey planner for Delhi that tells you how crowded each bus is likely to be, next to how long it takes and what it costs.

We built it for the Transport Stack Hackathon 2026, Delhi, Problem 2 (crowdedness-aware journey planner). Crowding comes from 2.5 million ONDC e-tickets from October 2026, and travel times from DTC bus GPS.

- Live app: https://dtc-seat-signal.vercel.app/
- Demo video: [docs/seat-signal-demo.mp4](docs/seat-signal-demo.mp4)
- Proposal: [docs/proposal.md](docs/proposal.md)
- Technical note: [docs/technical-note.md](docs/technical-note.md)
- Every check, with numbers: [docs/validation.md](docs/validation.md)

## Run it

You need Python 3.10 or newer. The built data (about 10 MB) is in the repo, so you don't need the raw data to run the app.

```bash
git clone https://github.com/devrishh/Seat-Signal.git
cd Seat-Signal
python -m pip install -r requirements.txt
python -m uvicorn backend.app:app --host 0.0.0.0 --port 8000
```

Open http://localhost:8000. To try it on a phone on the same Wi-Fi, open `http://<your computer's IP>:8000`. On Windows you can also double-click `run.bat`.

On some Windows machines `pip.exe` is blocked, which is why the commands use `python -m pip`.

Live bus positions need a Delhi Transport Stack API key for the GTFS-RT feed: put it in `ts_key.txt` (one line, kept out of git) or a `TS_API_KEY` environment variable. Without one, everything else works and the live parts stay hidden. The second opinion from the Transport Stack ETA Calculator uses its own key, in `eta_key.txt` or `TS_ETA_KEY`.

The map background needs an internet connection; everything else works offline. It is chosen in `frontend/basemap.js`, best first:

1. **Google's road map** ([Maps JavaScript API](https://developers.google.com/maps/documentation/javascript), shown under the Leaflet maps by [GoogleMutant](https://gitlab.com/IvanSanchez/Leaflet.GridLayer.GoogleMutant), bundled in `frontend/vendor/googlemutant`) when a Google key is set. It is restyled in Seat Signal's colours by day and by night, is sharp on high-resolution screens, shows Hindi labels when the app is in Hindi, and has a **Traffic** button on every map that lays Google's live traffic under the crowd lines. Google's logo and copyright stay on the map.
2. **CARTO**'s light and dark maps when a CARTO key is set.
3. **OpenStreetMap**'s own tiles otherwise.

Every map has a **Layers** button (Map or Satellite, and Live traffic on Google maps) (Google's satellite view with its labels, or Esri World Imagery without Google). Place search in the From and To fields uses Google's place suggestions when the Google key works (the key needs the Places API (New)), and OpenStreetMap's (Photon) otherwise. On the trip planner's map you can tap any spot to start or end a trip there.

If one refuses (bad key, billing off, quota used up), the map steps down to the next on its own.

| Key | On your computer (one line, kept out of git) | When hosting |
| --- | --- | --- |
| Google | `google_maps_key.txt` | `GOOGLE_MAPS_KEY` |
| CARTO | `carto_key.txt` | `CARTO_KEY` |
| Google live traffic (server key, Routes API only) | `google_routes_key.txt` | `GOOGLE_ROUTES_KEY` |

**Live traffic.** For trips leaving now, each bus leg's ride time is scaled by how much slower or faster Google's Routes API says that stretch of road is than usual for this hour (live traffic now, against Google's forecast for the same time a week ahead). This needs its own server key, because the map key is locked to the site's address and Google refuses it from a server. `/api/traffic_check` says whether it is working. Without the key, trips keep their usual times.

The map keys go to the browser: browsers send them with every map tile, so visitors can see them by design. Restrict the Google key in the Google Cloud console to your site's addresses (for example `https://dtc-seat-signal.vercel.app/*` and `http://localhost:8000/*`) and to the Maps JavaScript API only, and set a daily quota.

### Hosting

The repo runs on Vercel as it is: `index.py` points Vercel to the app, and `.vercelignore` keeps the docs, pipeline and working files out of the deployment. For Render or Railway, `Procfile` has the start command: `uvicorn backend.app:app --host 0.0.0.0 --port $PORT`.

## What's in the app

- **Home crowd card, bus or metro.** The crowd index card on the home page follows the Bus | Metro switch. For buses it is the network's riders on board against the busiest weekday half hour. For the metro (`/api/metro/pulse`) it is how full a typical rider's train is: each stretch's crowd index, weighted by how many ride it, on the same 0–100 bands. The two lists under it become the busiest and calmest metro lines.
- **Live buses.** When you plan for now, each trip shows where the next bus is ("4 stops away, due in about 6 min"), route pages show the buses on the route, and each trip map shows the live buses on that trip's own routes, from the Delhi Transport Stack GTFS-Realtime feed.
- **A second opinion.** Each trip card also shows the Transport Stack ETA Calculator's ride time next to ours. On 77 real October rides ours was typically 2.4 minutes off and the calculator's 4.3.
- **Plan a trip.** Pick two stops and a time. Each bus option shows when the bus reaches your stop (from the live feed when it can see the bus) and when you arrive, the trip time including waiting and any short walk, how often the bus comes, how crowded it usually is, your chance of a seat, the fare, and a map with each stretch coloured by crowding. Sort by fastest, calmest or cheapest. If leaving a little earlier or later is much calmer, it tells you.
- **Best time to travel.** Your trip checked every half hour from 5:30 am to 11 pm.
- **Crowd right now.** The citywide crowding level, the busiest routes, the big routes with room, and the ones filling up fastest.
- **Routes and stops.** Crowding through the day for every route and stop, and along each route on a map.
- **How we know.** The checks behind the numbers, read live from the data.
- **Choose on map.** The map button at the end of the From and To fields (or "Choose on map" in their suggestions) opens a full-page map. Move the map under the pin, or tap a spot, a stop or a station; the pin snaps to a stop or station right under it and otherwise reads the address. For the start, the pin is the vehicle you'll board in 3D.
- **3D vehicles.** A green non-AC DTC bus, a red AC bus and a Delhi Metro car, modelled in code with three.js (`frontend/3d/src/vehicles.js`). Still pictures of them (`frontend/3d/*.webp`) are the Bus | Metro icons, two home tiles and the boarding pins on trip maps; the live model loads only with the full-page map.

The app follows the current time in Delhi. Use the time button at the top to plan for another day or time.

## Rebuild the data

You only need this if the raw data or the method changes. The raw files are too big for the repo: get the October ticket CSV, the GPS SQLite files and the Delhi bus GTFS from delhi.transportstack.in. Then, from the repo root:

```bash
python -m pip install -r requirements-pipeline.txt
export TICKETS_CSV=path/to/October-Delhi.csv        # Windows: set TICKETS_CSV=path\to\October-Delhi.csv

# 1. Bus speeds from GPS, one day at a time (about 45 s each), then combined
python pipeline/gps_speed.py path/to/bus_movements_2026_10_14.db work/gps/speed_2026_10_14.npz 3
#    repeat for the 15th, 16th and 18th
python pipeline/build_speeds.py

# 2. Crowding model from the tickets (about 30 s)
python pipeline/build_model.py

# 3. Stop order and distances from the GTFS (an unzipped GTFS folder)
python pipeline/build_geometry.py path/to/gtfs

# 4. Run the model again so it uses the GTFS stop order
python pipeline/build_model.py

# 1b. Stop-to-stop ride times from real bus trips (each slice under 3 minutes; repeat for 0-6, 6-12, 12-18, 18-24 and each day)
#     then build the model and test it on a held-out day
python pipeline/gps_runtimes.py path/to/bus_movements_2026_10_14.db work/runtimes/route_stops.json work/runtimes/d14_06.npz 6 12
python pipeline/build_runtimes.py work/runtimes work/runtimes/route_stops.json data/runtimes.npz 14,15,16,18

# 5. Waiting times from the timetable, fares, and the week-to-week check
python pipeline/build_schedule.py path/to/gtfs
python pipeline/build_fares.py
python pipeline/check_weeks.py
```

The scripts write what the app reads into `data/`, and their working files into `work/`. The four GPS days and the stop order are already in `work/`, so steps 1 and 3 can be skipped if you only want to rerun the crowding.

## API

The app's data is also available as JSON. Interactive docs are at `/docs` on a running server.

| Endpoint | Returns |
|---|---|
| `/api/plan?from=&to=&time=HH:MM&day=weekday\|saturday\|sunday&prefer=balanced\|fastest\|comfort\|cheapest` | Trip options with time, crowding per stretch, seat chance, fare and a departure tip |
| `/api/besttime?from=&to=&day=` | The trip checked every half hour |
| `/api/stops?q=` | Stop search |
| `/api/stop/{key}?time=&day=` | Every route at a stop, with crowding |
| `/api/routes?q=` | Route search |
| `/api/route/{id}?time=&day=` | Crowding through the day and along the route |
| `/api/pulse?time=&day=` | Citywide crowding, busiest and calmest routes |
| `/api/live/near?lat=&lon=&km=&routes=` | Live buses near a point, optionally only some routes' |
| `/api/live/bus/{route}?plate=` | One live bus: the stops ahead with expected times, and its route to draw |
| `/api/validation` | All the checks |

## Project layout

```
backend/app.py       API and the website (FastAPI)
backend/travel.py    ride times: stop-to-stop times from real bus trips, else distance and GPS speed
frontend/            HTML, CSS and JavaScript, no build step
frontend/3d/         the 3D bus and metro: src/vehicles.js (source), vehicles.js (bundle), *.webp (stills)
data/                built data the app reads: crowding model, stop positions, speeds, fares, checks
pipeline/            scripts that build data/ from the raw files
work/                pipeline working files: GPS speeds per day, stop order
docs/                proposal, technical note, validation, demo video
index.py             entry point for Vercel
```

## Data and credits

- ONDC bus e-ticketing and DTC bus GPS, Delhi, October 2026: Transport Stack and IIIT Delhi.
- Delhi bus GTFS static, feed version 32 (DTC and DIMTS), from Delhi Transport Stack.
- Maps: [Leaflet](https://leafletjs.com) 1.9.4 (BSD-2-Clause), with Google Maps (Maps JavaScript API, through GoogleMutant, Beer-ware licence), or CARTO basemap tiles of © OpenStreetMap contributors, or OpenStreetMap tiles; satellite imagery © Esri, Maxar, Earthstar Geographics.
- Fonts: Hanken Grotesk and Archivo, SIL Open Font License.
- 3D vehicles: [three.js](https://threejs.org) (MIT, licence in `frontend/3d/THREE-LICENSE`). To rebuild after editing the source: `npm i three@0.170.0 esbuild` then `npx esbuild frontend/3d/src/vehicles.js --bundle --minify --format=iife --legal-comments=eof --outfile=frontend/3d/vehicles.js`. The stills are drawn from the same models with `Vehicles3D.snapshot(kind, width, height)`.
- Map controls: liquid glass after [liquid-glass-react](https://github.com/rdev/liquid-glass-react) by Max Rovensky (MIT); its displacement map is bundled in `frontend/vendor/liquid-glass`.
