"""Train departures from DMRC's public timetable (GTFS), for the station pages: data/metro_times.json.

For every stretch (line, from station, next station): the minute of the day each weekday train leaves the
first of the two. The timetable has weekday trips only in full (59 Saturday trips, no Sunday), so the app uses
these on weekdays and says "about every N minutes" on other days.

Run from the project root:  python pipeline/build_metro_times.py
Reads work/metro/dmrc_gtfs (not committed); writes data/metro_times.json (built, fine to commit).
"""
from __future__ import annotations

import json
from collections import defaultdict
from pathlib import Path

import pandas as pd

ROOT = Path(__file__).resolve().parents[1]
G = ROOT / "work" / "metro" / "dmrc_gtfs"
LINE_KEY = {"ORANGE/AIRPORT": "AIRPORT"}          # as in build_metro.py


def tmin(t: str) -> float:
    h, m, s = (int(v) for v in t.split(":"))
    return h * 60 + m + s / 60


def main() -> None:
    routes = pd.read_csv(G / "routes.txt")
    routes["line"] = routes.route_long_name.str.split("_").str[0].map(lambda c: LINE_KEY.get(c, c))
    trips = pd.read_csv(G / "trips.txt").merge(routes[["route_id", "line"]], on="route_id")
    trips = trips[trips.service_id == "weekday"].set_index("trip_id")
    stt = pd.read_csv(G / "stop_times.txt", dtype={"departure_time": str})
    stt = stt[stt.trip_id.isin(trips.index)].sort_values(["trip_id", "stop_sequence"])
    dep = defaultdict(list)
    for tid, g in stt.groupby("trip_id", sort=False):
        line = trips.at[tid, "line"]
        ids, ts = g.stop_id.to_numpy(), [tmin(t) for t in g.departure_time]
        for k in range(len(ids) - 1):
            dep[f"{line}|{int(ids[k])}|{int(ids[k + 1])}"].append(round(ts[k], 1))
    out = {k: sorted(v) for k, v in dep.items()}
    path = ROOT / "data" / "metro_times.json"
    path.write_text(json.dumps(out, separators=(",", ":")))
    print(f"{len(out)} directed stretches, {sum(len(v) for v in out.values())} departures -> {path} ({path.stat().st_size // 1024} KB)")


if __name__ == "__main__":
    main()
