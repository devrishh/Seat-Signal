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
   route's stop order (28,518, 1.1%), or if it uses a stop that fewer than 5 tickets use on that route. 2,502,990 tickets
   (97.8%) are kept.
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

## 4. Querying it

`GET /api/load?mode=bus|metro&id=<route id or line key>&day=weekday|saturday|sunday&dir=<0|1, metro>`

Returns `stops`, `shape` (one polyline per stretch), `times` (minutes, 5:00 am to 10:30 pm in half hours), and for
each time and each stretch, `index` (0–100) and `load`. For bus, `load` is e-ticket riders on that stretch in that half hour. For metro, it is people per train.
Example: `/api/load?id=717AUP&day=weekday`, `/api/load?mode=metro&id=YELLOW&dir=1`.
`/api/route/{id}` and `/api/metro/line/{key}` return the same index, and `/api/pulse` and `/api/metro/pulse` return network curves.

## 5. Assumptions

- E-ticket riders travel like other riders on the same route at the same time (the sample is taken to be
  representative in where and when people ride, not in how many).
- A bus covers a stop every 2.5 minutes, used only to place riders in the right half hour.
- October 2026 is a typical month. Saturday and Sunday are their own day types, not scaled weekdays.
- The April 2023 metro trip pattern still holds in shape. Riders take the quickest path. The weekday timetable's
  trains run every day, and each stretch uses the fuller direction's trains per hour.
- Bus load is **not** divided by buses per half hour. The GTFS timetable is from 2022–23 and covers about 85% of tickets.
  Dividing by it would make a sample look like real occupancy.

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

```
python pipeline/build_model.py "October-Delhi.csv"      # bus load and index
python pipeline/build_metro.py                          # metro (needs DMRC files in work/metro/, not in the repo)
python pipeline/check_load.py                           # the figures in section 6
python -m uvicorn backend.app:app --port 8000           # then /api/load
```
