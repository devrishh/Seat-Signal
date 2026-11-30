"""Seat Signal: stops listed in the wrong place along a route, found from where buses really go.

For every bus trip in the GPS (gps_runtimes.py output) we know when it reached each stop of its
route. Along a trip, stops should be reached in the order the route lists them. A stop whose visits
almost always come far out of turn (reached long after the stops listed after it, or long before the
ones listed before it), on a route with plenty of trips, is listed in the wrong place.

Writes data/misplaced.json: {rid: [stop index, ...]} plus the evidence for each.
Usage: python find_misplaced.py <runtimes dir> <route_stops.json> <out.json>
"""
import glob, json, sys
from collections import defaultdict
import numpy as np

SRC, STOPS, OUT = sys.argv[1:4]
MIN_TRIPS = 30          # trips that saw the stop, before we judge it
OUT_OF_TURN = 0.7       # share of those trips where it was followed by a jump
rs = json.load(open(STOPS)); gids = list(rs)
# The matcher (gps_runtimes.py) only moves forward in time, so a stop listed too early is "reached"
# late, when the bus really gets there, and the stops listed after it, which the bus has already
# passed, go missing for that trip. So: a stop whose visits are usually followed by a jump over
# several stops that are themselves normally seen is out of place.
segkm = json.load(open(STOPS.replace("route_stops.json", "route_segkm.json")))
seen = defaultdict(int); jump = defaultdict(int); visits = defaultdict(int); trips = defaultdict(int)
gap = defaultdict(list)          # minutes from leaving the stop before to reaching this one
for f in sorted(glob.glob(f"{SRC}/d*_*.npz")):
    z = np.load(f)
    g, t, k, ar, dp = z["route"], z["trip"], z["stop"], z["arr"], z["dep"]
    o = np.lexsort((k, t, g)); g, t, k, ar, dp = g[o], t[o], k[o], ar[o], dp[o]
    cuts = np.flatnonzero((g[1:] != g[:-1]) | (t[1:] != t[:-1])) + 1
    for s, e in zip(np.r_[0, cuts], np.r_[cuts, len(g)]):
        gi = int(g[s]); ks = k[s:e].astype(int)
        trips[gi] += 1
        for x in ks:
            visits[(gi, x)] += 1
        for n in range(len(ks) - 1):
            seen[(gi, ks[n])] += 1
            if ks[n + 1] == ks[n] + 1:
                gap[(gi, ks[n + 1])].append((ar[s + n + 1] - dp[s + n]) / 60.0)
            if ks[n + 1] - ks[n] > 3:
                jump[(gi, ks[n])] += 1
out, evidence = defaultdict(list), {}
for (gi, kk), n in seen.items():
    if n < MIN_TRIPS or jump[(gi, kk)] / n < OUT_OF_TURN:
        continue
    # the route must be well seen just before the stop, and the jump must land where buses are seen
    # about as often again (a gap of bad GPS, by contrast, doesn't land back on a well-seen stop)
    rate = lambda x: visits[(gi, x)] / max(trips[gi], 1)
    before = min(rate(kk - d) for d in (1, 2)) if kk >= 2 else 0
    lands = [kk + d for d in range(4, 16) if rate(kk + d) >= 0.6 * before]
    # and the bus "reaches" it far later than the road from the stop before allows: it really got
    # there further down the route (a genuine diversion past other stops would not look like this)
    g_ = gap.get((gi, kk), [])
    gids_ = gids[gi]
    km_before = segkm.get(gids_, [None] * (kk + 1))[kk - 1] if kk >= 1 and gids_ in segkm else None
    slow = bool(g_) and np.median(g_) >= 4 and (km_before is None or km_before / (np.median(g_) / 60) < 8)
    if before >= 0.3 and lands and slow:
        rid = rs[gids[gi]][0]
        out[rid].append(int(kk)); evidence[f"{rid}:{kk}"] = [int(jump[(gi, kk)]), int(n)]
out = {r: sorted(v) for r, v in out.items()}
json.dump(dict(stops=out, evidence=evidence), open(OUT, "w"), indent=0)
print(f"{OUT}: {sum(len(v) for v in out.values())} stops on {len(out)} routes")
