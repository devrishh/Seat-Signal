"""Problem 5 checks: peak vs off-peak load and tidal flow (heavier direction swaps between morning and evening).
Figures for docs/methods.md section 6. Run from the repo root: python pipeline/check_load.py"""
from pathlib import Path
import sys, numpy as np
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from backend.app import M, ROUTES, METRO
net = M["network_onboard"]                      # (3, 48) riders on board, summed over segments
w = lambda d, a, b: float(net[d, a*2:b*2].mean())
for d, nm in enumerate(["weekday", "saturday", "sunday"]):
    print(nm, "on-board AM 8-11 / mid 12-16 = %.2f, PM 17-21 / mid = %.2f, peak slot %s" % (w(d,8,11)/w(d,12,16), w(d,17,21)/w(d,12,16), divmod(int(net[d].argmax())*30,60)))
print("sat/weekday on-board %.2f, sun/weekday %.2f" % (net[1].sum()/net[0].sum(), net[2].sum()/net[0].sum()))
# tidal flow: for UP/DOWN pairs, does the heavier direction at 8-10 am swap by 6-8 pm?
pairs = {}
for rid, r in ROUTES.items():
    pairs.setdefault(r["base"], {})[r["dir"]] = r
flip = tot = wf = wt = 0
for b, ds in pairs.items():
    if len(ds) != 2: continue
    x, y = ds.values()
    am = [z["load"][0, 16:20].sum() for z in (x, y)]; pm = [z["load"][0, 36:40].sum() for z in (x, y)]
    if min(sum(am), sum(pm)) < 50 or x["tickets"] + y["tickets"] < 2000: continue
    tot += 1; wt += sum(am) + sum(pm)
    if (am[0] > am[1]) != (pm[0] > pm[1]): flip += 1; wf += sum(am) + sum(pm)
print("bus route pairs %d, heavier direction swaps AM->PM in %.1f%% (%.1f%% of riders)" % (tot, 100*flip/tot, 100*wf/wt))
# metro: same per line and stretch
mflip = mtot = 0
for key, ln in METRO.lines.items():
    if not ln["crowding"] or len(ln["main"]) < 2: continue
    a, b = ln["main"][0]["stops"], ln["main"][1]["stops"]
    for k in range(len(a) - 1):
        f = lambda l, u, v, m: (METRO.crowd(key, u, v, m, 0) or {}).get("riders") or 0
        am = (f(0, a[k], a[k+1], 540), f(1, a[k+1], a[k], 540)); pm = (f(0, a[k], a[k+1], 1110), f(1, a[k+1], a[k], 1110))
        if min(sum(am), sum(pm)) < 100: continue
        mtot += 1; mflip += (am[0] > am[1]) != (pm[0] > pm[1])
print("metro stretches %d, heavier direction swaps 9am->6:30pm in %.1f%%" % (mtot, 100*mflip/mtot))
c = METRO.network_curve(0); print("metro network index weekday: 9am", c[18], "1pm", c[26], "6pm", c[36], "peak slot", divmod(int(np.argmax(c))*30, 60))
print("bus index cap (e-ticket riders per half hour) %.1f" % M["meta"]["crowd_ref_load"])
