"""
Seat Signal API: crowding-aware bus journey planner for Delhi.

Run from the project root:
    python -m uvicorn backend.app:app --port 8000
Then open http://localhost:8000
"""
from __future__ import annotations

import gzip
import json
import os
import pickle
import re
from concurrent.futures import ThreadPoolExecutor, wait as _wait
from datetime import datetime, timedelta, timezone
from functools import lru_cache
from pathlib import Path

import numpy as np
from fastapi import FastAPI, HTTPException, Query
from fastapi.middleware.cors import CORSMiddleware
from fastapi.middleware.gzip import GZipMiddleware
from fastapi.responses import FileResponse, Response
from fastapi.staticfiles import StaticFiles

from .eta import EtaCalc
from .live import Live
from .travel import Travel

ROOT = Path(__file__).resolve().parents[1]
MODEL_PATH = ROOT / "data" / "model.pkl.gz"
FRONTEND = ROOT / "frontend"
IST = timezone(timedelta(hours=5, minutes=30))

with gzip.open(MODEL_PATH, "rb") as f:
    M = pickle.load(f)
ROUTES, STOPS, STOP_ROUTES, META = M["routes"], M["stops"], M["stop_routes"], M["meta"]
TRAVEL = Travel(ROUTES, ROOT / "data")
# Stops the timetable lists in the wrong place along a route: bus GPS shows the buses reach them
# much later in the trip (pipeline/find_misplaced.py). Not offered for boarding or getting off on
# that route, and marked in its stop list, until the timetable is corrected.
_mp = ROOT / "data" / "misplaced.json"
MISPLACED = {rid: set(ks) for rid, ks in (json.loads(_mp.read_text())["stops"] if _mp.exists() else {}).items()}
for _k in STOP_ROUTES:
    STOP_ROUTES[_k] = [(rid, i) for rid, i in STOP_ROUTES[_k] if i not in MISPLACED.get(rid, ())]
# e-ticket fare by route and number of stops ridden (pipeline/build_fares.py); optional
_fp = ROOT / "data" / "fares.json"
FARES = json.loads(_fp.read_text()) if _fp.exists() else {}
# timetable departures per route and minutes from the first stop to each stop (pipeline/build_schedule.py)
_sp = ROOT / "data" / "schedule.json"
SCHED = {k: (np.array(v["dep"], float), np.array(v["off"], float))
         for k, v in (json.loads(_sp.read_text()) if _sp.exists() else {}).items()}
_lp = ROOT / "data" / "live_routes.json"
LIVE = Live(ROOT, json.loads(_lp.read_text()) if _lp.exists() else {})
ETA = EtaCalc(ROOT)         # Transport Stack ETA Calculator: a second opinion on ride times
WALK_MIN = 3              # walking between buses at a change
DEFAULT_WAIT = 8          # routes with no timetable: a typical wait


def wait_at(rid: str, i: int, minute: float):
    """Average wait for a rider who reaches stop i of route rid around `minute` (any time in the
    surrounding half hour, since buses rarely keep to the minute), and the usual gap between buses.
    Returns (wait minutes, every N minutes or None, source)."""
    sc = SCHED.get(rid)
    if sc is None:
        return DEFAULT_WAIT, None, "estimate"
    dep, off = sc
    at = np.sort((dep + off[min(i, len(off) - 1)]) % 1440)
    at = np.r_[at, at + 1440]                        # tomorrow's first buses after midnight
    arrive = (minute + np.arange(-15, 15)) % 1440
    nxt = at[np.searchsorted(at, arrive)]
    wait = float(np.minimum(nxt - arrive, 90).mean())
    near = at[(at >= (minute - 45) % 1440) & (at <= (minute - 45) % 1440 + 90)]
    every = int(round(float(np.median(np.diff(near))))) if len(near) >= 3 else None
    return wait, every, "timetable"
DAY = {"weekday": 0, "saturday": 1, "sunday": 2}
TRANSFER_MIN = 7          # walking + waiting at an interchange
MAX_TRANSFER_SCAN = 45    # stops scanned along each leg when looking for interchanges
BIG_ROUTE = 2000          # tickets/month for a route to appear on the dashboard
MIN_ORDER_AGREE = 0.85    # below this share of tickets agreeing with the inferred stop order
                          # (rings such as the Mudrikas), stop counts are not trusted for trips

app = FastAPI(title="Seat Signal API", version="1.0",
              description="Crowding-aware journey planning for Delhi buses, "
                          "built on October 2026 ONDC e-ticketing data.")
app.add_middleware(CORSMiddleware, allow_origins=["*"], allow_methods=["GET"], allow_headers=["*"])
app.add_middleware(GZipMiddleware, minimum_size=2000)


# ---------------------------------------------------------------- helpers
def level(ci: float) -> str:
    if ci < 35:
        return "Comfortable"
    if ci < 60:
        return "Moderate"
    if ci < 80:
        return "Busy"
    return "Packed"


def seat_chance(ci: float) -> int:
    return int(np.clip(round(100 - ci * 1.05), 3, 96))


def parse_time(t: str | None) -> int:
    if not t:
        now = datetime.now(IST)
        return now.hour * 60 + now.minute
    m = re.match(r"^(\d{1,2}):(\d{2})$", t)
    if not m:
        raise HTTPException(400, "time must be HH:MM")
    return (int(m.group(1)) % 24) * 60 + int(m.group(2))


def default_day() -> str:
    d = datetime.now(IST).weekday()
    return "sunday" if d == 6 else "saturday" if d == 5 else "weekday"


def is_now(minute: int, d: int) -> bool:
    """True when the asked-for time is the present, so live buses apply."""
    now = datetime.now(IST)
    today = 2 if now.weekday() == 6 else 1 if now.weekday() == 5 else 0
    m = now.hour * 60 + now.minute
    delta = abs(((minute - m) + 720) % 1440 - 720)
    # The app's clock steps on the half hour, so the current half hour counts as now too.
    return d == today and (delta <= 10 or minute % 1440 == (m // 30) * 30)


def _stops_near_bus(rid: str, lat: float, lon: float, km: float = 0.6) -> list[tuple[int, float]]:
    """(stop index, km) for the route's stops within `km` of a bus, nearest first. A route can pass
    the same spot twice (out and back on one road, rings), so more than one index can fit."""
    out = []
    for k in range(len(ROUTES[rid]["stops"])):
        p = TRAVEL.point(rid, k)
        if p is not None:
            dkm = (((p[0] - lat) * 111.0) ** 2 + ((p[1] - lon) * 97.6) ** 2) ** 0.5
            if dkm < km:
                out.append((k, dkm))
    return sorted(out, key=lambda x: x[1])


PACE_MAX = 60             # a gap bigger than this is a mismatch in the feed, not a real delay


def place_bus(rid: str, b: dict) -> tuple[int | None, int | None]:
    """Where a live bus is along its route (stop index) and how many minutes slower than usual it is.
    The nearest stop alone can be the wrong one where a route uses a road twice, so among the stops
    close to the bus (within 300 m of the nearest) it takes the one that fits the time since the
    trip set off. Pace only for timetable-ordered routes, where stop 0 really is the start."""
    near = _stops_near_bus(rid, b["lat"], b["lon"])
    if not near:
        return None, None
    at = near[0][0]
    start = b.get("start")
    if start is None or ROUTES[rid].get("order_source") != "gtfs":
        return at, None
    now = datetime.now(IST)
    elapsed = (now.hour * 60 + now.minute - start) % 1440
    if not (8 <= elapsed <= 240):
        return at, None
    d = 2 if now.weekday() == 6 else 1 if now.weekday() == 5 else 0
    # one candidate per place along the route: the nearest stop of each run of stops
    places = []
    for k, dkm in near:
        if dkm <= near[0][1] + 0.3 and all(abs(k - k2) > 4 for k2 in places):
            places.append(k)
    fits = []
    for k in places:
        if k >= 3:
            usual = ride(rid, 0, k, start, d)["minutes"]
            if usual >= 5:
                fits.append((abs(elapsed - usual), k, elapsed - usual))
    if not fits:
        return at, None
    _, k, gap = min(fits)
    return k, (round(gap) if abs(gap) <= PACE_MAX else None)


def live_buses_on(rid: str):
    """Buses on route rid now, each with the index of the route stop it is at and its pace."""
    out = []
    for b in LIVE.buses().get(rid, []):
        at, behind = place_bus(rid, b)
        if at is not None:
            out.append(dict(lat=round(b["lat"], 5), lon=round(b["lon"], 5), plate=b["plate"], age=b["age"], at=at,
                            behind=behind))
    return out


@app.get("/api/live_debug/{rid}", include_in_schema=False)
def live_debug(rid: str):
    """For checking pace against the feed: each bus's trip start, nearby stops and their usual times."""
    if rid not in ROUTES:
        raise HTTPException(404, "Unknown route")
    now = datetime.now(IST)
    d = 2 if now.weekday() == 6 else 1 if now.weekday() == 5 else 0
    out = []
    for b in LIVE.buses().get(rid, []):
        st = b.get("start")
        near = _stops_near_bus(rid, b["lat"], b["lon"])
        at, behind = place_bus(rid, b)
        out.append(dict(plate=b["plate"], start=None if st is None else f"{st // 60:02d}:{st % 60:02d}",
                        elapsed=None if st is None else (now.hour * 60 + now.minute - st) % 1440,
                        near=[dict(k=k, m=round(km * 1000), usual=round(ride(rid, 0, k, st or 600, d)["minutes"]))
                              for k, km in near[:6]],
                        at=at, behind=behind, age=b["age"]))
    return dict(route=rid, stops=len(ROUTES[rid]["stops"]), now=now.strftime("%H:%M"),
                order_source=ROUTES[rid].get("order_source"), buses=out)


def live_next(rid: str, i: int, minute: int, d: int):
    """The nearest bus coming towards stop i of route rid, and about when it gets there."""
    near = [b for b in live_buses_on(rid) if b["at"] <= i]
    if not near:
        return None
    b = max(near, key=lambda x: x["at"])
    eta = 0 if b["at"] == i else ride(rid, b["at"], i, minute, d)["minutes"]
    return dict(eta=round(eta), stops_away=i - b["at"], plate=b["plate"], age=b["age"], behind=b.get("behind"))


def m2s(hhmm: str) -> int:
    h, m = hhmm.split(":")
    return int(h) * 60 + int(m)


def ampm(minute: int) -> str:
    h, m = (minute // 60) % 24, minute % 60
    return f"{(h % 12) or 12}:{m:02d} {'am' if h < 12 else 'pm'}"


def fmt(minute: float) -> str:
    m = int(round(minute)) % 1440
    return f"{m // 60:02d}:{m % 60:02d}"


def display_number(base: str) -> str:
    """Route code as riders know it: '0740(NS)' -> '740 NS', '724BDOWN3' -> '724B'."""
    b = re.sub(r"(UP|DOWN)\d*$", "", base) or base
    b = re.sub(r"^0+(?=\d)", "", b)
    b = re.sub(r"\(([A-Z]+)\)", r" \1", b)
    return b.strip() or base


def plannable(rid: str) -> bool:
    """Trusted for journey planning: enough tickets, and a stop order we believe (from GTFS,
    or inferred with most tickets agreeing). Rings such as the Mudrikas often fail this."""
    r = ROUTES[rid]
    if r["low_data"]:
        return False
    return r.get("order_source") == "gtfs" or r["consistency"] >= MIN_ORDER_AGREE


def is_reliable(option: tuple) -> bool:
    return all(plannable(rid) for rid, _, _ in option)


def route_label(rid: str) -> dict:
    r = ROUTES[rid]
    return dict(id=rid, number=display_number(r["base"]), direction=r["dir"], ac=r["ac_share"] >= 0.5,
                towards=STOPS[r["stops"][-1]]["name"], low_data=r["low_data"])


def ride(rid: str, i: int, j: int, minute: float, d: int) -> dict:
    """Crowding and time for riding route rid from stop index i to j, boarding at minute."""
    r = ROUTES[rid]
    c = r["crowd"][d]
    times, km, source = TRAVEL.ride(rid, r["stops"], i, j, minute, d)
    crowds = [float(c[int((minute + times[k - i]) // 30) % 48, k]) for k in range(i, j)]
    arr = np.array(crowds)
    return dict(minutes=times[-1], crowd=float(arr.mean()), peak=float(arr.max()),
                board_crowd=float(arr[0]), profile=[round(x) for x in crowds],
                km=km, time_source=source)


def fare_of(rid: str, i: int, j: int) -> float | None:
    """Rupees per passenger for an e-ticket from stop i to stop j, from the October tickets."""
    f = FARES.get(rid)
    if f and 0 < j - i <= len(f):
        return f[j - i - 1]
    mf = ROUTES[rid].get("median_fare")
    return None if mf is None else round(mf * 2) / 2


# How much real rides vary around the typical time, by route and rush hour (pipeline/build_spread.py)
_spp = ROOT / "data" / "spread.json"
SPREAD = json.loads(_spp.read_text()) if _spp.exists() else None


def ride_range(rid: str, minutes: float, minute: float):
    """(usual low, usual high, 9-in-10 bound) for a ride the model times at `minutes`."""
    if not SPREAD or minutes <= 0:
        return None
    h = int(minute // 60) % 24
    band = next((b for b, (lo, hi) in SPREAD["bands"].items() if lo <= h < hi), "off")
    q25, q75, q90, _ = SPREAD["routes"].get(rid, {}).get(band) or SPREAD["all"][band]
    return minutes * q25, minutes * q75, minutes * q90


def leg_out(rid, i, j, minute, d, eta: float | None = None) -> dict:
    """eta: the Transport Stack ETA's ride time over ours for this leg; it replaces our time."""
    r = ROUTES[rid]
    x = ride(rid, i, j, minute, d)
    if eta:
        x = dict(x, minutes=x["minutes"] * eta, time_source="eta")
    rr = ride_range(rid, x["minutes"], minute) if x["time_source"] != "estimate" else None
    return dict(route=route_label(rid), board=STOPS[r["stops"][i]]["name"], board_key=r["stops"][i],
                alight_key=r["stops"][j],
                alight=STOPS[r["stops"][j]]["name"], stops=j - i,
                depart=fmt(minute), arrive=fmt(minute + x["minutes"]),
                minutes=round(x["minutes"]), crowd=round(x["crowd"]), peak=round(x["peak"]),
                level=level(x["crowd"]), seat_chance=seat_chance(x["board_crowd"]),
                profile=x["profile"], km=None if x["km"] is None else round(x["km"], 1),
                time_source=x["time_source"], fare=fare_of(rid, i, j),
                stop_names=[STOPS[s]["name"] for s in r["stops"][i:j + 1]],
                ride_range=None if rr is None else [round(rr[0]), round(rr[1]), round(rr[2])],
                misplaced=[k - i for k in sorted(MISPLACED.get(rid, ())) if i < k < j])


def evaluate(option: tuple, minute: float, d: int, a: str | None = None, b: str | None = None,
             live_eta: float | None = None, eta: dict | None = None) -> dict:
    """option = ((rid, i, j), ...) legs. a and b: the stops the rider chose, when the trip starts
    or ends at a stop a short walk away (the walk is part of the trip)."""
    first, last = option[0], option[-1]
    board_key, alight_key = ROUTES[first[0]]["stops"][first[1]], ROUTES[last[0]]["stops"][last[2]]
    walk_start = walk_min(a, board_key) if a else 0
    walk_end = walk_min(alight_key, b) if b else 0
    legs, t = [], minute + walk_start
    for n, (rid, i, j) in enumerate(option):
        if n:
            t += max(WALK_MIN, walk_min(ROUTES[option[n - 1][0]]["stops"][option[n - 1][2]], ROUTES[rid]["stops"][i]))
        w, every, src = wait_at(rid, i, t)
        if n == 0 and live_eta is not None and live_eta >= walk_start:
            w, src = live_eta - walk_start, "live"      # the real next bus, from the live feed
        t += w
        leg = leg_out(rid, i, j, t, d, (eta or {}).get((rid, i, j)))
        leg.update(wait=round(w), every=every, wait_source=src)
        legs.append(leg)
        t += leg["minutes"]
    t += walk_end
    total = t - minute
    w = np.array([l["stops"] for l in legs], float)
    crowd = float((np.array([l["crowd"] for l in legs]) * w).sum() / w.sum())
    return dict(legs=legs, transfers=len(legs) - 1, minutes=round(total),
                depart=fmt(minute), arrive=fmt(minute + total),
                crowd=round(crowd), peak=max(l["peak"] for l in legs), level=level(crowd),
                seat_chance=legs[0]["seat_chance"], stops=int(w.sum()),
                km=None if any(l["km"] is None for l in legs) else round(sum(l["km"] for l in legs), 1),
                time_source="eta" if all(l["time_source"] == "eta" for l in legs)
                else "eta+gps" if any(l["time_source"] == "eta" for l in legs)
                else "trips" if all(l["time_source"] == "trips" for l in legs)
                else "gps" if all(l["time_source"] in ("gps", "trips", "trips+estimate") for l in legs) else "estimate",
                fare=None if any(l["fare"] is None for l in legs) else sum(l["fare"] for l in legs),
                wait=sum(l["wait"] for l in legs), ride=sum(l["minutes"] for l in legs),
                walk_start=walk_start, walk_end=walk_end,
                ride_range=None if any(l["ride_range"] is None for l in legs) else
                [sum(l["ride_range"][0] for l in legs), sum(l["ride_range"][1] for l in legs),
                 sum(l["ride_range"][2] for l in legs)],
                walk_start_m=round((walk_km(a, board_key) or 0) * 1000, -1) if walk_start else 0,
                walk_end_m=round((walk_km(alight_key, b) or 0) * 1000, -1) if walk_end else 0,
                confidence="low" if any(l["route"]["low_data"] for l in legs) else "high")


# ---------------------------------------------------------------- stops you can walk between
# The same spot often appears under several names ("Tilangpur Kotla" and "Tilang Pur Kotla",
# four names for Dhansa Bus Stand), each with its own routes; and the stop across the road is
# another name again. Planning treats stops within a short walk as one place: you can board or
# get off at any of them, and change buses between them, with the walk added to the trip.
WALK_KM = 0.25            # board or get off at a stop this close to the one you chose
CHANGE_KM = 0.15          # change buses between stops this close
WALK_MIN_PER_KM = 1.25 / 4.5 * 60     # 4.5 km/h on foot, streets 25% longer than a straight line


def _near_index():
    cell = 0.003
    grid: dict[tuple, list] = {}
    for k, (la, lo) in TRAVEL.pts.items():
        grid.setdefault((int(la / cell), int(lo / cell)), []).append(k)
    near: dict[str, list] = {}
    for k, (la, lo) in TRAVEL.pts.items():
        ci, cj = int(la / cell), int(lo / cell)
        out = []
        for di in (-1, 0, 1):
            for dj in (-1, 0, 1):
                for k2 in grid.get((ci + di, cj + dj), ()):
                    if k2 != k and k2 in STOP_ROUTES:
                        km = TRAVEL.walk_km(k, k2)
                        if km is not None and km <= WALK_KM:
                            out.append((k2, km))
        near[k] = sorted(out, key=lambda x: x[1])
    return near


NEAR = _near_index()


# A trip can also start or end at a place that isn't a stop: the rider's GPS position, or a
# searched address. It arrives as "@lat,lon" (optionally "@lat,lon~Label") and is kept as the
# tuple ("@", lat, lon, label). Planning then tries every stop within a walk of it, with the
# walk from the place itself, so the stop it picks is the one that gives the best trip.
PLACE_KM = 1.0            # stops this close to a place are tried
PLACE_KM_FAR = 2.5        # when nothing is that close, the few nearest stops up to this far
PLACE_MAX = 16            # at most this many stops around a place
DELHI_BOX = (28.20, 29.05, 76.70, 77.65)
_PT_KEYS = [k for k in TRAVEL.pts if k in STOP_ROUTES]
_PT_ARR = np.array([TRAVEL.pts[k] for k in _PT_KEYS], float)


def _hav_km(la1, lo1, la2, lo2) -> float:
    r = np.pi / 180
    h = np.sin((la2 - la1) * r / 2) ** 2 + np.cos(la1 * r) * np.cos(la2 * r) * np.sin((lo2 - lo1) * r / 2) ** 2
    return 2 * 6371 * np.arcsin(np.sqrt(h))


def is_place(x) -> bool:
    return isinstance(x, tuple)


def coords(x):
    return (x[1], x[2]) if is_place(x) else TRAVEL.pts.get(x)


def walk_km(a, b):
    """Straight-line km between two stops or places, if both have one clear location."""
    if not is_place(a) and not is_place(b):
        return TRAVEL.walk_km(a, b)
    pa, pb = coords(a), coords(b)
    return None if pa is None or pb is None else float(_hav_km(*pa, *pb))


def walk_min(a, b) -> int:
    """Minutes on foot between two stops or places (0 for two names at one spot)."""
    if a == b:
        return 0
    km = walk_km(a, b)
    return 0 if km is None or km < 0.03 else max(1, round(km * WALK_MIN_PER_KM))


def stops_near(place: tuple) -> list[tuple[str, float]]:
    """(stop, km) for the stops worth trying from a place, nearest first. A place can carry a
    fifth item, a stop the rider chose to start from instead: then only that stop."""
    if len(place) > 4:
        k = place[4]
        return [(k, float(_hav_km(place[1], place[2], *TRAVEL.pts[k])))] if k in TRAVEL.pts else []
    km = _hav_km(place[1], place[2], _PT_ARR[:, 0], _PT_ARR[:, 1])
    order = np.argsort(km)
    close = [(_PT_KEYS[i], float(km[i])) for i in order[:PLACE_MAX] if km[i] <= PLACE_KM]
    return close or [(_PT_KEYS[i], float(km[i])) for i in order[:3] if km[i] <= PLACE_KM_FAR]


def around(key, km: float = WALK_KM) -> list[str]:
    if is_place(key):
        return [k for k, _ in stops_near(key)]
    return [key] + [k for k, d in NEAR.get(key, ()) if d <= km]


def place_name(x) -> str:
    return (x[3] or "Your location") if is_place(x) else STOPS[x]["name"]


def find_place(key: str):
    """A stop key, or "@lat,lon[~label]" for a place."""
    if key.startswith("@"):
        body, _, label = key[1:].partition("~")
        try:
            la, lo = (float(v) for v in body.split(",")[:2])
        except ValueError:
            raise HTTPException(400, "A place must be @latitude,longitude")
        if not (DELHI_BOX[0] <= la <= DELHI_BOX[1] and DELHI_BOX[2] <= lo <= DELHI_BOX[3]):
            raise HTTPException(400, "That place is outside Delhi's bus network")
        place = ("@", round(la, 5), round(lo, 5), label.strip()[:80] or None)
        if not stops_near(place):
            raise HTTPException(404, "No bus stop within 2.5 km of that place")
        return place
    return find_stop(key)


def find_stop(key: str) -> str:
    if key in STOPS:
        return key
    k = re.sub(r"\s+", " ", re.sub(r"[^a-z0-9 ]", " ", key.lower())).strip()
    if k in STOPS:
        return k
    raise HTTPException(404, f"Unknown stop: {key}")


@lru_cache(maxsize=4096)
def candidate_options(a, b) -> list[tuple]:
    """Bus journeys from stop a to stop b, direct or with one change. Boarding, getting off and
    changing can happen at any stop within a short walk (see `around`)."""
    starts, ends = around(a), around(b)
    if set(starts) & set(ends):
        ends = [e for e in ends if e not in starts] or ends
    direct: dict[str, tuple] = {}
    for s in starts:
        ws = walk_min(a, s)
        for rid, i in STOP_ROUTES.get(s, ()):
            for e in ends:
                we = walk_min(e, b)
                for rid2, j in STOP_ROUTES.get(e, ()):
                    if rid2 == rid and j > i:
                        n = (ws + we) * 2 + (j - i)          # a minute's walk weighs like two stops
                        if rid not in direct or n < direct[rid][0]:
                            direct[rid] = (n, ((rid, i, j),))
    seen = set(direct)
    # one-change journeys: ride from a, walk at most CHANGE_KM at the change, ride to b
    after: dict[str, list] = {}
    for s in starts:
        for rid, i in STOP_ROUTES.get(s, ()):
            stops = ROUTES[rid]["stops"]
            for k in range(i + 1, min(len(stops), i + MAX_TRANSFER_SCAN)):
                after.setdefault(stops[k], []).append((rid, i, k))
    best: dict[tuple, tuple] = {}
    for e in ends:
        for rid2, j in STOP_ROUTES.get(e, ()):
            stops = ROUTES[rid2]["stops"]
            for k in range(max(0, j - MAX_TRANSFER_SCAN), j):
                for here in around(stops[k], CHANGE_KM):
                    for rid1, i, k1 in after.get(here, []):
                        if ROUTES[rid1]["base"] == ROUTES[rid2]["base"] or rid1 in seen or rid2 in seen:
                            continue
                        if here == stops[k] and not TRAVEL.same_place(stops[k], rid1, k1, rid2, k):
                            continue
                        n = (k1 - i) + (j - k)
                        key = (rid1, rid2)
                        if key not in best or n < best[key][0]:
                            best[key] = (n, ((rid1, i, k1), (rid2, k, j)))
    transfers = [v[1] for v in sorted(best.values(), key=lambda x: x[0])[:40]]
    return [v[1] for v in sorted(direct.values(), key=lambda x: x[0])][:12] + transfers


# ---------------------------------------------------------------- endpoints
def _carto_key() -> str:
    """CARTO basemaps key: the CARTO_KEY environment variable (for hosting), else the first line
    of carto_key.txt in the project folder (kept out of git). Empty means maps work without it."""
    key = os.environ.get("CARTO_KEY", "").strip()
    f = ROOT / "carto_key.txt"
    if not key and f.exists():
        lines = f.read_text(encoding="utf-8").split()
        key = lines[0] if lines else ""
    return "" if key.startswith("<") else key        # "<insert your carto key>" is a placeholder


@app.get("/.well-known/appspecific/com.chrome.devtools.json", include_in_schema=False)
def chrome_devtools_probe():
    """Chrome DevTools asks every local site for workspace settings. There are none: say so
    without a 404 in the log."""
    return Response(status_code=204)


@app.get("/api/config")
def config():
    """Settings the browser needs. The basemap key travels in tile URLs, so it is public by design;
    restrict it to your site's address in the CARTO dashboard."""
    return dict(carto_key=_carto_key(), live=LIVE.on, eta=ETA.on)


@app.get("/api/meta")
def meta():
    m = META
    return dict(routes=m["n_routes"], stops=m["n_stops"], tickets=m["rows_used"],
                period=f"{m['date_min'][:10]} to {m['date_max'][:10]}", holidays=m["holidays"],
                ac_share=round(m["ac_share"], 3), source="ONDC bus e-ticketing, Transport Stack / IIIT Delhi",
                default_day=default_day(), now=fmt(parse_time(None)))


@app.get("/api/stops")
def stops(q: str = Query("", max_length=80), limit: int = 8):
    words = [w for w in re.sub(r"[^a-z0-9 ]", " ", q.lower()).split() if w]
    out = []
    for s in STOPS.values():
        key = s["key"]
        if all(w in key for w in words):
            starts = key.startswith(words[0]) if words else False
            out.append((not starts, -s["volume"], s))
    out.sort(key=lambda x: (x[0], x[1]))
    return [dict(key=s["key"], name=s["name"], routes=s["routes"], volume=s["volume"])
            for _, _, s in out[:limit]]


@lru_cache(maxsize=1)
def _stops_map():
    out = []
    for k, s in STOPS.items():
        p = TRAVEL.pts.get(k)
        if p:
            out.append([k, s["name"], round(p[0], 5), round(p[1], 5), s["volume"], s["routes"]])
    out.sort(key=lambda x: -x[4])
    return out


@app.get("/api/stops/map")
def stops_map():
    """Every stop with one clear location: [key, name, lat, lon, October trips, routes]."""
    return _stops_map()


# ---------------------------------------------------------------- ride times from the ETA Calculator
# Trip times use the Transport Stack ETA Calculator's ride time for each bus leg. It is asked once
# per leg (in parallel, cached for 15 minutes); a leg it doesn't answer for in time, or answers
# with another route, keeps the time from bus GPS. Its answer is kept as a ratio to our time for
# that leg, so the same leg at a nearby departure time scales the same way.
ETA_POOL = ThreadPoolExecutor(max_workers=12)
ETA_BUDGET_S = 7.0


def eta_ratios(jobs: dict, d: int) -> dict:
    """jobs: {key: (rid, i, j, minute the bus leaves)}. Returns {key: ETA minutes / our minutes}
    for the legs the ETA Calculator answered in time on the same route."""
    if not ETA.on or not jobs:
        return {}
    futs = {}
    for key, (rid, i, j, m) in jobs.items():
        pa, pb = TRAVEL.point(rid, i), TRAVEL.point(rid, j)
        if pa and pb:
            futs[ETA_POOL.submit(ETA.leg, rid, pa, pb, int(m))] = (key, rid, i, j, m)
    done, _ = _wait(futs, timeout=ETA_BUDGET_S)
    out = {}
    for f in done:
        key, rid, i, j, m = futs[f]
        r = f.result()
        if r and r.get("minutes"):
            ours = ride(rid, i, j, m, d)["minutes"]
            if ours > 0.5:
                out[key] = min(3.0, max(0.33, float(r["minutes"]) / ours))
    return out


def leg_jobs(opts: list[dict]) -> dict:
    jobs = {}
    for o in opts:
        for leg, k in zip(o["legs"], o["_key"]):
            jobs.setdefault(tuple(k), (*k, m2s(leg["depart"])))
    return jobs


def place_starts(place: tuple, opts: list[dict]) -> list[dict]:
    """The stops near a place, each with the quickest trip from it (None when no bus there goes to
    the destination), so the rider can see why one was picked and choose another."""
    quickest: dict[str, int] = {}
    for o in opts:
        k = o["legs"][0]["board_key"]
        quickest[k] = min(quickest.get(k, 10 ** 6), o["minutes"])
    out, seen = [], set()
    for k, km in stops_near(place):
        name = STOPS[k]["name"]
        if name in seen:
            continue
        seen.add(name)
        out.append(dict(key=k, name=name, walk_m=int(round(km * 1000, -1)), walk=walk_min(place, k),
                        minutes=quickest.get(k)))
    return out[:6]


@app.get("/api/plan")
def plan(origin: str = Query(..., alias="from"), dest: str = Query(..., alias="to"),
         time: str | None = None, day: str | None = None, prefer: str = "balanced",
         start: str | None = None):
    """from/to: a stop key or a place ("@lat,lon~Name"). start: from a place, use this stop."""
    a, b = find_place(origin), find_place(dest)
    place_a = a
    if is_place(a) and start:
        k = find_stop(start)
        if k in TRAVEL.pts and k in STOP_ROUTES:
            a = a[:4] + (k,)
    if a == b:
        raise HTTPException(400, "Origin and destination are the same stop")
    day = day or default_day()
    d = DAY.get(day)
    if d is None:
        raise HTTPException(400, "day must be weekday, saturday or sunday")
    minute = parse_time(time)
    if is_now(minute, d):                 # "now" arrives as the half hour the app is showing: use the real minute
        _n = datetime.now(IST)
        minute = _n.hour * 60 + _n.minute
    near = walk_km(a, b)
    if near is not None and near <= 0.4:
        return dict(origin=place_name(a), destination=place_name(b), options=[], day=day,
                    depart=fmt(minute), walk_m=round(near * 1000, -1),
                    message=f"These stops are about {round(near * 1000, -1):.0f} m apart. It's quicker to walk.")
    cands = candidate_options(a, b)
    if not cands:
        return dict(origin=place_name(a), destination=place_name(b), options=[], day=day,
                    depart=fmt(minute),
                    message="No direct or one-change bus journey found in the ticket data.")
    # Routes with under 600 e-tickets, and rings whose stop order is unclear, can give absurd
    # times (a 10 km ride shown as 1 stop). Use them only when nothing better exists.
    solid = [o for o in cands if is_reliable(o)]
    hidden_low_data = len({r for o in cands if not is_reliable(o) for r, _, _ in o}) if solid else 0
    only_low_data = not solid
    cands = solid or cands
    live_now = LIVE.on and is_now(minute, d)
    lives = {o: (live_next(o[0][0], o[0][1], minute, d) if live_now else None) for o in cands}
    opts = [evaluate(o, minute, d, a, b, live_eta=(lives[o] or {}).get("eta")) | {"_key": o} for o in cands]
    # a 'ride' of no distance (two names for one terminal) is not a real option
    opts = [o for o in opts if all(l["km"] is None or l["km"] >= 0.1 for l in o["legs"])] or opts
    starts = None
    if is_place(a):                      # every stop near the place, timed as if chosen, so any can be picked
        if a is place_a:
            pool = opts
        else:
            c2 = candidate_options(place_a, b)
            pool = [evaluate(o, minute, d, place_a, b) for o in ([o for o in c2 if is_reliable(o)] or c2)]
        starts = place_starts(place_a, pool)
    pool = pool if is_place(a) else []
    direct = sorted([o for o in opts if o["transfers"] == 0], key=lambda o: o["minutes"])[:4]
    changes = sorted([o for o in opts if o["transfers"] > 0], key=lambda o: o["minutes"])
    opts = direct + changes[: max(0, 8 - len(direct))]
    ratios = eta_ratios(leg_jobs(opts), d)
    if ratios:                            # the trips shown, timed with the ETA Calculator's ride times
        opts = [evaluate(o["_key"], minute, d, a, b, live_eta=(lives[o["_key"]] or {}).get("eta"), eta=ratios)
                | {"_key": o["_key"]} for o in opts]
        if starts is not None:            # and the nearby-stop list agrees with the cards
            shown = {o["legs"][0]["board_key"] for o in opts}
            starts = place_starts(place_a, opts + [o for o in pool if o["legs"][0]["board_key"] not in shown])
    for o in opts:
        # routes with few e-tickets look emptier than they are: never let them win on comfort
        o["score"] = (o["minutes"] * (1 + 0.6 * o["crowd"] / 100) + 15 * o["transfers"]
                      + (25 if o["confidence"] == "low" else 0))
    reliable = [o for o in opts if o["confidence"] == "high"] or opts
    fastest = min(opts, key=lambda o: o["minutes"])
    calmest = min(reliable, key=lambda o: (o["crowd"], o["minutes"]))
    best = min(opts, key=lambda o: o["score"])
    cost = lambda o: (o["fare"] if o["fare"] is not None else 1e9, o["minutes"])
    cheapest = min(reliable, key=cost)
    if cheapest["fare"] is None or (best["fare"] is not None and cheapest["fare"] >= best["fare"]):
        cheapest = None                      # only worth a tag when it saves money over the recommended trip
    for o in opts:
        o["tags"] = [t for t, x in (("Best overall", best), ("Fastest", fastest), ("Least crowded", calmest),
                                    ("Cheapest", cheapest)) if x is o]
    key = {"fastest": lambda o: o["minutes"], "comfort": lambda o: (o["crowd"], o["minutes"]),
           "cheapest": cost}.get(prefer, lambda o: o["score"])
    opts.sort(key=key)
    # When should you leave? Re-evaluate the recommended option across nearby departures.
    times = []
    for off in range(-60, 121, 30):
        m2 = minute + off
        if 300 <= m2 % 1440 <= 1380:
            e = evaluate(best["_key"], m2, d, a, b, eta=ratios)
            times.append(dict(depart=fmt(m2), offset=off, crowd=e["crowd"], minutes=e["minutes"], level=e["level"]))
    better = min(times, key=lambda x: (x["crowd"], abs(x["offset"]))) if times else None
    tip = None
    if better and better["offset"] != 0 and best["crowd"] >= 30 and best["crowd"] - better["crowd"] >= 12:
        drop = round(100 * (best["crowd"] - better["crowd"]) / max(best["crowd"], 1))
        when = "earlier" if better["offset"] < 0 else "later"
        tip = dict(depart=better["depart"], crowd=better["crowd"], drop_pct=drop,
                   offset=better["offset"],
                   text=f"Leave {abs(better['offset'])} minutes {when}, at {ampm(m2s(better['depart']))}, and the bus is about {drop}% less crowded.")
    for o in opts:
        for leg, (rid, i, j) in zip(o["legs"], o["_key"]):
            leg["shape"] = TRAVEL.shape(rid, i, j)        # for the map
        if live_now:
            o["live"] = lives[o["_key"]]                # None: no bus seen coming yet
        o["leg_keys"] = ";".join(f"{rid},{i},{j}" for rid, i, j in o["_key"])
        o.pop("_key", None)
        o.pop("score", None)
    return dict(origin=place_name(a), destination=place_name(b), depart=fmt(minute), day=day,
                origin_point=[a[1], a[2]] if is_place(a) else None,
                destination_point=[b[1], b[2]] if is_place(b) else None,
                origin_at=list(coords(a) or []) or None, destination_at=list(coords(b) or []) or None,
                starts=starts, best_start=(best["legs"][0]["board_key"] if is_place(a) else None),
                start=a[4] if is_place(a) and len(a) > 4 else None,
                options=opts, departure_curve=times, tip=tip,
                hidden_low_data=hidden_low_data, only_low_data=only_low_data,
                note="Crowding from October 2026 e-tickets. Ride times from how long buses really took between "
                     "stops (GPS, October 2026); waits from the live bus feed when it shows the next bus, otherwise "
                     "the DTC timetable.")


@app.get("/api/eta_check")
def eta_check(legs: str = Query(..., max_length=400), time: str | None = None, day: str | None = None):
    """A second opinion on one trip's ride times from the Transport Stack ETA Calculator.
    legs: "rid,i,j;rid,i,j" as in a plan option. Returns the service's ride minutes for each leg on the
    same route (None where it chose another route), next to ours."""
    if not ETA.on:
        return dict(available=False)
    d = DAY.get(day or default_day(), 0)
    minute = parse_time(time)
    if is_now(minute, d):
        _n = datetime.now(IST)
        minute = _n.hour * 60 + _n.minute
    out, t = [], float(minute)
    for part in legs.split(";")[:3]:
        try:
            rid, i, j = part.split(",")
            i, j = int(i), int(j)
        except ValueError:
            raise HTTPException(400, "legs must look like 978UP,35,47")
        if rid not in ROUTES or not (0 <= i < j < len(ROUTES[rid]["stops"])):
            raise HTTPException(404, "Unknown leg")
        ours = ride(rid, i, j, t, d)["minutes"]
        a, b = TRAVEL.point(rid, i), TRAVEL.point(rid, j)
        theirs = ETA.leg(rid, a, b, int(t)) if a and b else None
        if theirs is None:
            return dict(available=False)
        out.append(dict(route=route_label(rid)["number"], ours=round(ours), theirs=theirs["minutes"],
                        theirs_every=theirs["every"], other_routes=theirs["routes"][:4]))
        t += ours + WALK_MIN
    matched = [x for x in out if x["theirs"] is not None]
    return dict(available=True, legs=out, all_matched=len(matched) == len(out),
                theirs_total=sum(x["theirs"] for x in matched) if matched else None,
                ours_total=sum(x["ours"] for x in out))


@app.get("/api/route/{rid}")
def route(rid: str, time: str | None = None, day: str | None = None):
    if rid not in ROUTES:
        raise HTTPException(404, "Unknown route")
    r = ROUTES[rid]
    d = DAY.get(day or default_day(), 0)
    minute = parse_time(time)
    slot = (minute // 30) % 48
    c = r["crowd"][d]
    prof = c.mean(1)
    day_slots = range(12, 44)
    active = [s for s in day_slots if r["load"][d, s].sum() > 0] or list(day_slots)
    best_s = min(active, key=lambda s: prof[s])
    worst_s = max(active, key=lambda s: prof[s])
    return dict(route=route_label(rid), tickets=r["tickets"], median_fare=r["median_fare"],
                order_confidence=round(r["consistency"], 3), slot=fmt(slot * 30),
                stops=[dict(name=STOPS[s]["name"], key=s, misplaced=k in MISPLACED.get(rid, ()))
                       for k, s in enumerate(r["stops"])],
                segments=[round(float(x)) for x in c[slot]],
                segments_by_slot=[[round(float(x)) for x in c[s]] for s in range(10, 46)],   # 5 am to 11 pm, for the map
                hourly=[round(float(x)) for x in prof], peak_by_slot=[round(float(x)) for x in c.max(1)],
                best_time=fmt(best_s * 30), worst_time=fmt(worst_s * 30),
                best_crowd=round(float(prof[best_s])), worst_crowd=round(float(prof[worst_s])),
                now_crowd=round(float(prof[slot])), level=level(float(prof[slot])),
                shape=TRAVEL.shape(rid, 0, len(r["stops"]) - 1),
                live=live_buses_on(rid) if LIVE.on and is_now(minute, d) else None)


@lru_cache(maxsize=256)
def _pulse(slot: int, d: int):
    big = [r for r in ROUTES.values() if r["tickets"] >= BIG_ROUTE]
    rows = []
    for r in big:
        now = float(r["crowd"][d, slot].mean())
        prev = float(r["crowd"][d, (slot - 1) % 48].mean())
        rows.append(dict(route_label(r["id"]), crowd=round(now), change=round(now - prev, 1), level=level(now),
                         spark=[round(float(x)) for x in r["crowd"][d].mean(1)[10:46]]))
    net = M["network_onboard"]
    ref = float(net[0].max())
    curve = [round(float(100 * x / ref)) for x in net[d]]
    return rows, curve


@app.get("/api/pulse")
def pulse(time: str | None = None, day: str | None = None):
    d = DAY.get(day or default_day(), 0)
    minute = parse_time(time)
    slot = (minute // 30) % 48
    rows, curve = _pulse(slot, d)
    busiest = sorted(rows, key=lambda x: -x["crowd"])[:6]
    calmest = sorted([x for x in rows if x["crowd"] >= 12], key=lambda x: x["crowd"])[:6]
    movers = sorted(rows, key=lambda x: -abs(x["change"]))[:12]
    now = curve[slot]
    return dict(slot=fmt(slot * 30), day=day or default_day(), network_index=now,
                change=round(now - curve[(slot - 1) % 48], 1), level=level(now), curve=curve,
                peak_time=fmt(int(np.argmax(curve)) * 30), busiest=busiest, calmest=calmest, movers=movers)


@app.get("/api/routes")
def routes(q: str = Query("", max_length=40), time: str | None = None, day: str | None = None, limit: int = 30):
    d = DAY.get(day or default_day(), 0)
    slot = (parse_time(time) // 30) % 48
    ql = q.strip().lower().replace(" ", "")
    hits = [r for r in ROUTES.values()
            if not ql or r["base"].lower().startswith(ql) or r["id"].lower().startswith(ql)]
    hits.sort(key=lambda r: (r["base"].lower() != ql, -r["tickets"]))
    out = []
    for r in hits[:limit]:
        now = float(r["crowd"][d, slot].mean())
        out.append(dict(route_label(r["id"]), origin=STOPS[r["stops"][0]]["name"], stops=len(r["stops"]),
                        tickets=r["tickets"], crowd=round(now), level=level(now),
                        spark=[round(float(x)) for x in r["crowd"][d].mean(1)[10:46]]))
    return out


@app.get("/api/stop/{key}")
def stop(key: str, time: str | None = None, day: str | None = None):
    k = find_stop(key)
    d = DAY.get(day or default_day(), 0)
    slot = (parse_time(time) // 30) % 48
    rows, prof = [], np.zeros(48)
    n = 0
    same_spot = [k] + [k2 for k2, km in NEAR.get(k, ()) if km < 0.03]     # other names for this very spot
    seen = set()
    for rid, i in [x for k2 in same_spot for x in STOP_ROUTES.get(k2, ())]:
        if rid in seen:
            continue
        seen.add(rid)
        r = ROUTES[rid]
        seg = min(i, len(r["stops"]) - 2)          # stretch leaving this stop (or arriving, at the last stop)
        col = r["crowd"][d, :, seg]
        now = float(col[slot])
        rows.append(dict(route_label(rid), crowd=round(now), level=level(now), tickets=r["tickets"],
                         stops_left=len(r["stops"]) - 1 - i, terminus=i == len(r["stops"]) - 1))
        if not r["low_data"]:
            prof += col
            n += 1
    rows.sort(key=lambda x: (x["terminus"], -x["tickets"]))
    prof = prof / max(n, 1)
    day_slots = range(12, 44)
    best = min(day_slots, key=lambda s: prof[s])
    worst = max(day_slots, key=lambda s: prof[s])
    s = STOPS[k]
    pt = TRAVEL.pts.get(k)
    if pt is None:      # a name used in more than one place: take this stop on its busiest route
        rid, i = max(STOP_ROUTES[k], key=lambda t: ROUTES[t[0]]["tickets"])
        pt = TRAVEL.point(rid, i)
    return dict(key=k, name=s["name"], volume=s["volume"], routes=rows[:40], route_count=len(rows),
                lat=round(pt[0], 5) if pt else None, lon=round(pt[1], 5) if pt else None,
                slot=fmt(slot * 30), hourly=[round(float(x)) for x in prof],
                best_time=fmt(best * 30), worst_time=fmt(worst * 30))


@app.get("/api/besttime")
def besttime(origin: str = Query(..., alias="from"), dest: str = Query(..., alias="to"), day: str | None = None):
    a, b = find_place(origin), find_place(dest)
    if a == b:
        raise HTTPException(400, "Origin and destination are the same stop")
    day = day or default_day()
    d = DAY.get(day, 0)
    cands = candidate_options(a, b)
    cands = ([o for o in cands if is_reliable(o)] or cands)[:16]
    if not cands:
        return dict(origin=place_name(a), destination=place_name(b), day=day, slots=[])
    slots, picks = [], []
    for m in range(330, 1381, 30):           # 5:30 am to 11:00 pm
        opts = [evaluate(o, m, d, a, b) | {"_key": o} for o in cands]
        for o in opts:
            o["score"] = (o["minutes"] * (1 + 0.6 * o["crowd"] / 100) + 15 * o["transfers"]
                          + (25 if o["confidence"] == "low" else 0))
        picks.append((m, min(opts, key=lambda x: x["score"])))
    # trip times from the ETA Calculator: each chosen trip's legs asked at a morning, midday and
    # evening time, and every half hour scaled by the nearest of the three
    anchors = (510, 810, 1110)
    got = eta_ratios({(tuple(k), an): (*k, an) for _, o in picks for k in o["_key"] for an in anchors}, d)
    by_anchor = {an: {k: v for (k, a2), v in got.items() if a2 == an} for an in anchors}
    for m, o in picks:
        r = by_anchor[min(anchors, key=lambda an: abs(an - m))]
        if r:
            o = evaluate(o["_key"], m, d, a, b, eta=r)
        slots.append(dict(depart=fmt(m), crowd=o["crowd"], minutes=o["minutes"], level=o["level"],
                          routes=[l["route"]["number"] for l in o["legs"]], seat_chance=o["seat_chance"],
                          fare=o["fare"]))
    day_part = [s for s in slots if 360 <= m2s(s["depart"]) <= 1320]
    best = min(day_part, key=lambda s: (s["crowd"], s["minutes"]))
    worst = max(day_part, key=lambda s: s["crowd"])
    return dict(origin=place_name(a), destination=place_name(b), day=day, slots=slots,
                best=best, worst=worst)


@app.get("/api/validation")
def validation():
    v = json.loads((ROOT / "data" / "validation.json").read_text())
    sp = ROOT / "data" / "speeds.json"
    v["travel"] = dict(
        speeds=json.loads(sp.read_text()) if sp.exists() else None,
        geometry=TRAVEL.stats,
        tickets_timed_by_route_geometry=TRAVEL.coverage(ROUTES),
    )
    fc = ROOT / "data" / "fares_check.json"
    v["fares"] = json.loads(fc.read_text()) if fc.exists() else None
    tot = sum(r["tickets"] for r in ROUTES.values())
    v["schedule"] = dict(routes=len(SCHED), departures=int(sum(len(x[0]) for x in SCHED.values())),
                         tickets_share=round(sum(ROUTES[k]["tickets"] for k in SCHED if k in ROUTES) / tot, 4))
    st = ROOT / "data" / "stability.json"
    v["stability"] = json.loads(st.read_text()) if st.exists() else None
    ec = ROOT / "data" / "eta_check.json"
    v["eta_check"] = json.loads(ec.read_text()) if ec.exists() else None
    v["misplaced_stops"] = dict(stops=sum(len(x) for x in MISPLACED.values()), routes=len(MISPLACED))
    rc = ROOT / "data" / "runtimes_check.json"
    v["runtimes"] = json.loads(rc.read_text()) if rc.exists() else None
    if v["runtimes"]:
        v["runtimes"]["tickets_share"] = round(sum(ROUTES[k]["tickets"] for k in TRAVEL.rt.by if k in ROUTES) / tot, 4)
        v["runtimes"]["routes"] = len(TRAVEL.rt.by)
    return v


@app.get("/")
def index():
    return FileResponse(FRONTEND / "index.html")


app.mount("/", StaticFiles(directory=FRONTEND), name="static")
