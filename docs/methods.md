# Seat Signal: how boardings and alightings become on-vehicle load (Problem 5)

Seat Signal estimates how full Delhi's buses and metro trains are on every stretch between two stops,
for every half hour of a weekday, Saturday and Sunday or holiday. You can query the estimates at `/api/load`,
and you can see them on the app's **Crowding map** page (`#/load`): a route or line coloured stretch by
stretch, with a time-of-day slider. The same model drives the journey planner (Problem 2) and the
feeder bus plan (Problem 4). Wider checks are in `docs/validation.md`.

## 1. Data sources

| | Bus | Metro |
|---|---|---|
| Boardings and alightings | ONDC bus e-tickets, October 2026: 2,559,899 tickets, each with route, boarding stop, alighting stop, time and passenger count | DMRC hourly entries and exits at every station, Sep 2024 – Feb 2025 (51.9 crore entries) |
| Where riders go | On the ticket itself | DMRC station-to-station trips, April 2023, fitted to each hour's gate counts |
| Stop order and positions | Delhi bus GTFS 2022–23 (1,125 of 1,792 route directions, 84.7% of tickets); the rest are ordered from ticket pairs | DMRC public GTFS timetable |
| Vehicles | Not used for load (see section 5) | Trains per hour from the timetable; 8, 6, 4 or 3 coaches by line |

## 2. Bus: from tickets to load on each stretch

1. **Clean and place.** Stop names are cleaned. A ticket is dropped if its boarding and alighting stops are the same (107 tickets), if it runs against the
   route's stop order (8,243), or if it uses a stop that fewer than 5 tickets use on that route. 2,523,265 of 2,559,899 tickets
   (98.6%) are kept. Every e-ticket names both stops, so no ticket lacks a getting-off stop.
2. **Spread each ticket over the stretches it rides.** A ticket from stop position `a` to `b` adds its
   passenger count to each stretch `a→a+1, …, b−1→b`. Summed over all tickets, this is exactly
   *load on stretch k = Σ boardings at stops ≤ k − Σ alightings at stops ≤ k*, accumulated along the GTFS stop
   order. Because every e-ticket has both ends, there is no need to guess where people get off.
3. **Put it in time.** Each stretch is counted in the half hour the rider is on it: ticket time + 2.5 min for each
   stop already passed (`RIDE_MIN_PER_STOP` in `pipeline/build_model.py`).
4. **Average by day type.** Totals are divided by the number of days of each type in October: 20 weekdays,
   5 Saturdays and 6 Sundays or holidays. Holidays (2 and 20 October) were found from the data itself.
   Result: `load[day type, half hour, stretch]`, which is e-ticket riders on that stretch in that half hour on an average day.
5. **Crowd Index (0–100).** E-tickets are a sample of riders, so load is turned into a relative index calibrated on
   the whole network: `index = 100 · log(1 + load) / log(1 + cap)`, where cap = 1.3 × the 99.9th percentile of
   daytime weekday stretch loads (cap = 23.5 e-ticket riders in a half hour). Bands: Comfortable < 35, Moderate < 60,
   Busy < 80, Packed ≥ 80.

Code: `pipeline/build_model.py` (lines 213–245), output `data/model.pkl.gz`.

## 3. Metro: from gate counts to people per train

1. **Who goes where, each hour.** The April 2023 station-to-station pattern is fitted to each hour's entries and
   to exits half an hour later (iterative proportional fitting). Its trips from each station correlate 0.986 with
   2024–25 entries.
2. **Assign to paths.** Each trip takes the quickest path (timetable running time + 5 min per change of line)
   and is counted on each stretch in the hour it passes. This adds back people changing lines inside stations, who never cross a gate.
3. **Per train.** Riders per hour on a stretch ÷ trains per hour = people per train. This is compared with about 50
   seats and 300 places per coach. Values are hourly, interpolated linearly to the half hour.
4. **Index** uses the same bands as the bus: Comfortable while most riders can sit, then a quarter, 60% and all of the standing room.

Code: `pipeline/build_metro.py`, `backend/metro.py` (`Metro.crowd`), output `data/metro.json`.

## 3a. Bus occupancy: an estimate in people per bus

The brief asks for a crowding level "using the capacity of the train or bus". For metro, people per train (a model output: hourly gate counts spread over the hour's trains) is compared with the train's seats and an assumed full load. For buses we only see a sample of riders, so we give an **estimate**, always called one:

```
share      = mean weekday e-tickets a day / public daily riders          about 102,000 / 2,560,000 = 4.0%
buses      = buses on the route in that half hour                        GPS trips (31 days of October), else the GTFS timetable, else no estimate
per_bus    = load / share / buses
pct_cap    = per_bus / 70                                                 70 = 35 seats + 35 standing, a standard 12 m bus
level      = Comfortable < 50%, Moderate < 85%, Busy < 110%, Packed beyond
range      = per_bus / 2 to per_bus x 2                                   if the true share were double or half
```

- **Public daily riders** is 25.6 lakh (FY2024-25, Economic Survey of Delhi 2025-26, as reported in the press). Another source gives 14.5 lakh. With that figure the share would be 7% and every estimate about 40% lower. This is why the API returns the range, and why the app says "an estimate".
- **Buses** are counted from the October GPS (`pipeline/build_frequency.py`): a trip is one vehicle and trip id, counted in the half hour of its middle ping. Under one bus a half hour on average is treated as no service. A route with no GPS trips falls back to its GTFS departures.
- **Where it does not work:** a stretch with a handful of e-tickets, or a route the GPS sees only once an hour, can give 500% or more, which no bus can carry. The app says "over 200%" instead of a number, and the most-crowded list ranks buses by the crowd index (load), not by this percentage. 1,053 of 1,792 routes have an estimate at 9 am on a weekday. Taking each route's median stretch, the median route is at 16% of capacity (10th to 90th percentile of routes: 1% to 60%); taking each route's busiest stretch, 49% (6% to 161%). So on most routes buses are not full at 9 am and on the busiest corridors they are.
- **What the 0.5x to 2x range covers, and what it does not.** It varies only the share. Not covered: (1) the GPS logged about 35% more trips a day from 22 October, so the 31-day mean undercounts buses on the later days and biases people per bus high; (2) Saturday and Sunday use 5 and 6 GPS days, so their bus counts are noisier, and where the GPS has under one bus a half hour the count falls back to the weekday timetable, which overstates weekend buses; (3) the weekday share is applied to weekend loads; (4) the 25.6 lakh figure is for DTC, and we have not checked whether the e-ticket routes include cluster buses, whose riders would sit outside that figure (which would make the share larger and people per bus smaller).
- Capacity is one constant (`CAPACITY` in `backend/occupancy.py`), as are the share's inputs. They are assumptions, not measurements, and nothing in the planner depends on them.

## 4. Querying it

`GET /api/load?mode=bus|metro&id=<route id or line key>&day=weekday|saturday|sunday&dir=<0|1, metro>`

Returns `stops`, `shape` (one polyline per stretch), `times` (minutes, 5:00 am to 10:30 pm in half hours), and for
each time and each stretch, `index` (0–100) and `load`. For bus, `load` is e-ticket riders on that stretch in that half hour. For metro, it is people per train.
Example: `/api/load?id=717AUP&day=weekday`, `/api/load?mode=metro&id=YELLOW&dir=1`.
For bus, `/api/load` also returns the estimate: `buses` (per half hour), `per_bus`, `pct_capacity`, `level_cap`, `per_bus_low`, `per_bus_high`, `share`, `capacity` and `estimate: true`; a cell is `null` where there is no estimate. For metro it returns `capacity` (a full train) and `trains` (trains in the half hour). Bad input is refused: `day` other than weekday, saturday, sunday or holiday (a Sunday), or a `mode` other than bus or metro, is a 400.

- `GET /api/load.csv?mode=bus&id=<route id>&day=` and `GET /api/load.csv?mode=metro[&id=<line>]&day=` stream one row per route or line direction, half hour and stretch. Every bus route at once is `pipeline/export_load.py` (a serverless request is too short).
- `GET /api/top?mode=bus|metro&day=&n=20` returns the busiest stretch and time of each route or line, busiest first (at most 100).

CSV columns: `mode, route_or_line, direction, day_type, half_hour_start, seq, from_stop, to_stop, load, load_unit, crowd_index, level, buses, est_riders_half_hour, est_per_bus, pct_capacity, level_cap, pct_capacity_kind`. Bus `load` is e-ticket riders in the half hour (a sample); `est_riders_half_hour` is that divided by the share (riders crossing the stretch in the half hour, not people on board), and `est_per_bus`, `pct_capacity`, `level_cap` are the estimate, marked `estimate` in `pct_capacity_kind`. `level` is the relative crowd index. Metro `load` is people per train, `pct_capacity` is against a full train (`pct_capacity_kind` is `of a full train`). Bulk files carry a `README.txt` with the same note. Open the file in a spreadsheet; names with commas are quoted.

`/api/route/{id}` and `/api/metro/line/{key}` return the same index, and `/api/pulse` and `/api/metro/pulse` return network curves.

## 5. Assumptions

- E-ticket riders travel like other riders on the same route at the same time (the sample is taken to be
  representative in where and when people ride, not in how many).
- A bus covers a stop every 2.5 minutes, used only to place riders in the right half hour.
- October 2026 is a typical month. Saturday and Sunday are their own day types, not scaled weekdays.
- The April 2023 metro trip pattern still holds in shape. Riders take the quickest path. The weekday timetable's
  trains run every day, and each stretch uses the fuller direction's trains per hour.
- The relative **Crowd Index** is not divided by buses: it ranks stretches and times. The separate **capacity estimate** in section 3a divides by buses, and
  rests on two assumptions that are written down there (what share of riders pay by e-ticket, and what a bus holds).

## 6. Does it match known peak and off-peak patterns?

| Check (weekday unless stated) | Bus | Metro |
|---|---:|---:|
| Busiest half hour, network | **9:00–9:30 am** (riders on board) | **9:00–9:30 am** (typical rider's train) |
| Morning peak (8–11 am) vs midday (12–4 pm) | **4.7×** riders on board | index 57 at 9 am vs 38 at 1 pm |
| Evening peak (5–9 pm) vs midday | **2.9×** | index 53 at 6 pm |
| Saturday / Sunday riders on board vs weekday | 0.80 / 0.50 | — |
| Sunday morning peak vs midday | 2.0× (a much flatter day) | — |
| **Tidal flow:** the heavier direction in the morning (8–10 am) is the lighter one in the evening (6–8 pm) | **79%** of 309 busy route pairs (81% of riders) | **96%** of 242 stretches (9 am vs 6:30 pm) |
| Gate check without the answer: hourly exits predicted from paths | — | r = 0.83, typical error 28% |
| Stop order check: tickets between GTFS-placed stops that ride forwards | 99.4% of 1.89 M | — |
| Sanity check on the stored arrays: riders on board summed over every route equal the network total the model stores (this holds by construction; it catches a corrupted file, not a modelling error) | largest gap 5e-08 (relative); all 1,792 routes finite and never negative | — |
| The brief's Blue Line example, weekday | — | 9:00: heavier towards Noida Electronic City (busiest Mayur Vihar Ext to New Ashok Nagar, 1,436 people a train, index 76); 6:30 pm: heavier towards Dwarka Sector 21 (busiest Noida Sector 15 to New Ashok Nagar, 1,695, index 83): the direction flips |
| Gate check with the exit counts in the fit | — | r = 0.989, typical error 11% (not independent: the exits are used) |

The tidal-flow check is the strongest one. Nothing in the method knows which way is "into town", yet commuters show
up going one way in the morning and the other way in the evening, on both modes. Figures come from
`pipeline/check_load.py`. Section 4 of `docs/validation.md` has the boarding-based version (4.2× / 2.9×).

## 7. Where uncertainty is highest

1. **Absolute bus numbers.** E-tickets are an unknown, probably uneven share of riders (more on routes and at
   times where digital payment is common). The index ranks stretches and times well, but its 100 is "as full as
   the busiest stretches in the network", not a passenger count. This is the largest uncertainty.
2. **Time placement on long bus routes.** The model assumes 2.5 min per stop, so stop 40 is reached 100 min after
   the first stop. GPS ride times on the 62 busiest routes with 40+ stops give a median of 80 min at 9 am (10–90%:
   67–95) and 101 min at 6 pm (84–120). Far along long routes, morning riders can be placed up to one half hour too
   late, and the evening is about right. GPS ride times already exist in the app (`backend/travel.py`) and could
   replace the constant.
3. **Routes outside the GTFS** (about 15% of tickets, e.g. D-series, ML, 801). Their stop order comes from ticket pairs,
   which was 95.4% forwards before the GTFS was added, against 99.4% with it.
4. **Metro trip pattern and trains.** The trip pattern is from 2023 and is fitted hour by hour. Trains per hour come from a public
   timetable that is uneven between directions. Coach counts per line are assumed. Without the hourly exits in the fit,
   predicted exits are off by a typical 28%.
5. **Station positions and interchanges.** DMRC's timetable places Mundka Industrial Area, Adarsh Nagar and
   Rajendra Place beyond a neighbour along their own line. The app puts them back between their neighbours by
   running time, and adds the Punjabi Bagh – Punjabi Bagh West and Dhaula Kuan – Durgabai Deshmukh South Campus
   walkways (`backend/metro.py`, also used by `pipeline/build_metro.py`). With the walkways, about 11% of riders on
   the Green Line's Kirti Nagar branch now change to the Pink Line at Punjabi Bagh, and Airport Express stretches
   carry about 12% more; gate checks are unchanged (r = 0.83 / 0.989). Other walking changes between nearby but
   separate stations are deliberately not modelled.
6. **No crowding data** for the Airport Express and Aqua lines (not in the gate data), or for bus routes with
   fewer than 600 tickets (labelled "limited data").
7. **Hourly metro data.** Half-hour values in between are interpolated, so short spikes such as shift changes are smoothed.

## 8. Reproducing

`docs/rebuild.md` lists every raw input, where to get it, and the commands in order. `python pipeline/preflight.py` checks the inputs are in place; `python pipeline/check_load.py` prints the figures in section 6; `python -m pytest tests -q` asserts them.

```
python -m uvicorn backend.app:app --port 8000           # then /api/load, /api/load.csv, /api/top
```

## 9. The brief's "things to think about"

**Metro passengers who change lines.** A trip follows its quickest path: running time from the DMRC timetable plus 5 minutes per change of line, plus the walkways between nearby stations. We tried sharing each trip between every way of arriving within 5 minutes of the quickest (weights falling by half every 1.4 minutes of extra time). The gate check did not move (r 0.831 in both) and the busiest stretches stayed the same ten, so we keep the single path. The run and its figures are in `docs/path_split_result.md`.

**Bus tap-outs that are missing.** Every e-ticket in the October file names both stops, so none lacks a getting-off stop. We drop 107 tickets that start and end at the same stop and 8,243 that run against the route's stop order. About half the tickets have no vehicle number, so load is per route and half hour, not per bus trip.

**A tap tells you someone entered, not which train or bus they took.** For metro the hourly entries are spread over the hour's trains evenly (people per train = riders per hour / trains per hour). For bus the riders of a route in a half hour are shared by the buses of that route in that half hour. The planner's crowd for one trip is therefore the usual crowd for that route and time, not that vehicle's.

**Frequency.** Metro: trains per hour on each stretch from the DMRC timetable. Bus: buses per half hour from the October GPS (31 days, 1,652 routes), else the GTFS timetable. On weekdays the GPS counts about 83,000 trips a day and the 2022-23 GTFS lists about 65,000.

**Payments we do not see.** The file has only ONDC e-tickets: no conductor tickets, passes or free rides. The estimate scales by a share of 4.0% (section 3a). With 14.5 lakh public riders instead of 25.6 lakh it would be 7%. We return a range of half to double.

**Weekdays, weekends, holidays and events.** Three day types, with the holidays found from the data (2 and 20 October: 45,705 and 56,101 e-tickets, against about 102,000 on a normal weekday). Buses kept running on those days: the GPS counts 72,247 and 76,350 trips. We flag days whose GPS trips are more than 15% off their day type's median (`data/event_days.json`): 10, 11 and 12 October (-16% to -17%) and seven days from 22 to 30 October (22, 23, 24, 26, 27, 28 and 30: +21% to +39%). From 22 October e-tickets stay near 100,000 a day while GPS trips rise by about a third, so it looks like more buses reporting to the GPS, not events. We cannot tie any of these days to a named event, and the frequencies use the 31-day mean, which blends the two periods.

**Early morning metro.** In the first half hour of service (5:00 to 5:30) the timetable has under one train, so the same riders divided by half a train give 759 people a train on the Yellow Line. That is an artefact of the hourly data, not a crowd. The most-crowded list ignores stretches with fewer than 2 trains in the half hour; the map and CSV still show the value.

## 10. Most crowded stretches (weekday, from `/api/top`; the first rows of `data/top.json`)

Metro, by people per train against an assumed full train (the line's coaches, 3 to 8, times 300 a coach):

| Line and direction | Stretch | Time | People per train | % of full train |
|---|---|---|---:|---:|
| Red towards Rithala | Shastri Park to Kashmere Gate | 9:30 am | 2,747 | 114% |
| Red towards Shaheed Sthal | Seelam Pur to Welcome | 7:30 pm | 2,208 | 92% |
| Yellow towards Huda City Centre | Sultanpur to Ghitorni | 9:30 am | 1,971 | 82% |
| Yellow towards Samaypur Badli | Gurudronacharya to Arjan Garh | 6:30 pm | 1,909 | 80% |
| Green towards Kirti Nagar | Ashok Park Main to Satguru Ram Singh Marg | 9:30 am | 1,367 | 76% |
| Blue towards Dwarka Sector 21 | Noida Sector 15 to New Ashok Nagar | 6:30 pm | 1,695 | 71% |
| Blue towards Noida Electronic City | Mayur Vihar-I to Mayur Vihar Ext | 9:30 am | 1,679 | 70% |

Bus, by the crowd index (e-ticket load; ties go to the larger load). The last column is the capacity estimate for context: "over 200%" means more than twice a 70-person bus, which a thin sample or a short bus count can produce, so read it as "very busy" and not as a headcount. 43 of the top 100 are over 200%.

| Route | Stretch | Time | E-ticket riders in the half hour | Estimate |
|---|---|---|---:|---|
| 85 | Delhi Sect. to Ito-Agcr | 9:00 am | 51.5 | over 200% |
| 717A | Asian Market to Saket Crossing | 8:30 am | 44.5 | over 200% |
| 433 | Prem Nagar (Tuglqabad Road) to Tehkhand Depot Dtc | 9:00 am | 44.2 | over 200% |
| 544 | Sheikh Sarai Phase Ii / Shaheed Bhagat Singh College to Chirag Delhi | 8:30 am | 44.2 | over 200% |
| D-1103 | Cargo Terminal Gate No.6 to Cargo Terminal Gate No.3 | 9:00 am | 43.0 | over 200% |
| 525STL | Dipsar ( Institute Of Pharmacy) to Asian Market | 9:30 am | 41.7 | 175% |
