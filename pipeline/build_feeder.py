"""Problem 4: metro feeder bus routes for 500 electric buses.

Inputs
  data/feeder_stations.json   stations ranked by need (pipeline/feeder_stations.py)
  work/osm/delhi_osm.json.gz  OpenStreetMap roads and buildings for Delhi (extracted from Geofabrik's
                              Northern Zone file)
  work/osm/boundaries.json    Delhi's boundary (OpenStreetMap)
  the app's bus data          stops of today's DEVi routes, bus speeds by area and hour (GPS, Oct 2026)

Output: data/feeder_plan.json, and a GTFS feed of the plan (data/feeder_gtfs.zip)

Rules from the brief, and how each is met
  * at most 7 km a route          a route is a path from the station along the road network of at
                                  most 7 km, and the same back (each way checked)
  * only roads wider than 6 m     every stretch must be over 6 m on its side of the road: OSM's width
    on each side                  tag where there is one, else lanes x 3.5 m, else the road type
                                  (a divided trunk, primary or secondary road: 2 lanes, 7 m a side)
  * traffic                       each stretch is timed at the speed buses really ran there, that
                                  hour (GPS, Oct 2026); fleet is sized for the slowest peak hour
  * demand from metro data        stations ranked by weekday entries and exits (DMRC gates); within
                                  a station, value is the homes a route brings within a short walk
  * charging                      each bus's battery is followed through the day (see CHARGING)
  * not where DEVi already runs   homes already within 500 m of a DEVi stop count for nothing
"""
from __future__ import annotations

import gzip
import io
import json
import math
import re
import sys
import zipfile
from collections import defaultdict
from pathlib import Path

import numpy as np
from scipy.sparse import csr_matrix
from scipy.sparse.csgraph import dijkstra
from scipy.spatial import cKDTree
from shapely.geometry import Point, Polygon

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
from backend import app as A                     # noqa: E402

FLEET = 500
MAX_KM = 7.0                  # each way
MIN_KM = 2.0                  # shorter than this, people walk
SIDE_M = 6.0                  # road must be wider than this on each side
LANE_M = 3.5
STOP_EVERY_M = 400
WALK_M = 400                  # a home is served if a feeder stop is this close
STATION_WALK_M = 800          # homes this close to the station walk there anyway
DEVI_M = 500                  # homes this close to a DEVi stop are already served
LAYOVER_MIN = 5               # at each end of a trip
HEADWAYS = (5, 6, 8, 10, 12, 15)    # minutes, peak; off-peak runs at twice the headway
PEAK = ((7, 11), (17, 21))    # hours
SERVICE = (6, 22)
TOP_STATIONS = 45
MAX_ROUTES_PER_STATION = 4
MIN_GAIN_PER_BUS = 25         # a new route must bring this many unserved buildings per bus; past
                              # that point buses do more good making existing routes more frequent
# CHARGING. A 9 m e-bus like DEVi's (PMI Regio / JBM Eco-Life 9): over 200 km a charge; we plan
# on 80% of 200 km usable. Energy about 0.9 kWh/km with air conditioning (assumption). Buses
# leave the depot full; off-peak, half a route's buses rest at the station terminal, where a
# 60 kW charger tops them up.
RANGE_KM, USABLE = 200.0, 0.8
KWH_PER_KM, CHARGER_KW = 0.9, 60.0

R_EARTH = 6371000.0
LAT0 = 28.62
KX = math.cos(math.radians(LAT0)) * math.pi / 180 * R_EARTH
KY = math.pi / 180 * R_EARTH
xy = lambda la, lo: np.column_stack([(np.asarray(lo) - 77.2) * KX, (np.asarray(la) - LAT0) * KY])


def num(v):
    if not v:
        return None
    m = re.match(r"\s*([\d.]+)", str(v).replace(",", "."))
    try:
        return float(m.group(1)) if m else None
    except ValueError:
        return None


def side_width(r):
    """(metres on each side, where that came from) for an OSM road."""
    oneway = r["ow"] in ("yes", "1", "-1", "true")
    w = num(r["width"])
    if w and 1.5 <= w <= 60:
        return (w if oneway else w / 2), "width tag"
    lanes = num(r["lanes"])
    if lanes and 1 <= lanes <= 12:
        per = lanes if oneway else lanes / 2
        return per * LANE_M, "lanes"
    hw = r["hw"].replace("_link", "")
    if hw in ("trunk", "primary", "secondary") and oneway:
        return 2 * LANE_M, "road type (divided road)"
    if hw in ("trunk", "primary"):
        return 2 * LANE_M, "road type"
    if hw == "secondary":
        return 1.5 * LANE_M, "road type"
    if hw == "tertiary":
        return (1.5 if oneway else 1.25) * LANE_M, "road type"
    return 1.0 * LANE_M, "road type"


def main():
    osm = json.loads(gzip.open(ROOT / "work/osm/delhi_osm.json.gz", "rt").read())
    delhi = Polygon([(lo, la) for la, lo in json.loads((ROOT / "work/osm/boundaries.json").read_text())["Delhi"][0]])
    W, S, E, N = osm["bbox"]; G = osm["grid"]

    # ---------------------------------------------------------------- road graph
    node_id, pts = {}, []
    def nid(p):
        k = (p[0], p[1])
        if k not in node_id:
            node_id[k] = len(pts); pts.append(k)
        return node_id[k]
    rows, cols, lens, eligible, srcs, names = [], [], [], [], [], []
    width_src = defaultdict(float); width_ok = defaultdict(float)
    for r in osm["roads"]:
        if r["hw"] in ("service", "motorway", "motorway_link", "living_street"):
            continue
        sw, src = side_width(r)
        ok = sw > SIDE_M
        oneway = r["ow"] in ("yes", "1", "true")
        rev = r["ow"] == "-1"
        p = r["pts"][::-1] if rev else r["pts"]
        for a, b in zip(p[:-1], p[1:]):
            ia, ib = nid(a), nid(b)
            L = float(np.hypot((b[1] - a[1]) * KX, (b[0] - a[0]) * KY))
            if L <= 0:
                continue
            width_src[src] += L; width_ok[src] += L * ok
            for u, v in ((ia, ib),) + (() if (oneway or rev) else ((ib, ia),)):
                rows.append(u); cols.append(v); lens.append(L); eligible.append(ok); srcs.append(src); names.append(r["name"])
    P = np.array(pts)
    rows, cols, lens, eligible = map(np.array, (rows, cols, lens, eligible))
    n = len(P)
    ok_idx = np.nonzero(eligible)[0]
    Gok = csr_matrix((lens[ok_idx], (rows[ok_idx], cols[ok_idx])), shape=(n, n))
    edge_of = {(int(u), int(v)): k for k, (u, v) in enumerate(zip(rows, cols)) if eligible[k]}
    print(f"road graph: {n} points, {len(lens)} directed stretches, {len(ok_idx)} wide enough", file=sys.stderr)
    ok_nodes = np.unique(np.concatenate([rows[ok_idx], cols[ok_idx]]))
    tree_ok = cKDTree(xy(P[ok_nodes, 0], P[ok_nodes, 1]))

    # ---------------------------------------------------------------- homes and today's coverage
    B = np.array([[S + (r_ + .5) * G, W + (c + .5) * G, nb] for r_, c, nb, lv, ar in osm["buildings"]])
    inside = np.array([delhi.contains(Point(lo, la)) for la, lo, _ in B])
    B = B[inside]
    BXY = xy(B[:, 0], B[:, 1])
    keys = [k for k in A.TRAVEL.pts if k in A.STOPS]
    devi = [k for k in keys if any(r.upper().startswith("D-") for r, _ in A.STOP_ROUTES.get(k, []))]
    DXY = xy([A.TRAVEL.pts[k][0] for k in devi], [A.TRAVEL.pts[k][1] for k in devi])
    near_devi = cKDTree(DXY).query(BXY, distance_upper_bound=DEVI_M)[0] < DEVI_M
    btree = cKDTree(BXY)

    stations = json.loads((ROOT / "data" / "feeder_stations.json").read_text())[:TOP_STATIONS]
    speed = lambda la, lo, minute: max(6.0, float(A.TRAVEL.speed(0, la, lo, minute)))   # km/h, weekday

    def path_nodes(pred, src, dst):
        out = [dst]
        while out[-1] != src:
            p = pred[out[-1]]
            if p < 0:
                return None
            out.append(p)
        return out[::-1]

    def ride_minutes(nodes, minute):
        t = 0.0
        for u, v in zip(nodes[:-1], nodes[1:]):
            L = lens[edge_of[(u, v)]] / 1000
            la, lo = (P[u, 0] + P[v, 0]) / 2, (P[u, 1] + P[v, 1]) / 2
            t += L / speed(la, lo, minute + t) * 60
        return t

    def stops_along(nodes):
        """A stop every ~400 m along a path: (lat, lon, metres from start)."""
        out, acc, last = [(P[nodes[0], 0], P[nodes[0], 1], 0.0)], 0.0, 0.0
        for u, v in zip(nodes[:-1], nodes[1:]):
            acc += lens[edge_of[(u, v)]]
            if acc - last >= STOP_EVERY_M:
                out.append((P[v, 0], P[v, 1], acc)); last = acc
        if acc - last > 150:
            out.append((P[nodes[-1], 0], P[nodes[-1], 1], acc))
        return out

    # ---------------------------------------------------------------- candidate routes per station
    cands = []
    station_info = []
    for s in stations:
        sxy = xy([s["lat"]], [s["lon"]])[0]
        d0, k0 = tree_ok.query(sxy)
        if d0 > 600:
            station_info.append(dict(s, feasible=False, reason=f"no road over {SIDE_M:.0f} m a side within 600 m"))
            continue
        a = int(ok_nodes[k0])
        dist, pred = dijkstra(Gok, indices=a, return_predecessors=True, limit=MAX_KM * 1000)
        back, pred_b = dijkstra(Gok.T.tocsr(), indices=a, return_predecessors=True, limit=MAX_KM * 1000)
        reach = np.nonzero((dist >= MIN_KM * 1000) & (dist <= MAX_KM * 1000) & np.isfinite(back) & (back <= MAX_KM * 1000))[0]
        if not len(reach):
            station_info.append(dict(s, feasible=False, reason="no route of 2-7 km on wide roads"))
            continue
        # one candidate end per 500 m square, the furthest point reached in it
        cell = {}
        for v in reach:
            c = (int(P[v, 0] / 0.0045), int(P[v, 1] / 0.0051))
            if c not in cell or dist[v] > dist[cell[c]]:
                cell[c] = v
        near_station = btree.query_ball_point(sxy, STATION_WALK_M)
        sub = []
        for v in cell.values():
            out = path_nodes(pred, a, v)
            # the way back: a path to the station over the reversed graph, read backwards
            bk = path_nodes(pred_b, a, v)
            if not out or not bk:
                continue
            bk = bk[::-1]
            route_pts = xy(P[out + bk, 0], P[out + bk, 1])
            served = set()
            for idx in btree.query_ball_point(route_pts, WALK_M):
                served.update(idx)
            served -= set(near_station)
            served = np.array(sorted(served), int)
            sub.append(dict(station=s["id"], end=int(v), out=out, back=bk, km_out=dist[v] / 1000, km_back=back[v] / 1000,
                            served=served))
        station_info.append(dict(s, feasible=True, anchor=a, candidates=len(sub)))
        cands += sub
    print(f"candidates: {len(cands)} routes from {sum(1 for x in station_info if x['feasible'])} stations", file=sys.stderr)

    # ---------------------------------------------------------------- cycle times with traffic
    for c in cands:
        cyc = []
        for h in (8, 9, 10, 18, 19):
            t_out = ride_minutes(c["out"], h * 60)
            t_back = ride_minutes(c["back"], h * 60 + t_out + LAYOVER_MIN)
            cyc.append(t_out + t_back + 2 * LAYOVER_MIN)
        c["cycle_peak"] = max(cyc)
        c["cycle_off"] = ride_minutes(c["out"], 13 * 60) + ride_minutes(c["back"], 13 * 60 + 20) + 2 * LAYOVER_MIN

    # ---------------------------------------------------------------- choose routes and buses
    weight = np.where(near_devi, 0.0, B[:, 2])            # buildings, 0 where DEVi already serves
    covered = np.zeros(len(B), bool)
    demand = {s["id"]: s["demand"] for s in stations}
    chosen, used = [], 0
    per_station = defaultdict(int)
    curve = [dict(buses=0, buildings=0, stations=0)]

    def gain(c):
        idx = c["served"]
        return float(weight[idx][~covered[idx]].sum()) if len(idx) else 0.0

    def buses_for(c, hw):
        return math.ceil(c["cycle_peak"] / hw)

    def add_routes(min_gain):
        nonlocal used
        while used < FLEET:
            best, best_val = None, 0.0
            for c in cands:
                if c.get("picked") or per_station.get(c["station"], 0) >= MAX_ROUTES_PER_STATION:
                    continue
                g = gain(c)
                if g <= 0:
                    continue
                b = buses_for(c, 12)
                # buildings newly served per bus, a little more for busier stations (more riders to feed)
                val = g / b * (1 + 0.5 * demand[c["station"]] / 100000)
                if used + b <= FLEET and val > best_val and g / b >= min_gain:
                    best, best_val = c, val
            if best is None:
                return
            best["picked"] = True
            best["headway"] = 12
            best["buses"] = buses_for(best, 12)
            covered[best["served"]] = True
            used += best["buses"]
            per_station[best["station"]] += 1
            chosen.append(best)
            curve.append(dict(buses=used, buildings=int(B[covered & ~near_devi, 2].sum()), stations=len(per_station)))

    def upgrade(floor_hw):
        """Spare buses make the busiest routes more frequent, down to `floor_hw` minutes."""
        nonlocal used
        moved = True
        while moved:
            moved = False
            for c in sorted(chosen, key=lambda c: -(len(c["served"]) * demand[c["station"]])):
                i = HEADWAYS.index(c["headway"])
                if i == 0 or HEADWAYS[i - 1] < floor_hw:
                    continue
                nb = buses_for(c, HEADWAYS[i - 1])
                if used + nb - c["buses"] <= FLEET:
                    used += nb - c["buses"]; c["buses"] = nb; c["headway"] = HEADWAYS[i - 1]; moved = True

    add_routes(MIN_GAIN_PER_BUS)      # routes while each bus still brings real new coverage
    upgrade(8)                        # then every route every 8 minutes at peak
    add_routes(0)                     # then more routes
    upgrade(5)                        # then more frequent still
    print(f"chosen {len(chosen)} routes, {used} buses", file=sys.stderr)

    # ---------------------------------------------------------------- charging, bus by bus
    def charging(c):
        """Follow one bus of the route through the day. Peak: all buses run; off-peak: headway
        doubles, so half the buses rest at the terminal and charge. Returns the lowest charge seen."""
        km_cycle = c["km_out"] + c["km_back"]
        soc = RANGE_KM * USABLE                            # km of driving left, leaving the depot full
        low, km_day, charged_kwh = soc, 0.0, 0.0
        for h in range(SERVICE[0], SERVICE[1]):
            peak = any(a <= h < b for a, b in PEAK)
            cyc = c["cycle_peak"] if peak else c["cycle_off"]
            drive_share = 1.0 if peak else 0.5            # off-peak each bus runs half the hour
            km = 60 / cyc * km_cycle * drive_share
            soc -= km; km_day += km; low = min(low, soc)
            if not peak:                                    # the other half hour, on the charger
                add = min(RANGE_KM * USABLE - soc, CHARGER_KW * 0.5 / KWH_PER_KM)
                soc += add; charged_kwh += add * KWH_PER_KM
        return dict(km_day=round(km_day), lowest_km=round(low), charged_kwh=round(charged_kwh),
                    feasible=low >= 0.1 * RANGE_KM * USABLE)

    # ---------------------------------------------------------------- write the plan
    by_station = {s["id"]: s for s in station_info}
    routes_out, stops_seen = [], {}
    st_name = {s["id"]: s["name"] for s in stations}
    count = defaultdict(int)
    for c in sorted(chosen, key=lambda c: (st_name[c["station"]], -len(c["served"]))):
        count[c["station"]] += 1
        code = f"F-{c['station']:03d}-{count[c['station']]}"
        out_stops = stops_along(c["out"])
        end_name = nearest_name(out_stops[-1][0], out_stops[-1][1], keys)
        sides = [srcs[edge_of[(u, v)]] for u, v in zip(c["out"][:-1], c["out"][1:])]
        side_m = [side_width_cache(edge_of[(u, v)], srcs) for u, v in zip(c["out"][:-1], c["out"][1:])]
        ch = charging(c)
        homes = int(weight[c["served"]].sum())
        routes_out.append(dict(
            id=code, station_id=c["station"], station=st_name[c["station"]], towards=end_name,
            km_out=round(c["km_out"], 2), km_back=round(c["km_back"], 2),
            cycle_peak_min=round(c["cycle_peak"]), cycle_offpeak_min=round(c["cycle_off"]),
            headway_peak=c["headway"], headway_offpeak=c["headway"] * 2, buses=c["buses"],
            buildings_served=homes,
            stops=[dict(lat=round(la, 5), lon=round(lo, 5), m=round(m)) for la, lo, m in out_stops],
            stops_back=[dict(lat=round(la, 5), lon=round(lo, 5), m=round(m)) for la, lo, m in stops_along(c["back"])],
            path=[[round(P[v, 0], 5), round(P[v, 1], 5)] for v in thin(c["out"], P)],
            path_back=[[round(P[v, 0], 5), round(P[v, 1], 5)] for v in thin(c["back"], P)],
            width_sources={k: round(sum(lens[edge_of[(u, v)]] for (u, v), s_ in zip(zip(c["out"][:-1], c["out"][1:]), sides) if s_ == k) / 1000, 2)
                           for k in set(sides)},
            checks=dict(length_ok=c["km_out"] <= MAX_KM and c["km_back"] <= MAX_KM, width_ok=True,
                        charging_ok=ch["feasible"]),
            charging=ch))
    total_homes = int(B[covered & ~near_devi, 2].sum())
    # metro riders a station's feeders reach: its riders, in the share of its catchment's buildings
    # (beyond walking distance) that the feeders bring within 400 m of a stop
    riders_reached = 0
    for s in stations:
        if s["id"] not in per_station:
            continue
        ring = btree.query_ball_point(xy([s["lat"]], [s["lon"]])[0], 2500)
        near = set(btree.query_ball_point(xy([s["lat"]], [s["lon"]])[0], STATION_WALK_M))
        ring = np.array([i for i in ring if i not in near], int)
        if len(ring):
            share = B[ring, 2][covered[ring]].sum() / max(B[ring, 2].sum(), 1)
            s["feeder_share"] = round(float(share), 3)
            riders_reached += demand[s["id"]] * share
    for x in station_info:
        x.update({k: v for k, v in next((s for s in stations if s["id"] == x["id"]), {}).items() if k == "feeder_share"})
    plan = dict(
        rules=dict(fleet=FLEET, max_km_each_way=MAX_KM, min_side_m=SIDE_M, stop_every_m=STOP_EVERY_M,
                   walk_m=WALK_M, station_walk_m=STATION_WALK_M, devi_m=DEVI_M, layover_min=LAYOVER_MIN,
                   peak_hours=PEAK, service_hours=SERVICE, bus=dict(length_m=9, range_km=RANGE_KM, usable=USABLE,
                   kwh_per_km=KWH_PER_KM, charger_kw=CHARGER_KW)),
        summary=dict(routes=len(routes_out), buses=used, stations=len(per_station),
                     buildings_newly_served=total_homes,
                     metro_riders_in_reach=int(riders_reached),
                     buildings_without_devi_near_these_stations=int(sum(s["buildings_without_devi"] for s in stations if s["id"] in per_station)),
                     metro_riders_at_these_stations=int(sum(demand[i] for i in per_station)),
                     road_km_checked=round(sum(width_src.values()) / 1000),
                     road_km_wide_enough=round(sum(width_ok.values()) / 1000),
                     width_from={k: dict(km=round(v / 1000), wide_km=round(width_ok[k] / 1000)) for k, v in width_src.items()},
                     all_rules_met=all(all(r["checks"].values()) for r in routes_out),
                     chargers=sum(math.ceil(r["buses"] / 2) for r in routes_out)),
        curve=curve,
        stations=[{k: v for k, v in s.items() if k not in ("anchor",)} for s in station_info],
        routes=routes_out)
    (ROOT / "data" / "feeder_plan.json").write_text(json.dumps(plan, separators=(",", ":"), default=lambda o: o.item() if hasattr(o, "item") else str(o)))
    write_gtfs(plan)
    print(json.dumps(plan["summary"], indent=1), file=sys.stderr)


def side_width_cache(k, srcs):
    return srcs[k]


def thin(nodes, P, tol=0.00008):
    """Drop points on nearly straight stretches (about 8 m), for the map."""
    keep = [nodes[0]]
    for a, b, c in zip(nodes[:-2], nodes[1:-1], nodes[2:]):
        pa, pb, pc = P[keep[-1]], P[b], P[c]
        d = abs((pc[0] - pa[0]) * (pb[1] - pa[1]) - (pc[1] - pa[1]) * (pb[0] - pa[0])) / (np.hypot(pc[0] - pa[0], pc[1] - pa[1]) or 1e-9)
        if d > tol:
            keep.append(b)
    keep.append(nodes[-1])
    return keep


_names = None
def nearest_name(la, lo, keys):
    """Name a feeder stop or terminus after the nearest bus stop within 250 m, else 'near <stop>'."""
    global _names
    if _names is None:
        _names = (cKDTree(xy([A.TRAVEL.pts[k][0] for k in keys], [A.TRAVEL.pts[k][1] for k in keys])), keys)
    d, i = _names[0].query(xy([la], [lo])[0])
    nm = A.STOPS[_names[1][i]]["name"]
    return nm if d <= 250 else f"near {nm}"


def write_gtfs(plan):
    """The plan as a GTFS feed: frequency-based trips (frequencies.txt), one route each way."""
    stops, stop_rows, routes, trips, st, freq, shapes = {}, [], [], [], [], [], []
    def stop_id(la, lo):
        k = (round(la, 4), round(lo, 4))
        if k not in stops:
            stops[k] = f"FS{len(stops) + 1:05d}"
            stop_rows.append(f"{stops[k]},{_csv(nearest_name(la, lo, [k_ for k_ in A.TRAVEL.pts if k_ in A.STOPS]))},{la:.5f},{lo:.5f}")
        return stops[k]
    for r in plan["routes"]:
        routes.append(f"{r['id']},SEATSIGNAL,{r['id']},{_csv(r['station'] + ' metro - ' + r['towards'])},3,1F7A8C,FFFFFF")
        for dirn, path, seq in ((0, r["path"], r["stops"]), (1, r["path_back"], r["stops_back"])):
            tid, shid = f"{r['id']}-{dirn}", f"{r['id']}-{dirn}"
            trips.append(f"{r['id']},DAILY,{tid},{_csv(r['towards'] if dirn == 0 else r['station'] + ' metro')},{dirn},{shid}")
            for k, (la, lo) in enumerate(path):
                shapes.append(f"{shid},{la:.5f},{lo:.5f},{k}")
            mins = r["cycle_peak_min"] / 2 - LAYOVER_MIN
            for k, s in enumerate(seq):
                t = int(round(mins * k / max(1, len(seq) - 1) * 60))
                hh = f"{t // 3600:02d}:{t % 3600 // 60:02d}:{t % 60:02d}"
                st.append(f"{tid},{hh},{hh},{stop_id(s['lat'], s['lon'])},{k + 1}")
            for a, b in ((6, 7), (7, 11), (11, 17), (17, 21), (21, 22)):
                peak = (a, b) in ((7, 11), (17, 21))
                hw = (r["headway_peak"] if peak else r["headway_offpeak"]) * 60
                freq.append(f"{tid},{a:02d}:00:00,{b:02d}:00:00,{hw},0")
    files = {
        "agency.txt": "agency_id,agency_name,agency_url,agency_timezone,agency_lang\nSEATSIGNAL,Seat Signal feeder plan (proposal),https://dtc-seat-signal.vercel.app/,Asia/Kolkata,en\n",
        "calendar.txt": "service_id,monday,tuesday,wednesday,thursday,friday,saturday,sunday,start_date,end_date\nDAILY,1,1,1,1,1,1,1,20261211,20271231\n",
        "stops.txt": "stop_id,stop_name,stop_lat,stop_lon\n" + "\n".join(stop_rows) + "\n",
        "routes.txt": "route_id,agency_id,route_short_name,route_long_name,route_type,route_color,route_text_color\n" + "\n".join(routes) + "\n",
        "trips.txt": "route_id,service_id,trip_id,trip_headsign,direction_id,shape_id\n" + "\n".join(trips) + "\n",
        "stop_times.txt": "trip_id,arrival_time,departure_time,stop_id,stop_sequence\n" + "\n".join(st) + "\n",
        "frequencies.txt": "trip_id,start_time,end_time,headway_secs,exact_times\n" + "\n".join(freq) + "\n",
        "shapes.txt": "shape_id,shape_pt_lat,shape_pt_lon,shape_pt_sequence\n" + "\n".join(shapes) + "\n",
    }
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as z:
        for k, v in files.items():
            z.writestr(k, v)
    (ROOT / "data" / "feeder_gtfs.zip").write_bytes(buf.getvalue())


def _csv(s):
    s = str(s).replace('"', "'")
    return f'"{s}"' if "," in s else s


if __name__ == "__main__":
    main()
