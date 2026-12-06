# PS 5 gap closure: design

Date: 6 Dec 2026. Finale: 11 Dec 2026, IIIT Delhi. Status: for approval; nothing built yet.

## Intent and why

PS 5 ("Metro and bus crowding estimation") is judged on "a sound method for turning taps into on-board load, checked against known peak
patterns" (brief, header table). Seat Signal already meets the three published success criteria (queryable or visual estimates by segment and time
band; documented method; results match known peaks). We checked the full brief (Google Doc "transport-stack-hackathon-problem-5") against the
code and found the *Expected deliverables* and *Things to think about* sections are only partly met. This work closes those gaps so the entry
is complete on every line of the brief and stands out on method honesty.

## Goals

1. **Open-format load estimates** (CSV) for every segment, direction, half hour and day type, for bus and metro.
2. **Most crowded segments and times** list for metro and for buses, with load and crowding level for each.
3. **Capacity-based crowding level for buses** (the brief: "Turn load into a crowding level, using the capacity of the train or bus"), labelled as an estimate
   (approach C below). Metro already uses capacity.
4. **Heatmap of crowding across the day** and **a chart of load along the line**, on the Crowding map page (the brief's own examples).
5. **Technical note answers every "Things to think about" bullet** and the deliverable "how you decide which path a metro passenger took".
6. **Checks of results** extended: loads vs station entry and exit totals; flow continuity along a route; the brief's Blue Line example.
7. **Code that rebuilds the estimates from raw data**: one documented order of commands, with a preflight check of inputs.
8. **Input edge cases** of `/api/load` fixed (bad `day` or `mode` no longer silently become weekday or bus).

## Non-goals

- No change to the journey planner's crowd levels or seat chance (they keep the relative index).
- No Parquet (CSV is named as acceptable), no machine learning, no new data purchases.
- Airport Express and Aqua line: no gate data exists for them. We say so plainly; we do not invent numbers.

## Anti-goals (a failure even if it technically works)

- Presenting an assumption-based bus occupancy as measured fact.
- Making the existing planner or Crowding map slower or less clear for ordinary riders.
- Committing DMRC raw data, keys, or files too big for the repo and Vercel.

## Constraints

- Static front end, FastAPI back end, Vercel serverless (size and time limits). Light and dark themes, phone and desktop, Hindi for every new UI string.
- Raw DMRC files stay in gitignored `work/metro/`. Real-bus GPS slices exist in `work/runtimes/` (days 14, 15, 16 weekday, 18 Sunday, four 6-hour slices each).
- Five days to the finale: work ordered so each step is demonstrable on its own.

## Approaches considered (bus capacity)

- **A. Capacity-based, with a stated assumption.** Scale the e-ticket sample to estimated riders, divide by real buses per half hour, divide by bus capacity.
  Follows the brief; the sample share is our assumption.
- **B. Keep the relative index; add riders per bus.** Safest, but does not follow "using the capacity".
- **C. A, plus an explicit "estimate" label and a sensitivity range in the note and the API.** *Chosen by the user.* It answers the brief and stays honest.

## Design

### 1. Bus occupancy (estimate)

For each route direction, stretch and half hour (day type d):

- `share`: fraction of riders who appear as e-tickets. Calibrated once: weekday e-tickets per day (about 105,000 in October 2026, from `model.pkl.gz`
  `daily_totals`) divided by public daily DTC ridership (about 25.6 lakh in FY2024-25 per the Economic Survey of Delhi 2025-26, as reported in the press;
  another source says 14.5 lakh, so we also show 0.5× and 2× of the share). Central about 4%.
- `buses`: buses that passed the stretch in that half hour, counted from the real GPS trips (`work/runtimes`), weekday = mean of days 14–16, Sunday = day 18,
  Saturday = mean of the two (as already done for speeds). Routes without GPS trips fall back to the GTFS timetable (`data/schedule.json`); if neither, no estimate
  and the route is marked "limited data".
- `on_board = load / share`; `per_bus = on_board / buses`; `pct_capacity = per_bus / capacity`.
- `capacity`: 70 people per standard 12 m bus (35 seats + 35 standing at comfortable density). One constant in one place, named an assumption.
- New fields in `/api/load` for bus: `buses`, `per_bus`, `pct_capacity`, `level_cap`, plus `per_bus_low` and `per_bus_high` (the sensitivity range). Bands for `level_cap`
  follow the metro rule: Comfortable while most can sit (< 50% of capacity), Moderate to 85%, Busy to 110%, Packed beyond.
- The planner keeps its own relative index. The Crowding map shows the capacity-based line for buses, always with the word "estimate".

### 2. Exports

- `GET /api/load.csv?mode=bus|metro&day=weekday|saturday|sunday[&id=]` streams rows (generator, no whole-file memory). Columns: `mode, route_or_line, direction, day_type, half_hour_start, seq,
  from_stop, to_stop, load, load_unit, crowd_index, level` plus bus-only `buses, est_on_board, est_per_bus, pct_capacity` and metro-only `people_per_train, pct_capacity`.
- `pipeline/export_load.py` writes the same rows as gzip files for the submission zip (not committed: too large).
- Crowding map gets "Download CSV" links (this route or line; everything for the day type).

### 3. Most crowded list

- `GET /api/top?mode=&day=&n=20`: the busiest (route or line, direction, stretch, half hour), at most one entry per route or line direction, ranked by `pct_capacity` (bus where available, else index; metro by `pct_capacity`).
  Each entry: stretch names, time, load, level.
- Shown on the Crowding map ("Most crowded stretches") for bus and metro, and copied into the technical note.

### 4. Heatmap and chart

- On the Crowding map (bus and metro): a heatmap, stretch (along the line) by half hour, coloured by crowd index with the same four levels; tapping a cell sets the slider time and highlights the stretch.
- A "load along the line" bar chart for the selected time (people per train, or estimated people per bus) next to the stations list.
- Accessibility: text summary above the heatmap ("busiest at 9:00 between X and Y"); colours never the only signal (levels named on hover or tap). Hindi strings added.

### 5. Method answers (docs/methods.md and docs/technical-note.md)

Each brief bullet gets a paragraph: metro multi-line trips (shortest path by timetable time plus 5 min per change; **sensitivity run**: split a trip across paths within 5 min of the shortest and
report the change in gate checks and top stretches; the split is adopted only if the gate check improves); bus tap-outs missing (count of rows without a usable alighting; rule: drop, or infer from the route's own alighting shares that hour; what we did); a tap tells entry not train (hourly flow spread evenly over trains in
that hour); frequency (metro ÷ trains per hour; bus ÷ GPS buses per half hour); other payments (`share`, sensitivity); weekdays, weekends, holidays and events (day types from the data; Oct 2 and 20
found as holidays; event days are flagged by daily totals far from their day type and listed).

### 6. Checks

Extend `pipeline/check_load.py`: (a) metro: predicted entries and exits by station and hour vs the gate data (r and median error), and total flow conserved; (b) bus and metro flow continuity: load change between consecutive stretches equals
boardings minus alightings; (c) the brief's Blue Line example (busiest stretches in the morning peak, direction flip in the evening) as an asserted test; (d) top-list sanity against known corridors (Yellow Line city centre, Blue Line towards Noida).

### 7. Rebuild

`docs/rebuild.md` plus `pipeline/preflight.py`: lists every raw input (ticket CSV, GTFS, DMRC gate counts and trip pattern, GPS slices), where it comes from, whether it is present, then the commands in order. Non-committable
inputs are named, not included.

### 8. Edge cases

`/api/load`: `day` accepts weekday, saturday, sunday (and `holiday` as sunday); anything else is 400. `mode` other than bus or metro is 400. Out-of-range `time` is clamped. `dir` for metro stays clamped. Unknown route or line stays 404.

## Order of work (each step demonstrable)

1. Validation fixes, CSV endpoint, top list endpoint (backend).
2. Bus occupancy estimate (calibration script, `/api/load` fields, sensitivity).
3. Crowding map: heatmap, line chart, top list, download links, Hindi.
4. Checks and technical note updates; rebuild guide and preflight.
5. Metro path-split sensitivity run (report only unless it improves the gate check).

## What is left to the builder

Exact colours and layout of heatmap and chart within the existing design system; CSV column order; how the GPS slice trip counts are cached (build step, written to `data/`).

## My calls (not yet agreed with the user)

- Capacity 70 per bus and the level bands for buses; share about 4% with a 0.5×–2× range; GTFS fallback for frequency; one entry per route in the top list; CSV served by streaming rather than as committed files; the metro path split only reported unless it helps.
