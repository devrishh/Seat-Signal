# Seat Signal: validation report (Phase 1)

Every figure here is produced by the pipeline and can be regenerated:
`data/validation.json` (crowding and stop order, from `pipeline/build_model.py`) and
`data/speeds.json` (travel speeds, from `pipeline/build_speeds.py`). The app shows the same
numbers on its *How we know* page, read live from `/api/validation`.

## 1. Data used

| | |
|---|---:|
| E-tickets in the October 2026 file | 2,559,899 |
| Tickets used in the crowding model | **2,502,990 (97.8%)** |
| Dropped: origin and destination are the same stop | 107 |
| Dropped: travel against the route's stop order | 28,518 (1.1%) |
| Dropped: noise stops (fewer than 5 tickets on that route) | the rest |
| Route directions modelled | 1,792 |
| Stops indexed (after cleaning names, e.g. "Bdr" → "Border", "(T)" removed) | 6,088 |
| Bus GPS used for speeds | 14, 15, 16 October (weekdays) and 18 October (Sunday) |
| Buses seen in the GPS per day | 6,032 – 6,103 |
| GPS pings per day in the files / used (every 3rd ping) | about 29 million / about 7.5 million |
| Static schedule (GTFS) for stop positions | Delhi bus GTFS, 2022–23 edition (DIMTS/DTC), Transitland archive |

## 2. Is the stop order right?

The ticket file has stop names but no stop sequence. Each route is lined up with the same
route in the Delhi bus GTFS, matching our stop names against that route's own stops only.
Stops the GTFS can't place are put where their riders' tickets say they belong. Routes the
GTFS doesn't know keep an order inferred from ticket start and end pairs.

| | |
|---|---:|
| Routes ordered by the GTFS | 1,125 of 1,792 (**84.7% of tickets**) |
| **Independent check:** tickets between two GTFS-placed stops that ride forwards | **99.4%** of 1,890,032 |
| All tickets that ride forwards, every route | 98.9% |
| Routes where at least 95% of tickets ride forwards | 92.4% |
| Busiest routes: 717A UP / DOWN, 729 DOWN / UP | 99.1% / 99.96%, 99.99% / 99.8% |

The independent check matters: the GTFS was made years earlier by a different organisation,
yet riders in October 2026 travel along it 99.4% of the time. If the matching were wrong,
about half of those tickets would appear to travel backwards.

Before the GTFS was added, the order inferred from tickets alone had 95.4% of tickets
riding forwards, but it put some stops in the wrong place (for example a Janakpuri stop
between ITO and Mandi House on route 740). That broke travel times and put crowding on the
wrong stretch. The GTFS order fixes both.

## 3. Travel times

A ride is timed stretch by stretch. Each stretch's **length** comes from the GTFS stop
positions along the route. Each stretch's **speed** is how fast GPS-tracked buses actually
moved through that ~1 km grid cell in that half hour, including time stopped at signals and
bus stops. Buses standing still for 10 minutes or more (layovers at terminals) are left out.

| | |
|---|---:|
| Tickets on routes with a measured length (GTFS path, or end-to-end distance × 1.375 detour) | **99.9%** |
| Weekday bus movement in grid cells with their own measured speed | 99.6% |
| **Held-out check:** 16 Oct speeds predicted from 14–15 Oct, typical (median) error | **9.7%** |
| Same check: share of bus movement predicted within 20% | 74.0% |

Average weekday bus speed across Delhi (km/h):

| 3 am | 7 am | 9 am | 12 pm | 3 pm | 6 pm | 7 pm | 9 pm | 11 pm |
|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| 21.1 | 17.5 | 14.5 | 13.4 | 13.8 | **11.2** | 11.2 | 14.8 | 18.7 |

Sunday is faster through the day (14.7 km/h at noon, 13.2 at 6 pm).

Spot checks (weekday, from the app):

| Trip | Route | Distance | Time |
|---|---|---:|---:|
| Dhaula Kuan → ITO, 10:43 am | 720 | 9.7 km | 36 min |
| Dhaula Kuan → ITO, 6:30 pm | 720 | 9.7 km | 51 min |
| Anand Vihar ISBT → Uttam Nagar Terminal, 10:43 am | 740 NS | 37.1 km | about 2.5 h |

**Safeguards.** A change of bus is only offered where both routes really stop at the same
place: 140 stop names refer to more than one place in Delhi (there is more than one Ganesh
Nagar). A ride whose GTFS distance is shorter than the straight line between its end stops
is timed from the straight line instead. In a sweep of 900 random trips between the 400
busiest stops (5,790 options), none implied a speed below 5 or above 35 km/h, and only 5
came out shorter than 80% of the straight-line distance, all of them trips under 2 km where
stop positions differ by a few hundred metres. 99.8% of options were timed from GPS speeds.

## 4. Do the crowding peaks match known patterns?

Average weekday boardings per half hour:

| Window | Boardings per half hour | vs midday |
|---|---:|---:|
| Morning peak, 8–11 am | 5,767 | **4.2×** |
| Midday, 12–4 pm | 1,366 | 1.0× |
| Evening peak, 5–9 pm | 3,979 | **2.9×** |
| Late night, 10 pm–midnight | 456 | 0.3× |

The busiest weekday half hour is 9:00–9:30 am, and the slowest buses are at 6–8 pm, the
evening rush. Both line up with commute hours.

## 5. Weekday, weekend and holiday

| Day type | Days | Average e-tickets per day |
|---|---:|---:|
| Weekday | 20 | 100,028 |
| Saturday | 5 | 79,496 |
| Sunday or holiday | 6 | 49,155 |

Holidays were found from the data alone, as weekdays with under 70% of normal demand:
**2 October** (Gandhi Jayanti, 45,705 riders) and **20 October** (56,101 riders). Both are
modelled as Sunday-type days.

## 6. Known limits

- **E-tickets are a sample.** ONDC tickets are some of the riders, so the Crowd Index is
  relative, not a passenger count. Routes with fewer than 600 tickets are labelled "limited
  data" and are left out of trip results whenever better routes exist.
- **Saturday speeds** are the average of weekday and Sunday speeds; no Saturday GPS was
  processed (adding one more day file fixes this).
- **The GTFS is the 2022–23 edition.** About 15% of tickets are on newer routes it doesn't
  list (D-series, ML, 801 airport services). They are timed from the distance between their
  two end stops.
- **Backup ride times come from four days of GPS** (14, 15, 16 and 18 October). Stretches no bus was
  seen on fall back to the route's length and the area's measured speed.

## 7. Refinements: ETA Calculator times, out-of-place stops, pace, places, Hindi

- **Ride times from the Transport Stack ETA Calculator.** Every bus ride shown in a trip is now
  timed by the Transport Stack ETA Calculator, asked for that route between the two stops at that
  time (all legs in parallel, cached for 15 minutes, a 7-second budget). A ride it doesn't answer
  for in time, or answers only with another route, keeps the GPS time, and the card says which.
  Best time scales each half hour by the ETA Calculator's answer at the nearest of 8:30 am,
  1:30 pm and 6:30 pm. The GPS model is the backup, and is still what the checks in section 3
  measure.
- **Stops the timetable lists out of place.** Bus GPS shows 22 stops on 21 routes that buses
  actually serve later in the trip than the timetable says (for example Najafgarh Chawla Stand
  on 978 up). A stop is flagged when, on at least 70% of 30+ trips, buses skip ahead more than
  three stops after it and the stretch to it runs implausibly slowly (under 8 km/h with a gap of
  4+ minutes). Trips no longer start or end at those stops on those routes, and route and trip
  pages strike them through with a note. (`pipeline/find_misplaced.py`, `data/misplaced.json`)
- **Running late or early.** The live feed gives each bus's trip start time. Comparing how long
  it has taken to reach its current stop with how long buses usually take shows whether that
  bus is running slower or faster than usual; the card and map say so when the gap is 4
  minutes or more.
- **Start or end anywhere.** From and To accept a bus stop, the rider's GPS position or any
  searched place (addresses and landmarks from OpenStreetMap via Photon). For a place, every
  stop within 1 km is tried (the nearest three up to 2.5 km if none is that close), with the walk
  from the place itself added, so the stop picked is the one that gives the best trip, not just the
  nearest one, which may have no bus to the destination. The results list the other stops near
  the place with their own trip times, and any of them can be chosen instead.
- **Hindi.** The whole interface can switch to Hindi from the top bar (or the "How we know"
  page). Stop and route names stay as they appear on DTC boards, since there is no official
  Hindi list of stop names. The choice is remembered, and a phone set to Hindi opens in Hindi.

## 8. Metro: network, crowding and bus + metro trips

Sources: DMRC's public timetable (GTFS: stations, line order, every train), DMRC hourly entries and
exits at every station for every day from September 2024 to February 2025, and DMRC's
station-to-station trips for April 2023. Built by `pipeline/build_metro.py` into `data/metro.json`.

- **Stations matched.** 246 of 247 gate codes matched to timetable stations
  (by name, within the same line). Krishna Park Extension, opened after the timetable was published,
  is the one left out.
- **Volume.** 51.9 crore station entries over six months; 31.0 lakh on an
  average weekday. 125 weekdays, 25 Saturdays and 31 Sundays or holidays (holidays found as
  weekdays far below their month's usual weekday).
- **Who goes where.** April 2023's trips from each station correlate 0.986 with 2024-25 entries,
  so its pattern of destinations is still a fair guide. For each hour the pattern is fitted
  (iterative proportional fitting) to that hour's entries and to exits half an hour later.
- **Check without the answer.** Fitting each hour to daily exit shares only, the paths predict the
  hourly exits counted at the gates with correlation 0.83 and a typical error of 28%. With
  the hourly exits used in the fit: 0.989 and 11%.
- **On the train.** Every trip takes the quickest path (running time from the timetable plus 5
  minutes per change of line) and counts on each stretch in the hour it passes; the average trip is
  41 minutes. Riders per hour over trains per hour gives people per train, against about 50
  seats and 300 places per coach (DMRC's figures; 8 coaches on the Red, Yellow and Blue lines, 6 on
  the others, 4 on the Grey line and 3 on the Rapid Metro assumed).
- **Levels** share the bus index's bands: comfortable while most riders can sit, then a quarter, 60%
  and all of the standing room. The Airport Express and the Aqua Line are not in the gate data, so
  they show their timetable but no crowding.
- **Limits.** The public timetable lists far fewer trains in some directions than the other, so each
  stretch takes the fuller direction's trains per hour; it has weekday trains only, used for every
  day. Gate counts don't include people changing lines inside a station, which the paths add back.
- **Trips with the metro.** Plan a trip adds metro options: walking to a station within 1.2 km,
  or a direct bus to a station within 6 km when none is a walk away, the same at the other end;
  3 minutes from the street to the platform and 2 back out; metro fares from DMRC's distance slabs
  (25 August 2025).

## 9. Feeder bus plan (Problem 4)

Built by `pipeline/feeder_stations.py` (which stations) and `pipeline/build_feeder.py` (routes,
buses, charging, GTFS) into `data/feeder_plan.json` and `data/feeder_gtfs.zip`; shown on the
"Planners" page and served at `/api/feeder` and `/api/feeder/gtfs`.

- **Which stations.** No list of target stations was given, so stations are chosen from the data:
  every metro station inside Delhi's boundary (OpenStreetMap) with gate counts, ranked by weekday
  entries and exits (45%), buildings within 2.5 km that no DEVi stop is within 500 m of (40%), and
  how few of the station's riders today's city buses bring (15%). DEVi routes are the 230 route
  directions numbered D-... in the October 2026 e-tickets. The top 45 are considered.
- **Roads.** OpenStreetMap (Geofabrik Northern Zone, 1 Dec 2026): 30,035 km of drivable road
  in Delhi checked, 3,559 km wider than 6 m on each side. Width from the width tag where
  there is one, else lanes x 3.5 m on that side, else the road type (a divided trunk, primary or
  secondary road counts as 2 lanes, 7 m, a side; other roads don't qualify). Each source's share is
  on the Planners page; the rule leaves feeders on the arterial roads.
- **Routes.** From each station, every road path of 2 to 7 km each way on qualifying roads is a
  candidate (one per 500 m square of end point); the way back may take the other carriageway.
  Stops every 400 m, named after the nearest existing bus stop.
- **Traffic.** Each stretch is timed at the speed buses really ran in that area at that hour (GPS,
  14-18 Oct 2026); a route's buses are sized for its slowest round trip between 8 and 10 am and
  6 and 7 pm, plus 5 minutes at each end.
- **Choosing.** Routes are added one at a time, each the one that brings the most unserved buildings
  within 400 m per bus (buildings within 800 m of the station, or 500 m of a DEVi stop,
  count for nothing), while a bus still adds at least 25 buildings; spare buses then make routes
  more frequent (8 minutes at peak), and only then are more routes added.
- **Result.** 63 routes from 29 stations, 500 buses, 24,460 buildings newly within
  400 m of a stop; every route meets the length, width and charging rules.
- **Charging.** A 9 m e-bus like DEVi's (over 200 km a charge; planned on 80%, about 0.9 kWh/km,
  an assumption). Buses leave the depot full; off-peak, when service halves, the resting half charge
  at the station on 60 kW chargers (270 in all). Each route's lowest charge in the day is
  in the plan; none goes below 10% of the usable range.
- **GTFS.** The plan is a frequency-based GTFS feed (agency, stops, routes, trips both ways,
  stop_times, frequencies by period, shapes, calendar), following gtfs.org's Schedule reference.
- **Limits.** Buildings stand in for homes (OpenStreetMap has no population). The width rule is
  applied from estimates where OSM has no width or lanes. The riders-reached figure assumes a
  station's riders live in proportion to the buildings around it.

## 10. PS 5 checks added on 6 December

Run `python pipeline/check_load.py`; `python -m pytest tests -q` asserts them.

| Check | Result |
|---|---|
| Sanity check on the stored arrays: riders on board summed over all routes against the network total in the model (true by construction; catches a corrupted file) | largest relative gap 5.0e-08 |
| Routes whose stored load is finite and never negative | 1,792 of 1,792 |
| Metro hourly exits by station, predicted without the exit counts | r = 0.831, median error 28% (246 of 247 gate codes matched) |
| Same, with the exit counts in the fit (not independent) | r = 0.989, median error 10.9% |
| Blue Line, weekday | 9:00 heavier towards Noida Electronic City, busiest Mayur Vihar Ext to New Ashok Nagar, 1,436 people a train, index 76. 6:30 pm heavier towards Dwarka Sector 21, busiest Noida Sector 15 to New Ashok Nagar, 1,695, index 83. The direction flips. |
| Metro path rule: quickest path against sharing near-equal paths | no change in the gate check or the busiest ten stretches (`docs/path_split_result.md`) |
| Bus GPS days, October 2026 | 31 days, 1,652 routes. Trips a day: 64,000 to 108,000; 10 days flagged, see `docs/methods.md` section 9 |
| Bus occupancy estimate at 9 am on a weekday | 1,053 of 1,792 routes have one. Median stretch of a route at 16% of a 70-person bus (10th to 90th percentile of routes 1% to 60%); busiest stretch of a route 49% (6% to 161%) |

What the checks do not show: the bus estimate is not checked against a count of people on a bus (none exists in the data). It depends on the e-ticket share, an assumption.
