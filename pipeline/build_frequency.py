"""Seat Signal: how many buses run, by route, day type and half hour, from the real bus GPS (October 2026).

A trip is one vehicle_id|trip_id in the GPS log. It is counted in the half hour of its middle ping, which is close to when it is
half way along its route; that is the number of buses passing the middle of the route in that half hour, and the bus occupancy
estimate (backend/occupancy.py) divides riders by it.

Output:
  data/frequency.npz     ids (our route ids), buses float32 (routes, 3, 48): mean trips per half hour for weekday, saturday, sunday
                         (the holidays the ticket model found count as Sunday)
  data/event_days.json   days whose total trips are more than 15% off their day type's median

Usage: python pipeline/build_frequency.py <dir with bus_movements_2026_10_DD.db> <out.npz> <out event_days.json>
"""
import json
import pickle
import gzip
import re
import sqlite3
import sys
from datetime import date, datetime, timedelta, timezone
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parents[1]
IST = timezone(timedelta(hours=5, minutes=30))
EVENT_PCT = 15


def trips_per_half_hour(con: sqlite3.Connection, route_map: dict, day0: int) -> dict:
    """{our route id: int array of 48}: trips whose middle ping falls in each IST half hour of the day that starts at day0 (unix seconds).
    route_map: feed route_id as text of an integer ("1") -> our route id."""
    out: dict = {}
    cur = con.execute(
        "select cast(route_id as integer), min(cast(timestamp as integer)), max(cast(timestamp as integer)) from vehicle_feed"
        " where route_id is not null and trip_id != '' group by route_id, vehicle_id, trip_id")
    for rid, t0, t1 in cur:
        mine = route_map.get(str(rid))
        if mine is None:
            continue
        slot = int(((t0 + t1) / 2 - day0) // 1800)
        if 0 <= slot < 48:
            out.setdefault(mine, np.zeros(48, np.int32))[slot] += 1
    return out


def day_type(d: date, holidays: set) -> int:
    return 2 if d.isoformat() in holidays or d.weekday() == 6 else 1 if d.weekday() == 5 else 0


def main(src: str, out_npz: str, out_events: str):
    meta = pickle.load(gzip.open(ROOT / "data" / "model.pkl.gz", "rb"))["meta"]
    holidays = set(meta["holidays"])
    route_map = {k: v for k, v in json.loads((ROOT / "data" / "live_routes.json").read_text(encoding="utf-8")).items()}
    ids = sorted(set(route_map.values()))
    index = {r: i for i, r in enumerate(ids)}
    sums = np.zeros((len(ids), 3, 48))
    days = [0, 0, 0]
    totals: dict = {}
    for db in sorted(Path(src).glob("bus_movements_*.db")):
        m = re.search(r"(\d{4})_(\d{2})_(\d{2})", db.name)
        d = date(int(m[1]), int(m[2]), int(m[3]))
        day0 = int(datetime(d.year, d.month, d.day, tzinfo=IST).timestamp())
        t = day_type(d, holidays)
        con = sqlite3.connect(f"file:{db.as_posix()}?mode=ro", uri=True)
        got = trips_per_half_hour(con, route_map, day0)
        con.close()
        for rid, arr in got.items():
            sums[index[rid], t] += arr
        totals[d.isoformat()] = (t, int(sum(a.sum() for a in got.values())))
        days[t] += 1
        print(d.isoformat(), "type", t, "trips", totals[d.isoformat()][1], flush=True)
    buses = (sums / np.maximum(days, 1)[None, :, None]).astype(np.float32)
    np.savez_compressed(out_npz, ids=np.array(ids), buses=buses, days=np.array(days))
    events = []
    for t in range(3):
        vals = sorted(v for tt, v in totals.values() if tt == t)
        if not vals:
            continue
        med = vals[len(vals) // 2]
        for dt, (tt, v) in totals.items():
            if tt == t and med and abs(v - med) * 100 > EVENT_PCT * med:
                events.append(dict(date=dt, type=["weekday", "saturday", "sunday"][t], trips=v, vs_median_pct=round(100 * (v - med) / med)))
    Path(out_events).write_text(json.dumps(dict(days=sorted(events, key=lambda e: e["date"]), day_counts=days)), encoding="utf-8")
    print("routes", len(ids), "days by type", days, "event days", len(events))


if __name__ == "__main__":
    main(sys.argv[1], sys.argv[2], sys.argv[3])
