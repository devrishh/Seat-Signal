# Seat Signal

A Delhi bus and metro journey planner that shows how crowded each ride will be, next to how long it takes and what it costs. It also maps crowding stretch by stretch for every bus route and metro line, and has a Hindi and English trip helper, Saathi, that you can type to or speak to.

Built for the Transport Stack Hackathon 2026, Delhi. Phase 1 was Problem 2 (a crowdedness-aware journey planner); the finale problem is Problem 5 (bus and metro crowding estimation). Bus crowding comes from 2.5 million ONDC e-tickets from October 2026, bus timing from DTC bus GPS, and metro crowding from DMRC gate counts and the DMRC timetable.

- Live app: https://dtc-seat-signal.vercel.app/
- Proposal: [docs/proposal.md](docs/proposal.md) ([PDF](docs/Seat-Signal-Proposal.pdf))
- Technical note: [docs/technical-note.md](docs/technical-note.md) ([PDF](docs/Seat-Signal-Technical-Note.pdf))
- How load is estimated, with every assumption: [docs/methods.md](docs/methods.md)
- Every check, with numbers: [docs/validation.md](docs/validation.md)
- Rebuild everything from the raw data: [docs/rebuild.md](docs/rebuild.md)

## What it does

- **Plan a trip.** Pick two places and a time. Each option shows when the bus or train comes, the trip time including waiting and any walk, how often it runs, how crowded it usually is, your chance of a seat and the fare, with a map coloured by crowding. Sort by fastest, calmest or cheapest. If leaving a little earlier or later is much calmer, it says so. Bus and metro are one switch apart, and metro trips can include a feeder bus to or from the station.
- **Live buses and live traffic.** For trips leaving now, it shows where the next bus is ("4 stops away, due in about 6 min") from the Transport Stack GTFS-Realtime feed, and scales ride times by Google's live road traffic.
- **A second opinion.** Each bus trip also shows the Transport Stack ETA Calculator's ride time next to ours. On 77 real October rides ours was typically 2.4 minutes off and the calculator's 4.3.
- **Best time to travel.** Your trip checked every half hour from 5:30 am to 11 pm.
- **Crowding map.** Pick any bus route or metro line and drag the time slider: each stretch is coloured by how full it is. There is a time-of-day heatmap, a load chart for the busiest stretch, a list of the most crowded stretches, and downloads of every estimate as CSV (`/api/load.csv`).
- **Home.** A map that follows where you are, a Bus | Metro crowd card, the busiest buses and metro lines right now, and where to find a seat.
- **Routes, stops and stations.** Crowding through the day for every route and stop, along each route on a map, and the next trains at every metro station.
- **Saathi, the trip helper.** Type or speak in Hindi, English or a mix ("CP se Dwarka bus, subah 8:30 baje"). Saathi fills the trip in, answers will-I-get-a-seat, how-crowded, how-long, fare and next-bus questions from the same data as the trip page, shows the next trains at a station, and opens any part of the app. It keeps your chats on your device, with buttons to start a new chat or delete old ones. See [Saathi](#saathi) below.
- **Hindi and English** everywhere, light and dark themes, phone and desktop layouts.

### How crowding is measured

- **Bus.** Each e-ticket names where a rider got on and off, so a month of tickets gives the load on every stretch of every route, by half hour and day type. The tickets are a sample of riders, so the **Crowd Index** (0–100, from Comfortable to Packed) is relative. For **seats against a bus**, we scale the sample up with one assumed share of riders and a 70-person bus, which gives an **estimate** of riders per bus and % of capacity, shown with a 0.5×–2× sensitivity range. The assumption and its limits are written down in [docs/methods.md](docs/methods.md).
- **Metro.** DMRC gate entries and exits by hour are spread over the lines with station-to-station trip patterns and the timetable, giving people per train against a full train. Without using the exit counts, the model predicts hourly station exits with r = 0.83 and a 28% median error; with them in the fit, r = 0.99.

## Run it

You need Python 3.10 or newer. The built data (about 10 MB) is in the repo, so you don't need the raw data to run the app.

```bash
git clone https://github.com/devrishh/Seat-Signal.git
cd Seat-Signal
python -m pip install -r requirements.txt
python -m uvicorn backend.app:app --host 0.0.0.0 --port 8000
```

Open http://localhost:8000. To try it on a phone on the same Wi-Fi, open `http://<your computer's IP>:8000`. On Windows you can also double-click `run.bat`. On some Windows machines `pip.exe` is blocked, which is why the commands use `python -m pip`.

The server has no auto-reload: restart it after changing anything in `backend/`.

Run the tests (`pytest` and `httpx` are test-only):

```bash
python -m pip install pytest httpx
python -m pytest tests -q
```

### Keys

Everything works without keys except the parts that need them, which stay hidden. Each key is one line in a file in the repo folder (kept out of git), or an environment variable when hosting.

| What it enables | File | Environment variable |
| --- | --- | --- |
| Live bus positions (Transport Stack GTFS-RT) | `ts_key.txt` | `TS_API_KEY` |
| The ETA Calculator's second opinion | `eta_key.txt` | `TS_ETA_KEY` |
| Google maps and place suggestions (browser key) | `google_maps_key.txt` | `GOOGLE_MAPS_KEY` |
| Google live traffic (server key, Routes API only) | `google_routes_key.txt` | `GOOGLE_ROUTES_KEY` |
| CARTO map tiles | `carto_key.txt` | `CARTO_KEY` |
| Saathi (Gemini) | `gemini_key.txt` | `GEMINI_API_KEY` |
| Saathi backup when Gemini is overloaded (NVIDIA) | `nvidia_key.txt` | `NVIDIA_API_KEY` |

**Maps.** The background is chosen in `frontend/basemap.js`, best first: Google's road map (restyled in Seat Signal's colours, with Hindi labels and a Traffic button) when a Google key is set; CARTO's light and dark maps when a CARTO key is set; OpenStreetMap otherwise. If one refuses (bad key, billing off, quota used up), the map steps down to the next on its own. Every map has a Layers button (Map or Satellite). Place search uses Google's place suggestions when the key works (it needs the Places API (New)), and OpenStreetMap's Photon otherwise. The map background needs an internet connection; everything else works offline.

The map keys go to the browser: browsers send them with every map tile, so visitors can see them by design. Restrict the Google key in the Google Cloud console to your site's addresses (for example `https://dtc-seat-signal.vercel.app/*` and `http://localhost:8000/*`) and to the Maps JavaScript API only, and set a daily quota. The traffic, Gemini and NVIDIA keys stay on the server and never reach the browser.

**Live traffic.** For trips leaving now, each bus leg's ride time is scaled by how much slower or faster Google's Routes API says that stretch of road is than usual for this hour. `/api/traffic_check` says whether it is working. Without the key, trips keep their usual times.

### Saathi

Saathi sorts what you say into a fixed set of intents (plan a trip, ask about this trip, a station, open a page, help) and the page answers from its own data; the model never writes the answers or sees the trip data. Only this site's own page can call `/api/chat`, and each rider, and the site as a whole, has a rate limit.

The chain: `gemini-3.1-flash-lite`, then `gemini-flash-lite-latest` twice if Google returns 429, 500 or 503, then an NVIDIA-hosted model (`nvidia/nemotron-3.5-bolt-e4b`) if an NVIDIA key is set. Set `GEMINI_MODEL`, `GEMINI_FALLBACK` or `NVIDIA_MODEL` to change a model. If every step fails, Saathi says it couldn't answer just now.

### Hosting

The repo runs on Vercel as it is: `index.py` points Vercel to the app, and `.vercelignore` keeps the docs, pipeline, tests and working files out of the deployment. Set the keys above as environment variables. FastAPI is pinned at 0.136.3 in `requirements.txt` because newer versions crash on Vercel. For Render or Railway, `Procfile` has the start command: `uvicorn backend.app:app --host 0.0.0.0 --port $PORT`.

## Rebuild the data

You only need this if the raw data or the method changes. The raw files are too big for the repo (the October ticket CSV, 31 days of bus GPS, the Delhi bus GTFS, and DMRC's GTFS, gate counts and trip table); [docs/rebuild.md](docs/rebuild.md) lists where each comes from and the commands in order. Check what you have with:

```bash
python pipeline/preflight.py
```

The scripts in `pipeline/` write what the app reads into `data/`, and their working files into `work/`.

## API

The app's data is also available as JSON. Interactive docs are at `/docs` on a running server.

| Endpoint | Returns |
|---|---|
| `/api/plan?from=&to=&time=HH:MM&day=weekday\|saturday\|sunday&prefer=balanced\|fastest\|comfort\|cheapest&mode=bus\|metro` | Trip options with time, crowding per stretch, seat chance, fare and a departure tip |
| `/api/besttime?from=&to=&day=` | The trip checked every half hour |
| `/api/stops?q=` | Stop search |
| `/api/stop/{key}?time=&day=` | Every route at a stop, with crowding |
| `/api/routes?q=` | Route search |
| `/api/route/{id}?time=&day=` | Crowding through the day and along the route |
| `/api/pulse?time=&day=` | Citywide bus crowding, busiest and calmest routes |
| `/api/load?mode=bus\|metro&id=&day=` | Load on every stretch by half hour (bus: e-ticket load, buses, riders per bus and % of capacity as an estimate; metro: people per train) |
| `/api/load.csv?mode=&id=&day=` | The same, as CSV |
| `/api/top?mode=&day=&n=` | The most crowded stretches |
| `/api/metro/lines`, `/api/metro/line/{key}` | Metro lines and a line's crowding by hour |
| `/api/metro/stations?q=`, `/api/metro/station/{key}`, `/api/metro/board/{key}` | Station search, a station's crowding, the next trains |
| `/api/metro/pulse` | Metro crowding right now |
| `/api/metro/trip?from=&to=` | A metro trip |
| `/api/feeder`, `/api/feeder/near` | Feeder buses to and from metro stations |
| `/api/live/near?lat=&lon=&km=&routes=` | Live buses near a point |
| `/api/live/bus/{route}?plate=` | One live bus: the stops ahead with expected times, and its route |
| `/api/chat` (POST) | Saathi: sorts a message into an intent (only this site's own page may call it) |
| `/api/validation` | All the checks |

## Project layout

```
backend/app.py         API and the website (FastAPI)
backend/occupancy.py   bus riders per bus and % of capacity (the estimate)
backend/loadexport.py  load as rows: CSV and the most-crowded list
backend/metro.py       metro network, timetable and crowding
backend/chat.py        Saathi: Gemini, then NVIDIA, sorting messages into intents
backend/travel.py      ride times: from real bus trips, else distance and GPS speed
backend/eta.py, feeder.py, live.py, traffic.py, walk.py   ETA second opinion, feeder buses, live buses, traffic, walking
frontend/              HTML, CSS and JavaScript, no build step
frontend/3d/           the 3D bus and metro: src/vehicles.js (source), vehicles.js (bundle), *.webp (stills)
data/                  built data the app reads: crowding model, stops, speeds, fares, metro, bus frequency, checks
pipeline/              scripts that build data/ from the raw files, and the checks
tests/                 pytest tests: PS 5 API, occupancy, CSV, top list, checks, Saathi fallback
docs/                  proposal, technical note, methods, validation, rebuild guide
index.py               entry point for Vercel
```

## Data and credits

- ONDC bus e-ticketing and DTC bus GPS, Delhi, October 2026: Transport Stack and IIIT Delhi.
- Delhi bus GTFS static, feed version 32 (DTC and DIMTS), from Delhi Transport Stack. DMRC GTFS, hourly gate counts and station-to-station trips, from DMRC's open data on the Transport Stack.
- Maps: [Leaflet](https://leafletjs.com) 1.9.4 (BSD-2-Clause), with Google Maps (Maps JavaScript API, through [GoogleMutant](https://gitlab.com/IvanSanchez/Leaflet.GridLayer.GoogleMutant), Beer-ware licence), or CARTO basemap tiles of © OpenStreetMap contributors, or OpenStreetMap tiles; satellite imagery © Esri, Maxar, Earthstar Geographics.
- Fonts: Hanken Grotesk and Archivo, SIL Open Font License.
- 3D vehicles: [three.js](https://threejs.org) (MIT, licence in `frontend/3d/THREE-LICENSE`). To rebuild after editing the source: `npm i three@0.170.0 esbuild` then `npx esbuild frontend/3d/src/vehicles.js --bundle --minify --format=iife --legal-comments=eof --outfile=frontend/3d/vehicles.js`. The stills are drawn from the same models with `Vehicles3D.snapshot(kind, width, height)`.
- Map controls: liquid glass after [liquid-glass-react](https://github.com/rdev/liquid-glass-react) by Max Rovensky (MIT); its displacement map is bundled in `frontend/vendor/liquid-glass`.
