"""Seat Signal: how much real rides vary around the typical ride time, per route and time of day.

For rides in the real bus trips (gps_runtimes.py output), compares what the bus actually took with
the typical time from data/runtimes.npz. The ratio actual / typical, by route and time band, gives a
range ("usually 22 to 29 minutes") and a bad-day figure ("9 in 10 rides under 31").
Writes data/spread.json: {"bands": {...}, "all": {band: [q25, q75, q90, n]}, "routes": {rid: {band: [...]}}}.

Usage: python build_spread.py <runtimes dir> <route_stops.json> <runtimes.npz> <out.json>
"""
import glob, json, random, sys
from collections import defaultdict
from pathlib import Path
import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from backend.travel import RunTimes

SRC, STOPS, MODEL, OUT = sys.argv[1:5]
BANDS = {"am": (7, 11), "pm": (16, 21)}          # rush hours; everything else is "off"
MIN_N = 25                                       # rides needed before a route gets its own range


def band(hour: int) -> str:
    for b, (lo, hi) in BANDS.items():
        if lo <= hour < hi:
            return b
    return "off"


rs = json.load(open(STOPS)); gids = list(rs)
RT = RunTimes(MODEL)
random.seed(5)
ratios = defaultdict(list)                       # (rid, band) -> ratios
for f in sorted(glob.glob(f"{SRC}/d*_*.npz")):
    sunday = "/d18_" in f
    z = np.load(f)
    g, t, k, a, dep = z["route"], z["trip"], z["stop"], z["arr"], z["dep"]
    o = np.lexsort((k, t, g)); g, t, k, a, dep = g[o], t[o], k[o], a[o], dep[o]
    cuts = np.flatnonzero((g[1:] != g[:-1]) | (t[1:] != t[:-1])) + 1
    for s, e in zip(np.r_[0, cuts], np.r_[cuts, len(g)]):
        if e - s < 6:
            continue
        rid = rs[gids[g[s]]][0]
        for _ in range(3):
            i1 = random.randrange(s, e - 3); j1 = random.randrange(i1 + 3, min(e, i1 + 30))
            actual = (a[j1] - dep[i1]) / 60.0
            if not 3 <= actual <= 150:
                continue
            m = ((dep[i1] + 19800) % 86400) / 60.0
            typ = RT.minutes(rid, int(k[i1]), int(k[j1]), m, 2 if sunday else 0)
            if typ and typ > 1:
                ratios[(rid, band(int(m // 60)))].append(actual / typ)

q = lambda v: [round(float(x), 3) for x in np.percentile(v, [25, 75, 90])] + [len(v)]
by_band = defaultdict(list)
for (rid, b), v in ratios.items():
    by_band[b].extend(v)
out = dict(bands=BANDS, all={b: q(v) for b, v in by_band.items()}, routes={})
for (rid, b), v in ratios.items():
    if len(v) >= MIN_N:
        out["routes"].setdefault(rid, {})[b] = q(v)
json.dump(out, open(OUT, "w"), separators=(",", ":"))
print(OUT, "| routes with their own range:", len(out["routes"]), "| city-wide:", out["all"])
