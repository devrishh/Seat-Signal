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
import contextvars
import pickle
import re
from concurrent.futures import ThreadPoolExecutor, wait as _wait
from datetime import datetime, timedelta, timezone
from functools import lru_cache
from pathlib import Path
from urllib.parse import urlparse

import numpy as np
from fastapi import Body, FastAPI, HTTPException, Query, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.middleware.gzip import GZipMiddleware
from fastapi.responses import FileResponse, Response, StreamingResponse
from fastapi.staticfiles import StaticFiles

from . import occupancy as OCC
from . import loadexport as LX
from .chat import Chat
from .eta import EtaCalc
from .metro import Metro
from .live import Live
from .walk import Walk
from .feeder import Feeder
from .travel import Travel
from .traffic import Traffic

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
FEEDER_RUN = Feeder(ROOT)      # the planned metro feeder buses, run on their own timetable (preview only)
WALK = Walk(ROOT)          # walking routes by street and footpath (data/walk.npz, OpenStreetMap)
METRO = Metro(ROOT)        # Delhi Metro: network, quickest trips, crowding by stretch and hour
ETA = EtaCalc(ROOT)         # Transport Stack ETA Calculator: a second opinion on ride times
TRAFFIC = Traffic(ROOT)     # Google live traffic: today's roads against the usual for this hour
WALK_MIN = 3              # walking between buses at a change
DEFAULT_WAIT = 8          # routes with no timetable: a typical wait

_fp = ROOT / "data" / "frequency.npz"                  # buses per half hour from the October GPS (pipeline/build_frequency.py)
FREQ: dict = {}
if _fp.exists():
    _z = np.load(_fp)
    FREQ = {str(i): b for i, b in zip(_z["ids"], _z["buses"])}
SHARE = OCC.share(M["meta"]["daily_totals"], M["meta"]["holidays"])      # e-tickets as a share of all riders: an assumption (backend/occupancy.py)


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
# The page and the API are one site, so no other website needs to read the API from a browser
app.add_middleware(CORSMiddleware, allow_origins=["http://localhost:8000", "http://127.0.0.1:8000"],
                   allow_origin_regex=r"https://dtc-seat-signal[a-z0-9-]*\.vercel\.app", allow_methods=["GET"], allow_headers=["*"])
app.add_middleware(GZipMiddleware, minimum_size=2000)


@app.middleware("http")
async def security_headers(request: Request, call_next):
    resp = await call_next(request)
    resp.headers.setdefault("X-Content-Type-Options", "nosniff")
    resp.headers.setdefault("Referrer-Policy", "strict-origin-when-cross-origin")    # the map keys are tied to our address: keep the origin in the referrer
    resp.headers.setdefault("X-Frame-Options", "SAMEORIGIN")
    resp.headers.setdefault("Permissions-Policy", "camera=(), microphone=(self), geolocation=(self), payment=()")
    return resp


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


def normalize_day(day: str | None) -> str:
    """weekday, saturday or sunday; "holiday" is a Sunday; nothing given means today's kind of day; anything else is a 400."""
    if not day:
        return default_day()
    day = day.lower()
    day = "sunday" if day == "holiday" else day
    if day not in DAY:
        raise HTTPException(400, "day must be weekday, saturday, sunday or holiday")
    return day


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


def bus_heading(rid: str, b: dict) -> float | None:
    """The way a live bus faces, along its route's road. The feed has no bearing, and one worked out from
    two fixes is missing until the bus moves and can be skewed by GPS jitter; the road fixes both."""
    road, h = TRAVEL.road_bearing(rid, b["lat"], b["lon"]), b.get("heading")
    if road is None or h is None:
        return road if h is None else h
    off = lambda a, c: abs((a - c + 180) % 360 - 180)
    best = min((road, (road + 180) % 360), key=lambda r: off(h, r))   # either way along the road
    return best if off(h, best) <= 60 else h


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
                            behind=behind, heading=bus_heading(rid, b), moving=(b.get("speed") or 0) >= 1,
                            ac=ROUTES[rid]["ac_share"] >= 0.5))
    return out


@app.get("/api/walk")
def walk(a: str, b: str):
    """Walking route by street and footpath between two points given as "lat,lon", at most 3 km apart:
    metres, minutes and the line to draw, and where it came from: Google's Routes API (the server key that
    live traffic uses) when it answers, else our OpenStreetMap network (ODbL) at 75 m a minute."""
    try:
        (y0, x0), (y1, x1) = [tuple(float(v) for v in p.split(",")) for p in (a, b)]
    except ValueError:
        raise HTTPException(400, "a and b must be lat,lon")
    if not all(28.30 <= y <= 28.95 and 76.80 <= x <= 77.60 for y, x in ((y0, x0), (y1, x1))):
        raise HTTPException(404, "No walking route outside Delhi")
    if np.hypot(y1 - y0, (x1 - x0) * np.cos(np.radians(y0))) * 111195 > 3000:
        raise HTTPException(400, "Too far to walk")
    g = TRAFFIC.walk((y0, x0), (y1, x1))
    if g:
        m, sec, pts = g
        return {"metres": round(m), "minutes": max(1, round(sec / 60)), "line": [[round(p, 5), round(q, 5)] for p, q in pts], "source": "google"}
    r = WALK.route((y0, x0), (y1, x1)) if WALK.on else None
    if not r:
        raise HTTPException(404, "No walking route found")
    m, pts = r
    return {"metres": round(m), "minutes": max(1, round(m / 75)), "line": [[round(p, 5), round(q, 5)] for p, q in pts], "source": "osm"}


@app.get("/api/live/near")
def live_near(lat: float, lon: float, km: float = 2.0, routes: str = ""):
    """Buses on the road now (live feed) within km of a point, nearest first. The point is used for this answer only.
    routes (route ids, comma-separated) keeps only those routes' buses, anywhere in Delhi (a trip's or a bus's route)."""
    if not LIVE.on:
        return dict(on=False, buses=[])
    only = {r for r in routes.split(",") if r}
    km = min(max(km, 0.3), 60.0 if only else 4.0)                 # a few routes: anywhere in Delhi
    near = []
    for rid, bs in LIVE.buses().items():
        if only and rid not in only:
            continue
        for b in bs:
            d = _hav_km(lat, lon, b["lat"], b["lon"])
            if d <= km:
                near.append((d, rid, b))
    near.sort(key=lambda x: x[0])
    out = []
    for _, rid, b in near[:80]:
        lab = route_label(rid)
        out.append(dict(lat=round(b["lat"], 5), lon=round(b["lon"], 5), rid=rid, number=lab["number"], ac=lab["ac"],
                        towards=lab["towards"], plate=b["plate"], heading=bus_heading(rid, b),
                        age=max(0, round(datetime.now(timezone.utc).timestamp()) - b["ts"]) if b.get("ts") else b["age"],     # counts on between feed reads
                        moving=(b.get("speed") or 0) >= 1))
    return dict(on=True, buses=out)


@app.get("/api/live/bus/{rid}")
def live_bus(rid: str, plate: str):
    """One live bus: where it is now, its expected time at each stop still ahead (the usual ride times at
    this hour, counted from where the feed last saw it), and its route's line with crowding now, to draw."""
    if rid not in ROUTES:
        raise HTTPException(404, "Unknown route")
    b = next((x for x in LIVE.buses().get(rid, []) if x["plate"] == plate), None) if LIVE.on else None
    if b is None:
        raise HTTPException(404, "This bus is no longer in the live feed")
    r, now = ROUTES[rid], datetime.now(IST)
    n, d = len(r["stops"]), 2 if now.weekday() == 6 else 1 if now.weekday() == 5 else 0
    minute = now.hour * 60 + now.minute + now.second / 60
    age = max(0, round(datetime.now(timezone.utc).timestamp()) - b["ts"]) if b.get("ts") else b["age"]
    at, behind = place_bus(rid, b)
    times = TRAVEL.ride(rid, r["stops"], at, n - 1, minute, d)[0] if at is not None and at < n - 1 else [0.0]
    stops = []
    for k, s in enumerate(r["stops"]):
        e = None if at is None or k < at else max(0.0, times[k - at] - age / 60)     # it has moved on since it was seen
        stops.append(dict(name=STOPS[s]["name"], key=s, eta=None if e is None else round(e), sec=None if e is None else round(e * 60),
                          time=None if e is None else ampm(int(minute + e))))
    return dict(route=route_label(rid), plate=plate, at=at, behind=behind, age=age, lat=round(b["lat"], 5),
                lon=round(b["lon"], 5), heading=bus_heading(rid, b), stops=stops,
                shape=TRAVEL.shape(rid, 0, n - 1),
                profile=[round(float(x)) for x in r["crowd"][d][int(minute // 30) % 48]])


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


# Getting to the first stop and from the last one. The rider can say how (walk, cycle, auto, car);
# left to the app, a walk longer than AUTO_AFTER_MIN is timed as an auto ride instead.
REACH = contextvars.ContextVar("reach", default=("walk", 0, 540))   # (how or None for "app picks", day, minute)
REACH_HOW = ("walk", "cycle", "auto", "bike", "car")
RIDES = ("auto", "bike", "car")          # on the road: timed by Google Routes when it answers
AUTO_AFTER_MIN = 15
ROAD_DETOUR = 1.35        # road distance over the straight line, a little more than on foot (one-way streets)
REACH_START = dict(cycle=1, auto=3, bike=2, car=2)    # unlocking, finding an auto, a bike taxi arriving, pulling up


def reach(km: float, at: tuple | None = None) -> dict:
    """How long a first or last stretch of km (straight line) takes: {minutes, how, fare}.
    Road speed is what buses managed in that part of the city at that half hour (October GPS, stops
    included), 1.6 times that for a car or auto that doesn't stop at bus stops; a cycle is 12 km/h."""
    walk = max(1, round(km * WALK_MIN_PER_KM))
    how, d, minute = REACH.get()
    how = how or ("auto" if walk > AUTO_AFTER_MIN else "walk")
    if how == "walk":
        return dict(minutes=walk, how="walk", fare=None)
    road = km * ROAD_DETOUR
    # shortcut: car speed is bus GPS speed x 1.6, kept to 12-35 km/h; car or auto GPS data would replace the guess
    car = min(35.0, max(12.0, 1.6 * TRAVEL.speed(d, *(at or (-1, -1)), minute)))
    kmh = 12.0 if how == "cycle" else min(40.0, car * 1.25) if how == "bike" else car    # a bike slips through traffic
    fare = round(30 + max(0.0, road - 1.5) * 11, -1) if how == "auto" else None    # Delhi auto meter: Rs 30, then Rs 11/km
    return dict(minutes=min(walk, REACH_START[how] + max(1, round(road / kmh * 60))), how=how, fare=fare)


def _pt(key) -> tuple | None:
    """Where a bus stop or metro station is."""
    if key in TRAVEL.pts:
        return tuple(TRAVEL.pts[key])
    sid = int(key[1:]) if isinstance(key, str) and key[:1] == "m" and key[1:].isdigit() else key   # "m124": station 124
    st = METRO.stations.get(sid) if METRO.on else None
    return (st["lat"], st["lon"]) if st else None


def _reach_pairs(trips: list[dict], a, b):
    """(trip, "start"|"end", (from, to)) for each auto or car stretch to or from a stop."""
    for o in trips:
        for end, place in (("start", a), ("end", b)):
            m = o.get(f"walk_{end}_m")
            how = reach(m / 1000, coords(place))["how"] if m and is_place(place) else None
            if how not in RIDES:
                continue
            stop = _pt(o["legs"][0]["board_key"] if end == "start" else o["legs"][-1]["alight_key"])
            if stop:
                pts = (coords(place), stop) if end == "start" else (stop, coords(place))
                yield o, end, (pts, "TWO_WHEELER" if how == "bike" else "DRIVE")


def reach_live_start(trips: list[dict], a, b, minute: int, d: int) -> dict:
    """Ask Google Routes (traffic-aware) for the auto or car stretches of these trips, all at once, while the ETA
    calls run. Returns {(from, to): future}."""
    if not TRAFFIC.on:
        return {}
    when = None
    if not is_now(minute, d):                       # a later trip: traffic for that time (Routes needs a future time)
        now = datetime.now(IST)
        t = now.replace(hour=int(minute) // 60 % 24, minute=int(minute) % 60, second=0, microsecond=0)
        when = (t if t > now else t + timedelta(days=1)).astimezone(timezone.utc)
    asked = {}
    for _, _, pair in _reach_pairs(trips, a, b):
        if pair not in asked:
            asked[pair] = TRAFFIC_POOL.submit(TRAFFIC.drive_min, *pair[0], when, pair[1])
    return asked


def reach_live_apply(trips: list[dict], a, b, asked: dict, wait_s: float = 1.0) -> None:
    """Put Google's road times on the final trips (o["reach_start"/"reach_end"] must be set already).
    Slower than walking (a jam): walk instead. At the start, the first bus is re-timed: a longer ride eats into
    the wait, and past it the trip takes the next bus (the rest of the trip moves with it)."""
    if not asked:
        return
    _wait(set(asked.values()), timeout=wait_s)
    for o, end, pair in list(_reach_pairs(trips, a, b)):
        f, r = asked.get(pair), o.get(f"reach_{end}")
        if not r or not f or not f.done() or not f.result():
            continue
        on_foot = max(1, round(o[f"walk_{end}_m"] / 1000 * WALK_MIN_PER_KM))
        ride = REACH_START[r["how"]] + max(1, round(f.result()))
        new = dict(minutes=on_foot, how="walk", fare=None, jam=True) if ride >= on_foot else dict(r, minutes=ride, source="google")
        delta = new["minutes"] - r["minutes"]
        o[f"reach_{end}"] = new
        o[f"walk_{end}"] += delta
        if end == "end":
            o["minutes"] += delta
            o["arrive"] = fmt(m2s(o["arrive"]) + delta)
            continue
        l0 = o["legs"][0]
        w = l0.get("wait") or 0
        shift = 0
        if delta > w:                                  # this bus is gone by the time you reach the stop: the next one
            ev = l0.get("every") or 10
            shift = -(-(delta - w) // ev) * ev
        l0["wait"] = w - delta + shift                 # a quicker ride just waits longer for the same bus
        o["wait"] = (o.get("wait") or 0) + l0["wait"] - w
        if shift:
            for l in o["legs"]:
                l["depart"], l["arrive"] = fmt(m2s(l["depart"]) + shift), fmt(m2s(l["arrive"]) + shift)
            o["arrive"] = fmt(m2s(o["arrive"]) + shift)
            o["minutes"] += shift


def _self_check_retime():
    """A longer drive to the stop eats the wait; past it, the next bus."""
    o = dict(wait=3, minutes=22, arrive="09:20", walk_start=5, walk_start_m=1000,
             legs=[dict(wait=3, every=5, depart="09:06", arrive="09:18")], reach_start=dict(minutes=5, how="car", fare=None))
    from concurrent.futures import Future

    def F(v):                                          # a finished request
        f = Future()
        f.set_result(v)
        return f
    global _reach_pairs
    real, _reach_pairs = _reach_pairs, lambda trips, a, b: [(o, "start", "k")]
    try:
        reach_live_apply([o], None, None, {"k": F(5.0)}, 0)          # 2 + 5 = 7 min: 2 more, the wait goes 3 -> 1
        assert (o["legs"][0]["wait"], o["minutes"], o["arrive"]) == (1, 22, "09:20"), o
        o["reach_start"] = dict(minutes=7, how="car", fare=None)
        reach_live_apply([o], None, None, {"k": F(9.0)}, 0)          # 11 min: 4 more than the 1 min left: next bus (+5)
        assert (o["legs"][0]["wait"], o["minutes"], o["legs"][0]["depart"]) == (2, 27, "09:11"), o
    finally:
        _reach_pairs = real


_self_check_retime()


def walk_min(a, b) -> int:
    """Minutes between two stops or places (0 for two names at one spot): on foot, or from or to a
    place the way the rider gets to the stop (reach)."""
    if a == b:
        return 0
    km = walk_km(a, b)
    if km is None or km < 0.03:
        return 0
    return reach(km, coords(a if is_place(a) else b))["minutes"] if is_place(a) or is_place(b) else max(1, round(km * WALK_MIN_PER_KM))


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


def find_place(key: str, need_stops: bool = True):
    """A stop key, or "@lat,lon[~label]" for a place. need_stops=False lets a place with no bus stop
    nearby through (a metro station on the edge of the city): the trip planner can still use the metro."""
    if key.startswith("@"):
        body, _, label = key[1:].partition("~")
        try:
            la, lo = (float(v) for v in body.split(",")[:2])
        except ValueError:
            raise HTTPException(400, "A place must be @latitude,longitude")
        if not (DELHI_BOX[0] <= la <= DELHI_BOX[1] and DELHI_BOX[2] <= lo <= DELHI_BOX[3]):
            raise HTTPException(400, "That place is outside Delhi's bus network")
        place = ("@", round(la, 5), round(lo, 5), label.strip()[:80] or None)
        if need_stops and not stops_near(place):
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
def _file_key(env: str, name: str) -> str:
    """A key from the environment variable (for hosting), else the first line of a file in the
    project folder (kept out of git). "<insert …>" is a placeholder and counts as no key."""
    key = os.environ.get(env, "").strip()
    f = ROOT / name
    if not key and f.exists():
        lines = f.read_text(encoding="utf-8").split()
        key = lines[0] if lines else ""
    return "" if key.startswith("<") else key


def _carto_key() -> str:
    """CARTO basemaps key: CARTO_KEY or carto_key.txt. Empty means the maps use another source."""
    return _file_key("CARTO_KEY", "carto_key.txt")


def _google_key() -> str:
    """Google Map Tiles API key: GOOGLE_MAPS_KEY or google_maps_key.txt. When set, maps use Google's
    roadmap tiles; the browser opens the tile session itself, so restrict the key to your site's
    address and to the Map Tiles API in the Google Cloud console."""
    return _file_key("GOOGLE_MAPS_KEY", "google_maps_key.txt")


@app.get("/.well-known/appspecific/com.chrome.devtools.json", include_in_schema=False)
def chrome_devtools_probe():
    """Chrome DevTools asks every local site for workspace settings. There are none: say so
    without a 404 in the log."""
    return Response(status_code=204)


@app.get("/api/config")
def config(request: Request):
    """Settings the browser needs. Basemap keys travel in tile URLs, so they are public by design (and
    restricted to this site's address at Google and CARTO); they are still handed only to this site's own
    page, never to a script, another website or a plain request."""
    same = _same_site(request)
    return dict(google_key=_google_key() if same else "", carto_key=_carto_key() if same else "",
                live=LIVE.on, eta=ETA.on, traffic=TRAFFIC.on, chat=CHAT.on)


def _same_site(request: Request) -> bool:
    """True when the request comes from this site's own page (not a script, another website or a plain request)."""
    h = request.headers
    return h.get("sec-fetch-site") == "same-origin" or (
        not h.get("sec-fetch-site") and urlparse(h.get("origin") or h.get("referer") or "").netloc == h.get("host"))


CHAT = Chat(_file_key("GEMINI_API_KEY", "gemini_key.txt"), _file_key("NVIDIA_API_KEY", "nvidia_key.txt"))     # Gemini, then NVIDIA as a backup; keys stay here, never sent to the browser


@app.post("/api/chat")
def chat(request: Request, body: dict = Body(...)):
    """Saathi: {messages: [{role, content}], trip: the trip on the go} -> {reply, trip}. reply is one of our own fixed sentences; trip (start, end, mode, time,
    day) is what the page fills in. Same-site only, small, and limited per rider and for the whole site."""
    if int(request.headers.get("content-length") or 0) > 4000:
        raise HTTPException(413, "That message is too long.")
    if not _same_site(request):
        raise HTTPException(403, "Only this site's own page can ask.")
    if not CHAT.on:
        raise HTTPException(503, "The assistant isn't set up yet.")
    who = request.headers.get("x-forwarded-for", "").split(",")[0].strip() or (request.client.host if request.client else "?")
    if not CHAT.allow(who):
        raise HTTPException(429, "That's a lot of messages. Try again in a few minutes.")
    try:
        return CHAT.ask(body.get("messages"), body.get("trip"))
    except ValueError as e:
        raise HTTPException(400, str(e))
    except Exception:                                  # the API's own error text can carry details we don't pass on
        raise HTTPException(502, "The assistant couldn't answer just now. Try again.")


@app.get("/api/traffic_check")
def traffic_check():
    """Is live traffic working? Asks Google about one well-known stretch (ITO to AIIMS) and says what
    happened. Never shows the key."""
    if not TRAFFIC.key:
        return dict(on=False, why="No Google server key: set GOOGLE_ROUTES_KEY (or google_routes_key.txt).")
    f = TRAFFIC.factor([(28.6280, 77.2410), (28.6006, 77.2269), (28.5672, 77.2100)])
    return dict(on=TRAFFIC.on, factor=f, error=TRAFFIC.last_error,
                meaning=None if f is None else f"Traffic now is {abs(round((f - 1) * 100))}% {'slower' if f >= 1 else 'faster'} than usual for this hour.")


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
            rids = {rid for rid, _ in STOP_ROUTES.get(k, ())}
            ac = int(bool(rids) and 2 * sum(ROUTES[r]["ac_share"] >= 0.5 for r in rids if r in ROUTES) >= len(rids))   # most routes here are AC
            out.append([k, s["name"], round(p[0], 5), round(p[1], 5), s["volume"], s["routes"], ac])
    out.sort(key=lambda x: -x[4])
    return out


@app.get("/api/stops/map")
def stops_map():
    """Every stop with one clear location: [key, name, lat, lon, October trips, routes, 1 if most of its routes are AC]."""
    return _stops_map()


# ---------------------------------------------------------------- ride times from the ETA Calculator
# Trip times use the Transport Stack ETA Calculator's ride time for each bus leg. It is asked once
# per leg (in parallel, cached for 15 minutes); a leg it doesn't answer for in time, or answers
# with another route, keeps the time from bus GPS. Its answer is kept as a ratio to our time for
# that leg, so the same leg at a nearby departure time scales the same way.
ETA_POOL = ThreadPoolExecutor(max_workers=32)
ETA_ASKING: dict = {}      # legs already being asked: a repeat look waits on the same call instead of queueing another
TRAFFIC_POOL = ThreadPoolExecutor(max_workers=8)      # its own workers: slow ETA calls must not queue the traffic ones
ETA_BUDGET_S = 1.2        # a plan doesn't wait longer; answers still coming are cached and the app asks again


def eta_ratios(jobs: dict, d: int, pending: list | None = None) -> dict:
    """jobs: {key: (rid, i, j, minute the bus leaves)}. Returns {key: ETA minutes / our minutes}
    for the legs the ETA Calculator answered in time on the same route."""
    if not ETA.on or not jobs:
        return {}
    futs = {}
    for key, (rid, i, j, m) in jobs.items():
        pa, pb = TRAVEL.point(rid, i), TRAVEL.point(rid, j)
        if pa and pb:
            ak = (rid, i, j, int(m) // 5)
            f = ETA_ASKING.get(ak)
            if f is None or f.done():
                f = ETA_ASKING[ak] = ETA_POOL.submit(ETA.leg, rid, pa, pb, int(m))
            futs.setdefault(f, []).append((key, rid, i, j, m))
    if len(ETA_ASKING) > 4000:
        for k in [k for k, f in ETA_ASKING.items() if f.done()]:
            ETA_ASKING.pop(k, None)
    done, late = _wait(futs, timeout=ETA_BUDGET_S)
    if pending is not None:
        pending.append(len(late))
    out = {}
    for f in done:
        r = f.result()
        for key, rid, i, j, m in futs[f]:
            if r and r.get("minutes"):
                ours = ride(rid, i, j, m, d)["minutes"]
                if ours > 0.5:
                    out[key] = min(3.0, max(0.33, float(r["minutes"]) / ours))
    return out


TRAFFIC_BUDGET_S = 1.6


def traffic_start(jobs: dict) -> dict:
    """Ask Google about every bus leg at once (in the background, alongside the ETA Calculator).
    Returns {future: key}; the drive follows the bus: board stop, three stops on the way, alight stop."""
    if not TRAFFIC.on:
        return {}
    futs = {}
    for key, (rid, i, j, _m) in jobs.items():
        idx = sorted({i, i + (j - i) // 4, i + (j - i) // 2, i + 3 * (j - i) // 4, j})
        pts = [p for p in (TRAVEL.point(rid, x) for x in idx) if p]
        if len(pts) >= 2:
            futs[TRAFFIC_POOL.submit(TRAFFIC.factor, pts)] = key
    return futs


def traffic_collect(futs: dict) -> dict:
    """{key: live over usual} for the legs Google answered in time."""
    if not futs:
        return {}
    done, _ = _wait(futs, timeout=TRAFFIC_BUDGET_S - ETA_BUDGET_S)   # started alongside the ETA calls, so most of its time is gone
    return {futs[f]: f.result() for f in done if f.result()}


def mark_traffic(o: dict, traffic: dict) -> None:
    """Note on each bus leg (and the trip) how live traffic changed its time."""
    keys = o.get("_bus_keys") if o.get("_metro") else o.get("_key")
    legs = [l for l in o["legs"] if l.get("mode", "bus") == "bus"]
    usual = now = 0.0
    for leg, k in zip(legs, keys or []):
        f = traffic.get(tuple(k))
        if f:
            leg["traffic"] = round(f, 2)
            now += leg["minutes"]; usual += leg["minutes"] / f
    if usual:
        o["traffic_pct"] = round((now / usual - 1) * 100)
        o["traffic_min"] = round(now - usual)


def leg_jobs(opts: list[dict]) -> dict:
    jobs = {}
    for o in opts:
        keys = o["_bus_keys"] if o.get("_metro") else o["_key"]
        legs = [l for l in o["legs"] if l.get("mode", "bus") == "bus"]
        for leg, k in zip(legs, keys):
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


# ---------------------------------------------------------------- bus and metro together
# A trip can use the metro: walk to a station and ride (changing lines as needed), or take a bus to
# a station when none is a walk away, and the same at the other end. Station times come from the
# DMRC timetable (waits from trains per hour), crowding from DMRC's hourly gate counts.
METRO_WALK_KM = 1.2         # stations this close (straight line) are walked to
METRO_FEED_KM = 6.0         # further than that, a direct bus to a station this close
METRO_FAR_WALK_KM = 3.0     # no station that close and no bus to one: walk to one up to this far
STATION_IN, STATION_OUT = 3, 2     # minutes from the street to the platform, and back out


def station_place(st: dict) -> tuple:
    return ("@", st["lat"], st["lon"], f"{st['name']} metro station")


def _metro_shape(ml: dict) -> dict:
    """The drawn path of a metro leg, cut at its stations (from the line's own path when it has one)."""
    ids = ml["ids"]
    for svc in METRO.lines[ml["line"]]["services"]:
        seq = svc["stops"]
        for k in range(len(seq) - len(ids) + 1):
            if seq[k:k + len(ids)] == ids:
                return dict(segments=_metro_segments(svc.get("path"), ids), stops=ml["points"], approx=False)
    return dict(segments=_metro_segments(None, ids), stops=ml["points"], approx=True)


def _metro_leg(ml: dict) -> dict:
    lv = (ml["level"] or "").capitalize() or None
    return dict(mode="metro", route=dict(number=ml["line_name"], line=ml["line"], color=ml["color"]),
                line=ml["line"], line_name=ml["line_name"], color=ml["color"], towards=ml["towards"],
                board=ml["board"], alight=ml["alight"], board_key=ml["board_key"], alight_key=ml["alight_key"],
                stops=ml["stops"], depart=fmt(ml["depart"]), arrive=fmt(ml["arrive"]), minutes=round(ml["minutes"]),
                crowd=ml["crowd"], level=lv, seat_chance=ml["seat"], per_train=ml["per_train"], full=ml["full"],
                profile=ml["profile"], stop_names=ml["stop_names"], wait=round(ml["wait"]), every=ml["every"],
                km=ml["km"], fare=None, time_source="timetable", shape=_metro_shape(ml), misplaced=[], late=ml.get("late"),
                **({"walk_before": ml["walk_before"][0], "walk_before_m": ml["walk_before"][1], "walk_station": True}
                   if ml.get("walk_before") else {}))


def _bus_to(a, b, minute: float, d: int, eta: dict | None):
    """The quickest direct bus from a to b leaving at `minute` (an evaluated option), or None."""
    cands = [o for o in candidate_options(a, b) if len(o) == 1]
    cands = [o for o in cands if is_reliable(o)] or cands
    best = None
    for o in cands[:12]:
        e = evaluate(o, minute, d, a, b, eta=eta)
        if all(l["km"] is None or l["km"] >= 0.1 for l in e["legs"]) and (best is None or e["minutes"] < best["minutes"]):
            best = e | {"_key": o}
    return best


def _assemble(minute: float, d: int, parts: list, walk0: tuple, walk1: tuple) -> dict:
    """One trip from its parts: ('bus', option) and ('metro', trip) in order, plus the walks at each end."""
    legs, fare, km, waits, sources, bus_keys = [], 0.0, 0.0, 0, set(), []
    metro_fare_done = False
    gap = None                               # walking between a bus and the metro: (minutes, metres)
    for kind, x in parts:
        if kind == "bus":
            for n, l in enumerate(x["legs"]):
                l = dict(l, mode="bus")
                if n == 0 and legs:             # off the metro, out of the station, to this bus
                    l["walk_before"], l["walk_before_m"] = x["walk_start"] + STATION_OUT, x["walk_start_m"]
                legs.append(l)
            gap = (x["walk_end"] + STATION_IN, x["walk_end_m"])
            fare += x["fare"] or 0
            km += x["km"] or 0
            waits += x["wait"] or 0
            sources.add(x["time_source"])
            bus_keys += list(x["_key"])
        else:
            mlegs = [_metro_leg(ml) for ml in x["legs"]]
            if mlegs and legs and gap:              # off the bus, into the station
                mlegs[0]["walk_before"], mlegs[0]["walk_before_m"] = gap
            if mlegs and not metro_fare_done:
                mlegs[0]["fare"] = x["fare"]
                fare += x["fare"]
                metro_fare_done = True
            legs += mlegs
            km += x["km"]
            waits += sum(l["wait"] for l in mlegs)
    known = [l["crowd"] for l in legs if l.get("crowd") is not None]
    crowd = max(known) if known else 0
    arrive = m2s(legs[-1]["arrive"]) + walk1[0]
    arrive = arrive if arrive >= minute - 60 else arrive + 1440
    bus_src = {s for s in sources}
    return dict(legs=legs, transfers=len(legs) - 1, minutes=int(round(arrive - minute)), depart=fmt(minute),
                arrive=fmt(arrive), crowd=crowd, peak=crowd, level=level(crowd),
                seat_chance=legs[0].get("seat_chance") if legs[0].get("seat_chance") is not None else 50,
                stops=sum(l["stops"] for l in legs), km=round(km, 1), fare=round(fare, 2), wait=waits,
                ride=sum(l["minutes"] for l in legs), walk_start=walk0[0], walk_start_m=walk0[1],
                walk_end=walk1[0], walk_end_m=walk1[1], confidence="high",
                time_source=("feeder" if "feeder" in bus_src else "eta" if bus_src == {"eta"} else "eta+gps" if "eta" in bus_src else "trips" if bus_src else "timetable"),
                modes=sorted({l["mode"] for l in legs}), _metro=True, _bus_keys=bus_keys)


def metro_options(a, b, minute: float, d: int, eta: dict | None = None, feeder: str | None = None,
                  walk_km: float = METRO_WALK_KM) -> list[dict]:
    """Trips that use the metro between a and b (stops or places), best few. feeder: a planned feeder route
    (preview only) that may take you to its station first."""
    if not METRO.on:
        return []
    ca, cb = coords(a), coords(b)
    if ca is None or cb is None:
        return []
    hop = float(_hav_km(*ca, *cb))
    on_foot = hop * WALK_MIN_PER_KM if hop < 3 else float("inf")      # a short hop: walking the whole way
    walk = lambda km, at=ca: reach(km, at)["minutes"]
    near_a = METRO.near(*ca, walk_km, 3)
    near_b = METRO.near(*cb, walk_km, 3)
    # a place that is a station (within 150 m): that is where the rider means to board or get off, not a neighbour a walk away
    near_a = near_a[:1] if near_a and near_a[0][1] <= 0.15 else near_a
    near_b = near_b[:1] if near_b and near_b[0][1] <= 0.15 else near_b
    out = []

    def metro_from(sa, sb, t0):
        """Every sensible way between two stations: the quickest and its real alternatives."""
        return METRO.trips(sa["id"], sb["id"], t0 + STATION_IN, d)

    # walk - metro - walk
    for sa, ka in near_a:
        for sb, kb in near_b:
            if sa["id"] == sb["id"]:
                continue
            w0 = walk(ka)
            for t in metro_from(sa, sb, minute + w0):
                w1 = walk(kb) + STATION_OUT
                out.append(_assemble(minute, d, [("metro", t)], (w0 + STATION_IN, int(round(ka * 1000, -1))),
                                     (w1, int(round(kb * 1000, -1)))))
    # a bus to the station when none is a walk away, and from the station at the other end
    feed_a = [] if near_a else [(sa, bus) for sa, _ in METRO.near(*ca, METRO_FEED_KM, 4)
                                if (bus := _bus_to(a, station_place(sa), minute, d, eta))]
    feed_a = sorted(feed_a, key=lambda x: x[1]["minutes"])[:3]
    fl = FEEDER_RUN.leg(feeder, ca, minute, WALK_MIN_PER_KM, fmt) if feeder else None
    if fl and fl[0] in METRO.stations:
        feed_a = [(METRO.stations[fl[0]], fl[1])] + feed_a
    far_b = [] if near_b else METRO.near(*cb, METRO_FEED_KM, 4)
    starts = [("walk", sa, ka) for sa, ka in near_a[:2]] + [("bus", sa, bus) for sa, bus in feed_a]
    ends = [("walk", sb, kb) for sb, kb in near_b[:2]] + [("bus", sb, kb) for sb, kb in far_b]
    fe = FEEDER_RUN.nearest(feeder, cb, "out") if feeder else None          # a feeder out of a station to the far end
    if fe and fe[0]["station_id"] in METRO.stations:
        ends.append(("feeder", METRO.stations[fe[0]["station_id"]], fe[0]["id"]))
    for kind_a, sa, xa in starts:
        if kind_a == "walk":
            if kind_a == "walk" and all(k == "walk" for k, _, _ in ends):
                continue                                   # done above
            t0 = minute + walk(xa)
            first, w0 = [], (walk(xa) + STATION_IN, int(round(xa * 1000, -1)))
        else:
            t0 = m2s(xa["arrive"]) + (1440 if m2s(xa["arrive"]) < minute - 60 else 0)
            first, w0 = [("bus", xa)], (xa["walk_start"], xa["walk_start_m"])
        for kind_b, sb, xb in ends:
            if sb["id"] == sa["id"] or (kind_a == "walk" and kind_b == "walk"):
                continue
            for t in metro_from(sa, sb, t0)[:2]:          # with a bus on the end, the best two ways are plenty
                if kind_b == "walk":
                    out.append(_assemble(minute, d, first + [("metro", t)], w0, (walk(xb) + STATION_OUT, int(round(xb * 1000, -1)))))
                elif kind_b == "feeder":
                    fo = FEEDER_RUN.leg_from(xb, cb, t["arrive"] + STATION_OUT, WALK_MIN_PER_KM, fmt)
                    if fo:
                        out.append(_assemble(minute, d, first + [("metro", t), ("bus", fo[1])], w0, (fo[1]["walk_end"], fo[1]["walk_end_m"])))
                else:
                    bus = _bus_to(station_place(sb), b, t["arrive"] + STATION_OUT, d, eta)
                    if bus:
                        out.append(_assemble(minute, d, first + [("metro", t), ("bus", bus)], w0, (bus["walk_end"], bus["walk_end_m"])))
    # nothing reaches the far end: take the metro as far as it goes and say how far is left
    if not out and near_a and far_b:
        sa, ka = near_a[0]
        sb, kb = far_b[0]
        t = (metro_from(sa, sb, minute + walk(ka)) or [None])[0] if sa["id"] != sb["id"] else None
        if t:
            # the last stretch has no bus, so it's timed the way the rider gets around (an auto when it's far)
            o = _assemble(minute, d, [("metro", t)], (walk(ka) + STATION_IN, int(round(ka * 1000, -1))),
                          (STATION_OUT + walk(kb, cb), int(round(kb * 1000, -1))))
            o["end_gap_km"] = round(kb, 1)
            out.append(o)
    # keep the quickest of each way (same lines, changing at the same stations), and those close to the best
    lines_of = lambda o: tuple(l["route"]["number"] for l in o["legs"] if l["mode"] == "metro" or l["route"].get("feeder"))   # a feeder is its own way
    have = {lines_of(o) for o in out}
    best = {}
    for o in out:
        ml = [l for l in o["legs"] if l["mode"] == "metro"]
        sig = lines_of(o)
        # a change just to ride one stop at either end, when the same way without that hop is on the list,
        # isn't another way: it's the same way the long way round
        # (only when that hop is the trip's very end: one stop on to a feeder's station is the way there)
        if len(ml) > 1 and ((ml[0]["stops"] <= 1 and sig[0] == ml[0]["route"]["number"] and sig[1:] in have)
                            or (ml[-1]["stops"] <= 1 and sig[-1] == ml[-1]["route"]["number"] and sig[:-1] in have)):
            continue
        # the same lines in the same order is one way, whichever station you walk to or change at
        if sig not in best or o["minutes"] < best[sig]["minutes"]:
            best[sig] = o
    ranked = sorted(best.values(), key=lambda o: o["minutes"])
    for o in ranked:                         # a leg we can't say how full it is: say so, don't call it calm
        if any(l["mode"] == "metro" and l.get("crowd") is None for l in o["legs"]):
            o["confidence"] = "low"
    ranked = [o for o in ranked if o["minutes"] < on_foot]            # never a ride slower than walking there
    if not ranked and walk_km < METRO_FAR_WALK_KM:                    # nothing: walk further to a station
        return metro_options(a, b, minute, d, eta, feeder, METRO_FAR_WALK_KM)
    return [o for o in ranked if o["minutes"] <= ranked[0]["minutes"] + 40][:5] if ranked else []


def metro_service(a, b, minute: float, d: int, mixed: list):
    """No metro trip at a night hour: when does the metro start, if there is a trip once it does (probed every 15 minutes, 4:30 to 7:00)?
    The metro's public timetable gives the hours of each stretch; this asks the planner itself, so it is for this very trip."""
    if mixed or not (minute < 420 or minute >= 1320):
        return None
    for m in range(270, 421, 15):
        if metro_options(a, b, m, d):
            return dict(closed=True, opens=fmt(m))
    return None


@app.get("/api/plan")
def plan(origin: str = Query(..., alias="from"), dest: str = Query(..., alias="to"),
         time: str | None = None, day: str | None = None, prefer: str = "balanced",
         start: str | None = None, mode: str = "bus", feeder: str | None = None, reach_by: str | None = Query(None, alias="reach"),
         me: str | None = None):
    """from/to: a stop key or a place ("@lat,lon~Name"). start: from a place, use this stop.
    feeder: preview only, a planned feeder route the metro trips may start with (data/feeder_plan.json).
    mode: "bus" (buses only, the default) or "metro" (trips that use the metro, with buses to and from it).
    counts says how many trips each mode has, for the switch."""
    mode = "metro" if mode == "metro" else "bus"
    a, b = find_place(origin, need_stops=False), find_place(dest, need_stops=False)
    place_a = a
    if is_place(a) and start:
        k = find_stop(start)
        if k in TRAVEL.pts and k in STOP_ROUTES:
            a = a[:4] + (k,)
    # a stop chosen as the start while the rider is somewhere else (me: their location, rounded): the trip
    # starts where they are and goes to that stop first, timed the way they'd get there (reach)
    mm = re.fullmatch(r"(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)", me or "")
    if mm and not is_place(a) and a in TRAVEL.pts and a in STOP_ROUTES:
        la, lo = float(mm[1]), float(mm[2])
        if DELHI_BOX[0] <= la <= DELHI_BOX[1] and DELHI_BOX[2] <= lo <= DELHI_BOX[3] and _hav_km(la, lo, *TRAVEL.pts[a]) > WALK_KM:
            a = find_place(f"@{la:.4f},{lo:.4f}~Your location", need_stops=False)[:4] + (a,)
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
    REACH.set((reach_by if reach_by in REACH_HOW else None, d, minute))
    near = walk_km(a, b)
    if near is not None and near <= 0.4:
        return dict(origin=place_name(a), destination=place_name(b), options=[], day=day,
                    depart=fmt(minute), walk_m=round(near * 1000, -1),
                    message=f"These stops are about {round(near * 1000, -1):.0f} m apart. It's quicker to walk.")
    cands = candidate_options(a, b)
    mixed = metro_options(a, b, minute, d, feeder=feeder)
    if not cands and not mixed:
        return dict(origin=place_name(a), destination=place_name(b), options=[], day=day,
                    depart=fmt(minute),
                    message="No direct or one-change bus journey found in the ticket data.")
    # Routes with under 600 e-tickets, and rings whose stop order is unclear, can give absurd
    # times (a 10 km ride shown as 1 stop). Use them only when nothing better exists.
    solid = [o for o in cands if is_reliable(o)]
    hidden_low_data = len({r for o in cands if not is_reliable(o) for r, _, _ in o}) if solid else 0
    only_low_data = bool(cands) and not solid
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
    if not opts and not mixed:
        return dict(origin=place_name(a), destination=place_name(b), options=[], day=day, depart=fmt(minute),
                    mode=mode, counts=dict(bus=0, metro=0), by_mode=dict(bus=[], metro=[]),
                    service=dict(metro=metro_service(a, b, minute, d, mixed)),
                    message="No bus or metro trip found between these places.")
    # both lists are timed and returned together, so the app can slide between bus and metro without asking again
    jobs = leg_jobs(opts + mixed)
    tfuts = traffic_start(jobs) if is_now(minute, d) else {}     # live traffic: only for trips leaving now
    rjobs = reach_live_start(opts + mixed, a, b, minute, d)     # Google drive times, asked while the ETA calls run
    late = []
    ratios = eta_ratios(jobs, d, late)
    # Leaving now: the ETA Calculator's ride time, scaled by how much slower or faster Google says the road
    # is than usual for this hour. (Legs the ETA Calculator didn't answer keep their GPS time as it is.)
    traffic = {k: f for k, f in traffic_collect(tfuts).items() if k in ratios}
    ratios_now = {k: v * traffic.get(k, 1.0) for k, v in ratios.items()}
    if ratios_now and mixed:              # bus legs to and from the metro too
        mixed = metro_options(a, b, minute, d, eta=ratios_now, feeder=feeder)
    if ratios_now:                        # the trips shown, timed with the ETA Calculator's ride times
        opts = [evaluate(o["_key"], minute, d, a, b, live_eta=(lives[o["_key"]] or {}).get("eta"), eta=ratios_now)
                | {"_key": o["_key"]} for o in opts]
    for o in opts + mixed:
        mark_traffic(o, traffic)
        if starts is not None:            # and the nearby-stop list agrees with the cards
            shown = {o["legs"][0]["board_key"] for o in opts}
            starts = place_starts(place_a, opts + [o for o in pool if o["legs"][0]["board_key"] not in shown])

    def rank(lst):
        """Score, tag and sort one list (bus or metro) on its own."""
        if not lst:
            return None
        for o in lst:
            # routes with few e-tickets look emptier than they are: never let them win on comfort.
            # A change of metro line is easier than a change of bus (same station, trains every few minutes)
            changes = 15 * o["transfers"] if not o.get("_metro") else 8 * o["transfers"]
            o["score"] = (o["minutes"] * (1 + 0.6 * o["crowd"] / 100) + changes
                          + (25 if o["confidence"] == "low" else 0))
        reliable = [o for o in lst if o["confidence"] == "high"] or lst
        fastest = min(lst, key=lambda o: o["minutes"])
        calmest = min(reliable, key=lambda o: (o["crowd"], o["minutes"]))
        best = min(lst, key=lambda o: o["score"])
        cost = lambda o: (o["fare"] if o["fare"] is not None else 1e9, o["minutes"])
        cheapest = min(reliable, key=cost)
        if cheapest["fare"] is None or (best["fare"] is not None and cheapest["fare"] >= best["fare"]):
            cheapest = None                      # only worth a tag when it saves money over the recommended trip
        for o in lst:
            o["tags"] = [t for t, x in (("Best overall", best), ("Fastest", fastest), ("Least crowded", calmest),
                                        ("Cheapest", cheapest)) if x is o]
        key = {"fastest": lambda o: o["minutes"], "comfort": lambda o: (o["crowd"], o["minutes"]),
               "cheapest": cost}.get(prefer, lambda o: o["score"])
        lst.sort(key=key)
        return best

    best_bus, best_metro = rank(opts), rank(mixed)
    # When should you leave? Re-evaluate the recommended bus trip across nearby departures.
    times = []
    for off in (range(-60, 121, 30) if best_bus else ()):
        m2 = minute + off
        if 300 <= m2 % 1440 <= 1380:
            e = evaluate(best_bus["_key"], m2, d, a, b, eta=ratios)
            times.append(dict(depart=fmt(m2), offset=off, crowd=e["crowd"], minutes=e["minutes"], level=e["level"]))
    better = min(times, key=lambda x: (x["crowd"], abs(x["offset"]))) if times else None
    tip = None
    if better and better["offset"] != 0 and best_bus["crowd"] >= 30 and best_bus["crowd"] - better["crowd"] >= 12:
        drop = round(100 * (best_bus["crowd"] - better["crowd"]) / max(best_bus["crowd"], 1))
        when = "earlier" if better["offset"] < 0 else "later"
        tip = dict(depart=better["depart"], crowd=better["crowd"], drop_pct=drop,
                   offset=better["offset"],
                   text=f"Leave {abs(better['offset'])} minutes {when}, at {ampm(m2s(better['depart']))}, and the bus is about {drop}% less crowded.")

    def summary(best, lst):
        """What the Bus | Metro switch shows: the recommended trip's time, fare and crowding."""
        if not best:
            return None
        return dict(minutes=best["minutes"], fastest=min(o["minutes"] for o in lst), fare=best["fare"],
                    crowd=best["crowd"], level=best["level"], transfers=best["transfers"])

    compare = dict(bus=summary(best_bus, opts), metro=summary(best_metro, mixed))
    for o in opts + mixed:                # how each end is covered, for the app to say (same rule as the timing)
        o["reach_start"] = reach(o["walk_start_m"] / 1000, coords(a)) if o.get("walk_start_m") and is_place(a) else None
        o["reach_end"] = reach(o["walk_end_m"] / 1000, coords(b)) if o.get("walk_end_m") and is_place(b) else None
    reach_live_apply(opts + mixed, a, b, rjobs)
    for o in mixed:
        for leg in o["legs"]:
            if leg["mode"] == "bus" and "shape" not in leg:
                k = next((k for k in o["_bus_keys"] if ROUTES[k[0]]["stops"][k[1]] == leg["board_key"]), None)
                leg["shape"] = TRAVEL.shape(*k) if k else dict(segments=[], stops=[])
        for k in ("_metro", "_bus_keys", "score", "_key"):
            o.pop(k, None)
    for o in opts:
        for leg, (rid, i, j) in zip(o["legs"], o["_key"]):
            leg["shape"] = TRAVEL.shape(rid, i, j)        # for the map
        if live_now:
            o["live"] = lives[o["_key"]]                # None: no bus seen coming yet
        o["leg_keys"] = ";".join(f"{rid},{i},{j}" for rid, i, j in o["_key"])
        o.pop("_key", None)
        o.pop("score", None)
    by_mode = dict(bus=opts, metro=mixed)
    return dict(origin=place_name(a), destination=place_name(b), depart=fmt(minute), day=day,
                eta_pending=sum(late), reach=reach_by if reach_by in REACH_HOW else None,               # ETA answers still on their way: the app asks again shortly
                origin_point=[a[1], a[2]] if is_place(a) else None,
                destination_point=[b[1], b[2]] if is_place(b) else None,
                origin_at=list(coords(a) or []) or None, destination_at=list(coords(b) or []) or None,
                starts=starts, best_start=(best_bus["legs"][0]["board_key"] if is_place(a) and best_bus else None),
                start=a[4] if is_place(a) and len(a) > 4 else None,
                mode=mode, options=by_mode[mode], by_mode=by_mode, counts=dict(bus=len(opts), metro=len(mixed)),
                service=dict(metro=metro_service(a, b, minute, d, mixed)),
                metro_walk_m=(round(near * 1000, -1) if not mixed and near is not None and near < 3 else None),   # walking beats the metro
                compare=compare, departure_curve=times, tip=tip, traffic=bool(traffic),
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


# ---------------------------------------------------------------- metro
def _metro_on():
    if not METRO.on:
        raise HTTPException(503, "Metro data is not loaded")


def _metro_line_now(key: str, minute: int, d: int) -> dict:
    ln = METRO.lines[key]
    worst = None
    for s in ln["main"]:
        seq = s["stops"]
        for k in range(len(seq) - 1):
            c = METRO.crowd(key, seq[k], seq[k + 1], minute, d)
            if c and c["index"] is not None and (worst is None or c["index"] > worst["index"]):
                worst = dict(c, a=METRO.stations[seq[k]]["name"], b=METRO.stations[seq[k + 1]]["name"])
    ends = sorted({(METRO.stations[s["stops"][0]]["name"], METRO.stations[s["stops"][-1]]["name"]) for s in ln["main"]})
    n_st = len({i for s in ln["main"] for i in s["stops"]})
    return dict(key=key, name=ln["name"], color=ln["color"], coaches=ln["coaches"], stations=n_st,
                ends=[list(e) for e in ends], crowding=ln["crowding"],
                crowd=worst["index"] if worst else None, level=worst["level"] if worst else None,
                busiest=dict(a=worst["a"], b=worst["b"], per_train=worst["per_train"], full=worst["full"]) if worst else None)


@app.get("/api/metro/lines")
def metro_lines(time: str | None = None, day: str | None = None):
    _metro_on()
    d = DAY.get(day or default_day(), 0)
    minute = parse_time(time)
    order = ["RED", "YELLOW", "BLUE", "GREEN", "VIOLET", "PINK", "MAGENTA", "GRAY", "AIRPORT", "AQUA", "RAPID"]
    keys = sorted(METRO.lines, key=lambda k: order.index(k) if k in order else 99)
    return [_metro_line_now(k, minute, d) for k in keys]


@app.get("/api/metro/pulse")
def metro_pulse(time: str | None = None, day: str | None = None):
    """The home page's crowd card for the metro: the network index now and through the day, and the
    lines busiest and calmest right now."""
    _metro_on()
    d = DAY.get(day or default_day(), 0)
    minute = parse_time(time)
    slot = (minute // 30) % 48
    curve = METRO.network_curve(d)
    lines = [x for x in metro_lines(time, day) if x["crowd"] is not None]
    now = curve[slot]
    return dict(slot=fmt(slot * 30), day=day or default_day(), network_index=now,
                change=round(now - curve[(slot - 1) % 48], 1), level=level(now), curve=curve,
                peak_time=fmt(int(np.argmax(curve)) * 30),
                busiest=sorted(lines, key=lambda x: -x["crowd"])[:4], calmest=sorted(lines, key=lambda x: x["crowd"])[:4])


@app.get("/api/metro/line/{key}")
def metro_line(key: str, time: str | None = None, day: str | None = None):
    _metro_on()
    key = key.upper()
    if key not in METRO.lines:
        raise HTTPException(404, "Unknown metro line")
    d = DAY.get(day or default_day(), 0)
    minute = parse_time(time)
    head = _metro_line_now(key, minute, d)
    dirs = []
    for s in METRO.lines[key]["main"]:
        seq = s["stops"]
        stretch = [METRO.crowd(key, seq[k], seq[k + 1], minute, d) for k in range(len(seq) - 1)]
        by_slot = [[(METRO.crowd(key, seq[k], seq[k + 1], m, d) or {}).get("index") for k in range(len(seq) - 1)]
                   for m in range(300, 1380, 30)]
        dirs.append(dict(towards=METRO.stations[seq[-1]]["name"], origin=METRO.stations[seq[0]]["name"],
                         stops=[METRO.brief(METRO.stations[i]) for i in seq],
                         shape=dict(segments=_metro_segments(s.get("path"), seq), stops=[[METRO.stations[i]["lat"], METRO.stations[i]["lon"]] for i in seq]),
                         segments=[(c or {}).get("index") for c in stretch],
                         per_train=[(c or {}).get("per_train") for c in stretch],
                         segments_by_slot=by_slot))
    curve = METRO.day_curve(key, d)
    active = [c for c in curve if c.get("index") is not None and 360 <= c["minute"] <= 1350]
    best = min(active, key=lambda c: c["index"]) if active else None
    worst = max(active, key=lambda c: c["index"]) if active else None
    h = int(minute // 60) % 24
    trains_now = max((e["trains"][h] for (l, a, b), e in METRO.edges.items() if l == key), default=0)
    return dict(line=head, directions=dirs, hourly=[c.get("index") for c in curve], slot=fmt(minute),
                best_time=fmt(best["minute"]) if best else None, best_crowd=best["index"] if best else None,
                worst_time=fmt(worst["minute"]) if worst else None, worst_crowd=worst["index"] if worst else None,
                trains_per_hour=int(trains_now), every=round(60 / trains_now, 1) if trains_now else None)


def _metro_segments(path, seq):
    """Cut a line's drawn path into one piece per stretch between stations."""
    pts = [(METRO.stations[i]["lat"], METRO.stations[i]["lon"]) for i in seq]
    if not path or len(path) < 2:
        return [[list(pts[k]), list(pts[k + 1])] for k in range(len(pts) - 1)]
    P = np.array(path)
    cut = [int(np.argmin(((P - np.array(p)) ** 2).sum(1))) for p in pts]
    for k in range(1, len(cut)):                     # keep cuts in order along the path
        cut[k] = max(cut[k], cut[k - 1])
    out = []
    for k in range(len(pts) - 1):
        a, b = cut[k], cut[k + 1]
        seg = [list(pts[k])] + [list(map(float, x)) for x in P[a + 1:b]] + [list(pts[k + 1])]
        out.append(seg)
    return out


@app.get("/api/metro/stations")
def metro_stations(q: str = "", limit: int = 8, lat: float | None = None, lon: float | None = None):
    _metro_on()
    limit = max(1, min(limit, 50))
    if q.strip():
        return METRO.search(q, limit)
    if lat is not None and lon is not None:         # no text: the stations around a point
        return [METRO.brief(s) for s, _ in METRO.near(lat, lon, 10, limit)]
    top = sorted(METRO.stations.values(), key=lambda s: -s["volume"])[:limit]
    return [METRO.brief(s) for s in top]


@app.get("/api/metro/station/{key}")
def metro_station(key: str, time: str | None = None, day: str | None = None):
    _metro_on()
    s = METRO.station(key)
    if not s:
        raise HTTPException(404, "Unknown metro station")
    d = DAY.get(day or default_day(), 0)
    dk = ("wk", "sat", "sun")[d]
    minute = parse_time(time)
    ent, ext = s.get("entries", {}).get(dk), s.get("exits", {}).get(dk)
    trains = []
    for (line, a, b), e in METRO.edges.items():
        if a == s["id"]:
            c = METRO.crowd(line, a, b, minute, d)
            ln = METRO.lines[line]
            trains.append(dict(line=line, line_name=ln["name"], color=ln["color"], towards=METRO._towards(line, a, b),
                               next=METRO.stations[b]["name"], crowd=(c or {}).get("index"), level=(c or {}).get("level"),
                               per_train=(c or {}).get("per_train"), full=(c or {}).get("full"), seat=(c or {}).get("seat"),
                               every=round(60 / c["trains"], 1) if c and c.get("trains") else None))
    trains.sort(key=lambda t: (t["line_name"], t["towards"]))
    near_bus = []
    km = _hav_km(s["lat"], s["lon"], _PT_ARR[:, 0], _PT_ARR[:, 1])
    for i in np.argsort(km)[:12]:
        if km[i] > 0.5:
            break
        k = _PT_KEYS[i]
        if STOPS[k]["name"] not in {x["name"] for x in near_bus}:
            near_bus.append(dict(key=k, name=STOPS[k]["name"], walk_m=int(round(km[i] * 1000, -1)),
                                 routes=len({r for r, _ in STOP_ROUTES.get(k, [])})))
    hour = lambda arr: max(range(24), key=lambda h: arr[h]) if arr else None
    return dict(METRO.brief(s), entries=ent, exits=ext, slot=fmt(minute),
                busiest_entry_hour=hour(ent), busiest_exit_hour=hour(ext),
                daily=(sum(ent) if ent else None), trains=trains, bus_stops=near_bus[:6],
                crowding=any(METRO.lines[l]["crowding"] for l in s["lines"]))


@app.get("/api/metro/board/{key}")
def metro_board(key: str):
    """Next trains at a station by direction, from the DMRC timetable (there is no live train feed), with the first train's run."""
    _metro_on()
    s = METRO.station(key)
    if not s:
        raise HTTPException(404, "Unknown metro station")
    now = datetime.now(IST)
    minute = now.hour * 60 + now.minute + now.second / 60
    return dict(station=s["name"], weekday=now.weekday() < 5, trains=METRO.board(s["id"], minute, lambda m: ampm(int(m))))


@app.get("/api/metro/trip")
def metro_trip(origin: str = Query(..., alias="from"), dest: str = Query(..., alias="to"),
               time: str | None = None, day: str | None = None):
    _metro_on()
    a, b = METRO.station(origin), METRO.station(dest)
    if not a or not b:
        raise HTTPException(404, "Unknown metro station")
    d = DAY.get(day or default_day(), 0)
    minute = parse_time(time)
    t = METRO.trip(a["id"], b["id"], minute, d)
    if not t:
        raise HTTPException(404, "No metro trip between these stations")
    return t


# ---------------------------------------------------------------- feeder bus plan (Problem 4)
_fp = ROOT / "data" / "feeder_plan.json"
FEEDER = json.loads(_fp.read_text()) if _fp.exists() else None


@app.get("/api/feeder")
def feeder_plan():
    """The feeder bus plan: rules, summary, stations considered, every route with its checks."""
    if not FEEDER:
        raise HTTPException(503, "The feeder plan is not built")
    return FEEDER


@app.get("/api/feeder/preview")
def feeder_preview(route: str, time: str | None = None):
    """Preview only: a stop on a planned feeder route whose next bus (on the plan's timetable) is about
    5 minutes away, with the ride to the station and the line to draw. Nothing here is running yet."""
    minute = parse_time(time)
    if time is None or is_now(minute, DAY[default_day()]):
        _n = datetime.now(IST); minute = _n.hour * 60 + _n.minute
    p = FEEDER_RUN.preview(route, minute, stations=[(s["lat"], s["lon"]) for s in METRO.stations.values()], walk_km=METRO_WALK_KM)
    if not p:
        raise HTTPException(404, "No such feeder route")
    far = FEEDER_RUN.far_out([(s["lat"], s["lon"]) for s in METRO.stations.values()], FEEDER_RUN.routes[route]["station_id"])
    return p | {"now": fmt(minute), "to": far}          # to: where the example trip goes, a stop only another feeder reaches


@app.get("/api/feeder/near")
def feeder_near(lat: float, lon: float, time: str | None = None, at: float | None = None):
    """Preview only: feeder routes near a point and where their buses would be now on the plan's timetable
    (these buses don't run yet). The point is used for this answer only."""
    if not (28.2 <= lat <= 29.0 and 76.7 <= lon <= 77.6):
        raise HTTPException(400, "That point is outside Delhi")
    minute = parse_time(time)
    if time is None or is_now(minute, DAY[default_day()]):
        _n = datetime.now(IST); minute = _n.hour * 60 + _n.minute + _n.second / 60
    if at is not None and 0 <= at < 1440:            # a chosen moment to the second (the "weekday morning" view)
        minute = at
    hours = FEEDER_RUN.plan["rules"]["service_hours"] if FEEDER_RUN.plan else [6, 22]
    return dict(now=fmt(minute), running=hours[0] * 60 <= minute < hours[1] * 60, hours=hours,
                routes=FEEDER_RUN.near((lat, lon), minute))


@app.get("/api/feeder/gtfs")
def feeder_gtfs():
    """The plan as a GTFS feed (frequency-based), ready for any GTFS tool or journey planner."""
    z = ROOT / "data" / "feeder_gtfs.zip"
    if not z.exists():
        raise HTTPException(503, "The feeder plan is not built")
    return FileResponse(z, media_type="application/zip", filename="seat-signal-feeder-gtfs.zip")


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


@app.get("/api/load.csv")
def load_csv(mode: str = "bus", id: str | None = None, day: str | None = None):
    """The load estimates as CSV (PS 5: an open format). Bus: one route (id). Metro: one line (id) or every line with crowding data."""
    if mode not in ("bus", "metro"):
        raise HTTPException(400, "mode must be bus or metro")
    day = normalize_day(day)
    if mode == "bus":
        if not id:
            raise HTTPException(400, "Give a route id, or use pipeline/export_load.py for every route.")
        if id not in ROUTES:
            raise HTTPException(404, "Unknown route")
        lines = ()
    else:
        _metro_on()
        keys = [id.upper()] if id else [k for k, l in METRO.lines.items() if l["crowding"]]
        if any(k not in METRO.lines or not METRO.lines[k]["crowding"] for k in keys):
            raise HTTPException(404, "Unknown metro line, or no crowding data for it")
        lines = [(k, len(METRO.lines[k]["main"])) for k in keys]
    it = LX.rows(mode, id, day, load=load_map, level=level, full=metro_full, lines=lines)
    name = f"seat-signal-load-{mode}-{(id or 'all').lower()}-{day}.csv"
    return StreamingResponse(LX.csv_lines(it), media_type="text/csv; charset=utf-8", headers={"Content-Disposition": f'attachment; filename="{name}"'})


_tp = ROOT / "data" / "top.json"                          # pipeline/build_top.py: the 100 busiest of each mode and day type
TOP = json.loads(_tp.read_text(encoding="utf-8")) if _tp.exists() else {}


@lru_cache(maxsize=8)
def _top_full(mode: str, day: str) -> list:
    _metro_on()
    lines = [(k, len(l["main"])) for k, l in METRO.lines.items() if l["crowding"]]
    return LX.top(mode, day, 100, load=load_map, level=level, full=metro_full, rids=list(ROUTES), lines=lines)


@app.get("/api/top")
def top_list(mode: str = "bus", day: str | None = None, n: int = 20):
    """The busiest stretches and times: one entry per bus route or metro line direction, busiest first (PS 5 deliverable)."""
    if mode not in ("bus", "metro"):
        raise HTTPException(400, "mode must be bus or metro")
    day = normalize_day(day)
    return (TOP.get(f"{mode}|{day}") or _top_full(mode, day))[: max(1, min(n, 100))]


def metro_full(key: str) -> int:
    """A train's full capacity on this line: coaches times the full load per coach."""
    cap = METRO.capacity
    return cap["coaches"].get(key, 6) * cap["full_per_coach"]


@app.get("/api/load")
def load_map(mode: str = "bus", id: str | None = None, day: str | None = None, dir: int = 0, time: str | None = None):
    """Load by stretch and half hour (5 am to 11 pm) for one bus route direction or metro line direction.
    index: Crowd Index 0-100. load: bus = e-ticket riders on that stretch in the half hour (average day,
    a sample of riders); metro = people per train."""
    if mode not in ("bus", "metro"):
        raise HTTPException(400, "mode must be bus or metro")
    d = DAY[normalize_day(day)]
    times = list(range(300, 1380, 30))
    now = max(0, min(len(times) - 1, (parse_time(time) - 300) // 30))
    base = dict(day=next(k for k, v in DAY.items() if v == d), times=times, now=now)
    if mode == "metro":
        _metro_on()
        key = (id or next(k for k, l in METRO.lines.items() if l["crowding"])).upper()
        if key not in METRO.lines:
            raise HTTPException(404, "Unknown metro line")
        ln = METRO.lines[key]
        dir = max(0, min(dir, len(ln["main"]) - 1))
        seq = ln["main"][dir]["stops"]
        cells = [[METRO.crowd(key, seq[k], seq[k + 1], m, d) or {} for k in range(len(seq) - 1)] for m in times]
        return dict(base, mode="metro", id=key, name=ln["name"], color=ln["color"], crowding=ln["crowding"], dir=dir,
                    directions=[METRO.stations[s["stops"][-1]]["name"] for s in ln["main"]], unit="people per train", capacity=metro_full(key),
                    stops=[METRO.stations[i]["name"] for i in seq], keys=[METRO.stations[i]["key"] for i in seq],
                    colors=[[METRO.lines[l]["color"] for l in METRO.stations[i]["lines"]] for i in seq],
                    shape=dict(segments=_metro_segments(ln["main"][dir].get("path"), seq),
                               stops=[[METRO.stations[i]["lat"], METRO.stations[i]["lon"]] for i in seq]),
                    index=[[c.get("index") for c in row] for row in cells],
                    load=[[c.get("per_train") for c in row] for row in cells],
                    trains=[[c.get("trains") for c in row] for row in cells])
    rid = id or max(ROUTES, key=lambda k: ROUTES[k]["tickets"])
    if rid not in ROUTES:
        raise HTTPException(404, "Unknown route")
    r = ROUTES[rid]
    sl = range(10, 46)
    buses = [OCC.buses_per_half_hour(rid, d, s, FREQ, SCHED) for s in sl]
    est = [[OCC.estimate(float(x), buses[n], SHARE) for x in r["load"][d, s]] for n, s in enumerate(sl)]
    pick = lambda k: [[e[k] if e else None for e in row] for row in est]
    return dict(base, mode="bus", id=rid, route=route_label(rid), tickets=r["tickets"], unit="e-ticket riders per half hour",
                stops=[STOPS[s]["name"] for s in r["stops"]], keys=list(r["stops"]), shape=TRAVEL.shape(rid, 0, len(r["stops"]) - 1),
                index=[[round(float(x)) for x in r["crowd"][d, s]] for s in sl],
                load=[[round(float(x), 1) for x in r["load"][d, s]] for s in sl],
                estimate=True, share=round(SHARE, 4), capacity=OCC.CAPACITY, buses=buses,      # est_* are assumptions: see docs/methods.md
                per_bus=pick("per_bus"), pct_capacity=pick("pct_capacity"), level_cap=pick("level_cap"),
                per_bus_low=pick("per_bus_low"), per_bus_high=pick("per_bus_high"))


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
                         stops_left=len(r["stops"]) - 1 - i, terminus=i == len(r["stops"]) - 1, _i=i))
        if not r["low_data"]:
            prof += col
            n += 1
    rows.sort(key=lambda x: (x["terminus"], -x["tickets"]))
    if LIVE.on and time is None:                  # the nearest live bus coming to this stop on each route, and about when it gets here
        _n = datetime.now(IST)
        _min, _d = _n.hour * 60 + _n.minute, 2 if _n.weekday() == 6 else 1 if _n.weekday() == 5 else 0
        for x in rows[:30]:
            if not x["terminus"] and (nb := live_next(x["id"], x["_i"], _min, _d)):
                x["live"] = dict(eta=max(0, nb["eta"] - nb["age"] // 60), away=nb["stops_away"], age=nb["age"])
    for x in rows:
        x.pop("_i")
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
    v["metro"] = dict(METRO.check, stations=len(METRO.stations), lines=len(METRO.lines)) if METRO.on else None
    return v


@app.get("/")
def index():
    return FileResponse(FRONTEND / "index.html")


@app.get("/feeder-service")
@app.get("/feeder-service/")
def feeder_site():
    """The metro feeder plan and its preview trip: the same app, opened on its own page."""
    return FileResponse(FRONTEND / "index.html")


app.mount("/", StaticFiles(directory=FRONTEND), name="static")
