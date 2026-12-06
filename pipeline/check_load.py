"""Problem 5 checks: peak vs off-peak load, tidal flow, flow conservation, the metro gate check, the Blue Line example and event days.
Figures for docs/methods.md section 6 and docs/validation.md. Run from the repo root: python pipeline/check_load.py"""
import json
from pathlib import Path
import sys, numpy as np
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from backend.app import M, ROUTES, METRO
ROOT = Path(__file__).resolve().parents[1]


def continuity_ok(route_ids=None) -> tuple[int, int]:
    """(routes checked, routes whose stored load is finite and never negative). The model adds each ticket to every stretch between where the
    rider got on and off (build_model.py), so the change in load from one stretch to the next is boardings minus alightings by construction.
    Per-stop boardings are not stored, so this checks the stored arrays and network_conserved() checks them against the network totals."""
    ids = list(route_ids) if route_ids is not None else list(ROUTES)
    return len(ids), sum(bool(np.isfinite(ROUTES[r]["load"]).all() and (ROUTES[r]["load"] >= 0).all()) for r in ids)


def network_conserved() -> float:
    """Largest relative gap between the riders on board summed over every route and stretch, and the network total stored by the model."""
    agg = np.zeros((3, 48))
    for r in ROUTES.values():
        agg += r["load"].sum(axis=2)
    ref = M["network_onboard"]
    return float((np.abs(agg - ref) / np.maximum(ref, 1e-9)).max())


def metro_gate_check() -> dict:
    """DMRC gate data against our metro model, from data/metro.json["check"] (written by build_metro.py): hourly exits by station predicted without
    looking at the exits ("blind", the honest figure) and with them."""
    c = json.loads((ROOT / "data" / "metro.json").read_text(encoding="utf-8"))["check"]
    return dict(exits_blind_r=c["exits_blind_correlation"], exits_blind_median_error=c["exits_blind_median_error"],
                exits_r=c["exits_hourly_correlation"], exits_median_error=c["exits_hourly_median_error"],
                gate_codes=c["gate_codes"], gate_codes_matched=c["gate_codes_matched"])


def blue_line_example() -> dict:
    """The brief's example: the busiest stretch of each Blue Line direction at 09:00 and 18:30 on a weekday, and whether the heavier direction flips."""
    from backend.app import load_map
    out = dict(morning={}, evening={})
    heavy = {}
    for d in (0, 1):
        j = load_map(mode="metro", id="BLUE", dir=d, day="weekday")
        way = f"towards {j['directions'][d]}"
        for label, minute in (("morning", 540), ("evening", 1110)):
            n = j["times"].index(minute)
            ld = [x or 0 for x in j["load"][n]]
            k = max(range(len(ld)), key=lambda i: ld[i])
            out[label][way] = dict(**{"from": j["stops"][k], "to": j["stops"][k + 1]}, people_per_train=ld[k], index=j["index"][n][k])
            heavy.setdefault(label, {})[way] = sum(ld)
    out["morning_heavier"], out["evening_heavier"] = (max(heavy[x], key=heavy[x].get) for x in ("morning", "evening"))
    out["flips"] = out["morning_heavier"] != out["evening_heavier"]
    return out


def event_days(path=None) -> list:
    """Days whose bus trips in the GPS are over 15% off their day type's median (data/event_days.json, from build_frequency.py); [] if not built."""
    f = Path(path) if path else ROOT / "data" / "event_days.json"
    return json.loads(f.read_text(encoding="utf-8"))["days"] if f.exists() else []


def main():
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

    print("flow conserved: largest relative gap between route loads and network total %.2e" % network_conserved())
    n, ok = continuity_ok(); print("routes with finite, non-negative load: %d of %d" % (ok, n))
    g = metro_gate_check(); print("metro gate check: exits by station and hour r=%.3f, median error %.0f%% (blind); r=%.3f, %.0f%% (with exits); %d of %d gate codes matched" % (g["exits_blind_r"], 100*g["exits_blind_median_error"], g["exits_r"], 100*g["exits_median_error"], g["gate_codes_matched"], g["gate_codes"]))
    b = blue_line_example()
    for lab in ("morning", "evening"):
        for way, v in b[lab].items(): print("Blue Line %s (%s): busiest %s to %s, %d people per train, index %s" % (lab, way, v["from"], v["to"], v["people_per_train"], v["index"]))
    print("Blue Line heavier direction: morning %s, evening %s, flips: %s" % (b["morning_heavier"], b["evening_heavier"], b["flips"]))
    ev = event_days(); print("event days (bus trips over 15%% off their day type): %s" % (", ".join("%s %+d%%" % (e["date"], e["vs_median_pct"]) for e in ev) or "none built yet"))


if __name__ == "__main__":
    main()
