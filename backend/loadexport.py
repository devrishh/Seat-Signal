"""PS 5 load estimates as plain rows: one row per route or line direction, half hour and stretch.

Used by /api/load.csv and by pipeline/export_load.py. The functions that know the model (load_map, level, full) are handed in, so this
module has no import of backend.app.
"""
from __future__ import annotations

import csv
import io
from typing import Callable, Iterable, Iterator

COLUMNS = ["mode", "route_or_line", "direction", "day_type", "half_hour_start", "seq", "from_stop", "to_stop", "load", "load_unit",
           "crowd_index", "level", "buses", "est_riders_half_hour", "est_per_bus", "pct_capacity", "level_cap", "pct_capacity_kind"]
NOTE = ("Seat Signal PS5 load estimates. Bus load is e-ticket riders (a sample); est_riders_half_hour, est_per_bus, pct_capacity (bus) and level_cap are estimates"
        " that assume e-tickets are a fixed share of riders and a bus holds 70 (docs/methods.md). Metro load is people per train.")
BUS_UNIT = "e-ticket riders in the half hour (sample)"
METRO_UNIT = "people per train"
MIN_TRAINS = 2          # fewer trains than this in a half hour (the first-train half hour) makes people-per-train meaningless


def _blank(x):
    return "" if x is None else x


def _at(t: int) -> str:
    return f"{t // 60:02d}:{t % 60:02d}"


def rows(mode: str, rid: str | None, day: str, *, load: Callable, level: Callable, full: Callable, lines: Iterable = ()) -> Iterator[list]:
    """mode "bus": one route (rid). mode "metro": rid names one line, or lines = [(line key, number of directions), ...] gives all.
    load(**kw) is /api/load; level(index) the planner's word; full(line key) a train's full capacity."""
    if mode == "bus":
        j = load(mode="bus", id=rid, day=day)
        stops = j["stops"]
        way = f"{stops[0]} to {stops[-1]}"
        for n, t in enumerate(j["times"]):
            for k in range(len(stops) - 1):
                ld, idx = j["load"][n][k], j["index"][n][k]
                yield ["bus", j["id"], way, day, _at(t), k + 1, stops[k], stops[k + 1], ld, BUS_UNIT, idx, level(idx),
                       _blank(j["buses"][n]), round(ld / j["share"], 1) if j["share"] else "", _blank(j["per_bus"][n][k]), _blank(j["pct_capacity"][n][k]),
                       _blank(j["level_cap"][n][k]), "estimate"]
        return
    for key, ndirs in lines:
        for d in range(ndirs):
            j = load(mode="metro", id=key, dir=d, day=day)
            stops, cap = j["stops"], full(key)
            way = f"towards {j['directions'][d]}"
            for n, t in enumerate(j["times"]):
                for k in range(len(stops) - 1):
                    idx, pt = j["index"][n][k], j["load"][n][k]
                    yield ["metro", key, way, day, _at(t), k + 1, stops[k], stops[k + 1], _blank(pt), METRO_UNIT, _blank(idx),
                           level(idx) if idx is not None else "", "", "", "", round(pt / cap * 100) if pt is not None and cap else "", "", "of a full train"]


def csv_lines(it: Iterable[list]) -> Iterator[str]:
    """The header, then each row as one line of CSV (QUOTE_MINIMAL, so commas, quotes and Hindi names are safe). The header is the first
    line so pandas and spreadsheets read the file; NOTE says what the columns mean and is written beside the bulk files."""
    buf = io.StringIO()
    w = csv.writer(buf, lineterminator="\n")
    w.writerow(COLUMNS)
    yield buf.getvalue()
    for r in it:
        buf.seek(0); buf.truncate()
        w.writerow(r)
        yield buf.getvalue()


def to_csv(it: Iterable[list]) -> str:
    return "".join(csv_lines(it))


def top(mode: str, day: str, n: int, *, load: Callable, level: Callable, full: Callable, rids: Iterable = (), lines: Iterable = ()) -> list:
    """The busiest stretch and half hour of each bus route or metro line direction, busiest first: bus by the crowd index (e-ticket load),
    metro by % of a full train. At most n entries."""
    out = []

    def best(j, pct_of, unit, who, way, d=None, extra=None):
        pick = None
        for t, tm in enumerate(j["times"]):
            for k in range(len(j["stops"]) - 1):
                idx = j["index"][t][k]
                if idx is None:
                    continue
                if mode == "metro" and (j["trains"][t][k] or 0) < MIN_TRAINS:
                    continue
                pct = pct_of(t, k)
                key = (idx, j["load"][t][k]) if mode == "bus" else (pct if pct is not None else -1, idx)
                if pick is None or key > pick[0]:
                    pick = (key, t, k, tm, idx, pct)
        if pick:
            _, t, k, tm, idx, pct = pick
            out.append(dict(mode=mode, route_or_line=who, direction=way, from_stop=j["stops"][k], to_stop=j["stops"][k + 1], half_hour_start=_at(tm),
                            load=j["load"][t][k], load_unit=unit, crowd_index=idx, level=level(idx), pct_capacity=pct, **({} if d is None else dict(dir=d)), **(extra(t, k) if extra else {}), **(dict(trains=j["trains"][t][k]) if mode == "metro" else {})))

    if mode == "bus":
        for rid in rids:
            j = load(mode="bus", id=rid, day=day)
            best(j, lambda t, k: j["pct_capacity"][t][k], BUS_UNIT, j["id"], f"{j['stops'][0]} to {j['stops'][-1]}", None,
                 lambda t, k: dict(number=j["route"]["number"], level_cap=j["level_cap"][t][k]))
    else:
        for key, ndirs in lines:
            cap = full(key)
            for d in range(ndirs):
                j = load(mode="metro", id=key, dir=d, day=day)
                best(j, lambda t, k: round(j["load"][t][k] / cap * 100) if j["load"][t][k] is not None and cap else None, METRO_UNIT, key, f"towards {j['directions'][d]}", d)
    # bus: by the crowd index (load), because % of a bus divides by the buses and is dominated by thin samples (the index is capped at 100, so ties go to the larger load); metro: by % of a full train
    out.sort(key=(lambda e: (e["crowd_index"], e["load"])) if mode == "bus" else (lambda e: (e["pct_capacity"] if e["pct_capacity"] is not None else -1, e["crowd_index"])), reverse=True)
    return out[:n]
