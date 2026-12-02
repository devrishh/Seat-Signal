"""Problem 4, step 1: which metro stations need feeder buses most.

For every metro station with gate counts, within its catchment (2 km, a 7 km feeder's reach):
  demand     people entering and leaving the station on a weekday (DMRC gates)
  devi       DEVi feeder stops within 1.5 km, and DEVi routes calling within 500 m (Oct 2026 e-tickets)
  bus        city-bus e-ticket trips starting or ending at stops within 1 km
  homes      buildings within 2 km (OpenStreetMap), and the named neighbourhoods there
A station scores high when many people use it and many homes around it are beyond a DEVi stop's
reach (45% demand, 40% homes without DEVi, 15% how few of its riders the city buses already bring).
"""
import gzip, json, sys
from pathlib import Path
import numpy as np
ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
from backend import app as A

osm = json.loads(gzip.open(ROOT / "work/osm/delhi_osm.json.gz", "rt").read())
W, S, E, N = osm["bbox"]; G = osm["grid"]
B = np.array([[S + (r + .5) * G, W + (c + .5) * G, n, lv, ar] for r, c, n, lv, ar in osm["buildings"]])
P = np.array([[S + (r + .5) * G, W + (c + .5) * G, n] for r, c, k, n in osm["poi"]])
RES = osm["residential"]
from shapely.geometry import Point, Polygon
DELHI = Polygon([(lo, la) for la, lo in json.loads((ROOT / "work/osm/boundaries.json").read_text())["Delhi"][0]])

def hav(la, lo, LA, LO):
    r = np.pi / 180
    h = np.sin((LA - la) * r / 2) ** 2 + np.cos(la * r) * np.cos(LA * r) * np.sin((LO - lo) * r / 2) ** 2
    return 2 * 6371 * np.arcsin(np.sqrt(h))

# bus stops with coordinates, their October trips, and whether a DEVi route calls there
keys = [k for k in A.TRAVEL.pts if k in A.STOPS]
XY = np.array([A.TRAVEL.pts[k] for k in keys])
vol = np.array([A.STOPS[k]["volume"] for k in keys], float)
devi_routes = {k: {r for r, _ in A.STOP_ROUTES.get(k, []) if r.upper().startswith("D-")} for k in keys}
is_devi = np.array([bool(devi_routes[k]) for k in keys])
n_routes = np.array([len({r for r, _ in A.STOP_ROUTES.get(k, [])}) for k in keys])
DV = XY[is_devi]

rows = []
for s in A.METRO.stations.values():
    ent = s.get("entries", {}).get("wk")
    if not ent or not DELHI.contains(Point(s["lon"], s["lat"])):
        continue                     # DTC's feeders serve Delhi; NCR towns have their own bus operators
    demand = sum(ent) + sum(s["exits"]["wk"])
    d = hav(s["lat"], s["lon"], XY[:, 0], XY[:, 1])
    devi15 = int((is_devi & (d <= 1.5)).sum())
    devi_close = sorted({r.replace("UP", "").replace("DOWN", "") for k, dd in zip(keys, d) if dd <= 0.5 for r in devi_routes[k]})
    bus1 = float(vol[d <= 1.0].sum())
    routes05 = int(len({r for k, dd in zip(keys, d) if dd <= 0.5 for r, _ in A.STOP_ROUTES.get(k, [])}))
    db = hav(s["lat"], s["lon"], B[:, 0], B[:, 1]); homes = int(B[db <= 2.0, 2].sum())
    k15 = db <= 1.5
    footprint = float(B[k15, 4].sum() / max(B[k15, 2].sum(), 1))      # m2 per building nearby
    # buildings within 2.5 km that no DEVi stop is within 500 m of: the people a new feeder would add
    ring = np.nonzero(db <= 2.5)[0]
    if len(ring):
        dd = np.array([hav(B[i, 0], B[i, 1], DV[:, 0], DV[:, 1]).min() if len(DV) else 9 for i in ring])
        uncovered = int(B[ring[dd > 0.5], 2].sum())
        covered_share = 1 - uncovered / max(B[ring, 2].sum(), 1)
    else:
        uncovered, covered_share = 0, 0.0
    dp = hav(s["lat"], s["lon"], P[:, 0], P[:, 1]); pois = int(P[dp <= 1.0, 2].sum())
    near_res = sorted(((float(hav(s["lat"], s["lon"], np.array([x["lat"]]), np.array([x["lon"]]))[0]), x["name"]) for x in RES), key=lambda t: t[0])
    names = []
    for km, nm in near_res:
        if km > 2.0: break
        if nm not in names: names.append(nm)
    rows.append(dict(id=s["id"], name=s["name"], lines=s["lines"], lat=s["lat"], lon=s["lon"], demand=int(demand),
                     devi_stops_1500m=devi15, devi_routes_500m=devi_close, bus_trips_1km=int(bus1),
                     bus_routes_500m=routes05, buildings_2km=homes, buildings_without_devi=uncovered,
                     devi_covered_share=round(float(covered_share), 2), footprint_m2=round(footprint), poi_1km=pois, neighbourhoods=names[:8]))

dem = np.array([r["demand"] for r in rows], float)
bus = np.array([r["bus_trips_1km"] for r in rows], float)
gapH = np.array([r["buildings_without_devi"] for r in rows], float)
rank = lambda x: x.argsort().argsort() / (len(x) - 1)
# metro riders who don't come by city bus: the station's demand against bus trips around it
gap = rank(dem / (bus / 31 + 200))          # October bus trips per day, with a floor
# where a new feeder adds most: many metro riders, and many homes that no DEVi stop reaches
score = 0.45 * rank(dem) + 0.40 * rank(gapH) + 0.15 * gap
for r, sc, g in zip(rows, score, gap):
    r["score"] = round(float(sc), 3); r["bus_gap"] = round(float(g), 2)
rows.sort(key=lambda r: -r["score"])
(ROOT / "data" / "feeder_stations.json").write_text(json.dumps(rows, indent=0))
for r in rows[:30]:
    print(f"{r['score']:.2f} {r['name'][:24]:24} {','.join(r['lines']):13} dem {r['demand']:6} deviCov {r['devi_covered_share']:.2f} noDevi {r['buildings_without_devi']:6} | {', '.join(r['neighbourhoods'][:3])}")
