# Rebuild the estimates from the raw data

Everything the app shows is written by scripts in `pipeline/` into `data/`. This page lists the raw inputs, where each one comes from, and the commands in the order to run them. Run every command from the `deploy` folder. The raw files are too big for the repository and some are not ours to republish, so they are named here, not included.

## 1. Check the inputs

```bash
python pipeline/preflight.py
```

It prints `OK` or `MISSING` and the path for each input below, and exits with 1 if a required one is missing. Set `TICKETS_CSV` and `GPS_DIR` if your files are somewhere else.

| Input | Where it comes from | Used by |
|---|---|---|
| `October-Delhi.csv`, October 2026 bus e-tickets | delhi.transportstack.in, "October 2026 bus e-ticketing" | `build_model.py`, `build_fares.py` |
| Delhi bus GTFS (unzipped: `stops.txt`, `stop_times.txt`, `trips.txt`, `routes.txt`, `shapes.txt`) | delhi.transportstack.in, `delhi-bus.zip` | `build_geometry.py`, `build_schedule.py` |
| 31 daily bus GPS databases `bus_movements_2026_10_DD.db` | delhi.transportstack.in, bus GPS, October 2026 | `build_frequency.py`, `gps_speed.py`, `gps_runtimes.py` |
| `work/metro/dmrc_gtfs/`, DMRC's public GTFS | DMRC open data | `build_metro.py`, `build_metro_times.py` |
| `work/metro/gates_sep2024_feb2025.xlsx`, entries and exits by station and hour | DMRC data on the Transport Stack | `build_metro.py` |
| `work/metro/od_apr2023.csv`, trips between every pair of stations, April 2023 | DMRC data on the Transport Stack | `build_metro.py` |

The DMRC files stay in `work/metro/` (git-ignored).

## 2. Build, in this order

```bash
python -m pip install -r requirements-pipeline.txt

# Bus: speeds from the GPS (README.md shows the per-day commands), the crowding model from the tickets, then the stop order from the GTFS
python pipeline/build_speeds.py
python pipeline/build_model.py
python pipeline/build_geometry.py ../gtfs
python pipeline/build_model.py                    # again, so it uses the GTFS stop order

# Bus: timetable, fares and ride times from the GPS slices (README.md shows how to make the slices)
python pipeline/build_schedule.py ../gtfs
python pipeline/build_fares.py
python pipeline/build_runtimes.py work/runtimes work/runtimes/route_stops.json data/runtimes.npz 14,15,16,18

# Bus: buses per route and half hour, and the event days (about 4 minutes per GPS day, about 2 hours in all)
python pipeline/build_frequency.py D:/data-dtc data/frequency.npz data/event_days.json

# Metro: network, timetable and crowding by stretch and hour
python pipeline/build_metro.py
python pipeline/build_metro_times.py

# Lists and files that depend on the above
python pipeline/build_top.py                      # data/top.json, the most crowded stretches
python pipeline/export_load.py out/               # every estimate as gzip CSV, for each day type

# Checks
python pipeline/check_load.py
python pipeline/check_weeks.py
python -m pytest tests -q
```

`build_top.py` and `export_load.py` import the app, so run them after every file in `data/` they read is in place. If you change `data/frequency.npz` or the model, run `build_top.py` again, or `/api/top` serves the old list.

## 3. What each output is

| File | Written by | Holds |
|---|---|---|
| `data/model.pkl.gz` | `build_model.py` | load and crowd index by route, day type, half hour and stretch |
| `data/metro.json` | `build_metro.py` | metro network, trains per hour, people per train, and the gate check |
| `data/frequency.npz`, `data/event_days.json` | `build_frequency.py` | buses per route and half hour from the GPS; days far from their day type |
| `data/top.json` | `build_top.py` | the 100 most crowded stretches for each of bus and metro and each day type |
| `out/load_{bus,metro}_{weekday,saturday,sunday}.csv.gz` | `export_load.py` | every estimate, one row per route or line direction, half hour and stretch |

## 4. Checks that run on the result

`python pipeline/check_load.py` prints the peak and tidal-flow figures, the flow-conservation gap, the metro gate check, the Blue Line example, and the event days. `python -m pytest tests -q` asserts the same things, plus the API inputs and the CSV format.
