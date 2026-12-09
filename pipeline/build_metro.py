"""Delhi Metro: network, timetable and crowding by line stretch and hour.

Inputs (work/metro/):
  dmrc_gtfs/                     DMRC's public GTFS timetable: stations, lines, every train
  gates_sep2024_feb2025.xlsx     entries and exits at every station, every hour, Sep 2024 - Feb 2025
  od_apr2023.csv                 trips between every pair of stations, April 2023 (a month's total)

Output: data/metro.json

Method
  1. Network. Every GTFS station is one node; each line's trains give the station order and the
     running time between neighbouring stations (median over trains); trains per hour on each
     stretch come from the timetable.
  2. Typical day. Entries and exits per station and hour are averaged over the six months, kept
     apart for weekdays, Saturdays and Sundays or holidays. Holidays are weekdays whose total is
     far below the month's usual weekday.
  3. Who goes where. The April 2023 matrix gives, for each station, where its riders go. For each
     hour, those shares are fitted (iterative proportional fitting) so that trips leaving each
     station match its entries that hour and trips arriving match its exits a little later
     (trips take about half an hour, so exits are a blend of that hour and the next).
  4. On the train. Each trip follows the quickest path (running time plus 5 minutes per change of
     line) and adds itself to every stretch it rides, in the hour it rides it.
  5. Crowding. Riders per hour on a stretch over the trains per hour gives riders per train;
     against the train's seats and its full capacity (about 50 seated and 250 standing per coach,
     DMRC's figures) that becomes a level and a chance of a seat.
"""
from __future__ import annotations

import heapq
import json
import os
import re
import sys
from collections import defaultdict
from pathlib import Path

import numpy as np
import pandas as pd
from rapidfuzz import fuzz, process

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
from backend.metro import fix_positions, walk_links      # the app's station fixes and walking links  # noqa: E402

W = ROOT / "work" / "metro"
G = W / "dmrc_gtfs"

LINE_OF_GATE = {"LINE01": "RED", "LINE02": "YELLOW", "LINE03": "BLUE", "LINE04": "BLUE", "LINE05": "GREEN",
                "LINE06": "VIOLET", "LINE07": "PINK", "LINE08": "MAGENTA", "LINE09": "GRAY", "RMGL": "RAPID"}
LINE_NAME = {"RED": "Red Line", "YELLOW": "Yellow Line", "BLUE": "Blue Line", "GREEN": "Green Line",
             "VIOLET": "Violet Line", "PINK": "Pink Line", "MAGENTA": "Magenta Line", "GRAY": "Grey Line",
             "ORANGE/AIRPORT": "Airport Express", "AQUA": "Aqua Line", "RAPID": "Rapid Metro Gurugram"}
LINE_KEY = {"ORANGE/AIRPORT": "AIRPORT"}
LINE_HEX = {"RED": "#E2231A", "YELLOW": "#F2C200", "BLUE": "#1E62C9", "GREEN": "#21A045", "VIOLET": "#7E3F98",
            "PINK": "#EC5FA0", "MAGENTA": "#B3197F", "GRAY": "#8C8C8C", "AIRPORT": "#E77F22", "AQUA": "#11A3B5",
            "RAPID": "#3E7CB1"}
# coaches per train. DMRC: Red, Yellow and Blue run 8 coaches; Green, Violet, Pink, Magenta and the
# Airport line 6. Grey (4) and Rapid Metro (3) are assumptions for the smaller lines.
COACHES = {"RED": 8, "YELLOW": 8, "BLUE": 8, "GREEN": 6, "VIOLET": 6, "PINK": 6, "MAGENTA": 6, "AIRPORT": 6,
           "GRAY": 4, "AQUA": 4, "RAPID": 3}
SEATS_PER_COACH, FULL_PER_COACH = 50, 300      # DMRC: about 50 seated and 250 standing per coach
# gate names the fuzzy match gets wrong
ALIAS = {"MVPE": "Mayur Vihar Ext"}
CHANGE_MIN = 5.0                               # penalty for changing lines, in minutes
SPLIT_MIN = float(os.environ.get("SPLIT_MIN", 0))   # sensitivity run: share a trip between the paths that arrive within this many minutes of the quickest (0 = quickest only)
OUT_PATH = Path(os.environ.get("METRO_OUT", ROOT / "data" / "metro.json"))
HOURS = list(range(24))


def norm(x: str) -> str:
    x = x.lower().replace("(rapid metro)", "").replace("rapid metro", "")
    x = re.sub(r"\bphase[- ]i\b", "phase 1", x)
    x = re.sub(r"[^a-z0-9 ]", " ", x)
    return re.sub(r"\s+", " ", x).strip()


def tsec(t: str) -> int:
    h, m, s = (int(v) for v in t.split(":"))
    return h * 3600 + m * 60 + s


# ---------------------------------------------------------------- 1. network from the timetable
def network():
    st = pd.read_csv(G / "stops.txt")
    routes = pd.read_csv(G / "routes.txt")
    routes["color"] = routes.route_long_name.str.split("_").str[0].map(lambda c: LINE_KEY.get(c, c))
    trips = pd.read_csv(G / "trips.txt").merge(routes[["route_id", "color", "route_long_name"]], on="route_id")
    stt = pd.read_csv(G / "stop_times.txt", dtype={"arrival_time": str, "departure_time": str})
    stt = stt.sort_values(["trip_id", "stop_sequence"])
    stt["arr"] = stt.arrival_time.map(tsec)
    stt["dep"] = stt.departure_time.map(tsec)
    def clean(n: str) -> str:            # "Dwarka Sector - 21", "Noida Sec-52" -> "... Sector 21"
        n = re.sub(r"\bSector\s*-\s*(\d)", r"Sector \1", n.strip())
        n = re.sub(r"\bSec\s*-?\s*(\d)", r"Sector \1", n)
        return re.sub(r"\s+", " ", n)
    stations = {int(r.stop_id): dict(id=int(r.stop_id), name=clean(r.stop_name), lat=round(float(r.stop_lat), 6),
                                     lon=round(float(r.stop_lon), 6)) for r in st.itertuples()}
    # the DMRC feed gives Sarojini Nagar (205) Bhikaji Cama Place's (204) coordinates; this is the station's own spot (OpenStreetMap)
    if 205 in stations and stations[205]["name"] == "Sarojini Nagar" and (stations[205]["lat"], stations[205]["lon"]) == (stations[204]["lat"], stations[204]["lon"]):
        stations[205].update(lat=28.575817, lon=77.198079)

    run = defaultdict(list)                     # (line, u, v) -> running minutes, dwell included at u
    tph = defaultdict(lambda: np.zeros(24))     # (line, u, v) -> trains per hour, weekday timetable
    services = {}                               # route pattern -> station order, for line pages
    trip_info = trips.set_index("trip_id")
    for tid, g in stt.groupby("trip_id", sort=False):
        info = trip_info.loc[tid]
        if info.service_id not in ("weekday", "saturday"):
            continue
        ids, arr, dep = g.stop_id.to_numpy(), g.arr.to_numpy(), g.dep.to_numpy()
        line = info.color
        key = info.route_long_name
        if key not in services or len(services[key]["stops"]) < len(ids):
            services[key] = dict(line=line, name=key.split("_", 1)[1].strip(), stops=[int(x) for x in ids],
                                 shape=info.shape_id)
        for k in range(len(ids) - 1):
            e = (line, int(ids[k]), int(ids[k + 1]))
            run[e].append((arr[k + 1] - dep[k]) / 60 + (dep[k] - arr[k]) / 60)
            if info.service_id == "weekday":
                tph[e][(dep[k] // 3600) % 24] += 1
    edges = {e: float(np.median(v)) for e, v in run.items()}
    fix_positions(stations, lambda a, b: next(t for (_, p, q), t in edges.items() if (p, q) == (a, b)))
    # the public timetable lists some directions with far fewer trains than the other (the Red
    # Line's Rithala - Dilshad Garden trains are mostly missing), though metro lines run the same
    # service both ways: each stretch takes the fuller of its two directions
    sym = {}
    for (line, u, v) in edges:
        a_, b_ = tph.get((line, u, v), np.zeros(24)), tph.get((line, v, u), np.zeros(24))
        sym[(line, u, v)] = np.maximum(a_, b_)
    return stations, edges, sym, services


# ---------------------------------------------------------------- 2. gate codes -> stations
def match_gates(stations, edges):
    on_line = defaultdict(set)
    for (line, u, v) in edges:
        on_line[line] |= {u, v}
    idx = pd.read_excel(W / "gates_sep2024_feb2025.xlsx", "Index")
    by_name = {stations[i]["name"]: i for i in stations}
    code_to = {c: by_name[n] for c, n in ALIAS.items() if n in by_name}
    report = []
    for r in idx.itertuples():
        if r._4 in code_to:
            report.append(dict(code=r._4, line=LINE_OF_GATE.get(r.linename), gate_name=r._3,
                               station=stations[code_to[r._4]]["name"], score=100, used=True))
            continue
        line = LINE_OF_GATE.get(r.linename)
        cands = {norm(stations[i]["name"]): i for i in on_line.get(line, ())}
        best, score = None, 0
        for q in (r._3, r.sitename):
            hit = process.extractOne(norm(str(q)), list(cands), scorer=fuzz.WRatio)
            if hit and hit[1] > score:
                best, score = cands[hit[0]], hit[1]
        if score >= 80:
            code_to[r._4] = best
        report.append(dict(code=r._4, line=line, gate_name=r._3, station=stations[best]["name"] if best else None,
                           score=round(score), used=score >= 80))
    return code_to, report


# ---------------------------------------------------------------- 3. typical entries and exits
def gate_profiles(code_to):
    x = pd.ExcelFile(W / "gates_sep2024_feb2025.xlsx")
    hcols = [f"HR{h}" for h in HOURS]
    frames = {}
    for kind in ("entry", "exit"):
        parts = []
        for sh in x.sheet_names:
            if sh.endswith("_" + kind):
                d = pd.read_excel(x, sh)
                for h in hcols:
                    if h not in d:
                        d[h] = 0
                parts.append(d[["businessday", "station code"] + hcols])
        d = pd.concat(parts)
        d["sid"] = d["station code"].map(code_to)
        frames[kind] = d
    ent = frames["entry"]
    day = ent.groupby("businessday")[hcols].sum().sum(axis=1)
    dates = pd.to_datetime(day.index)
    dtype = pd.Series(np.where(dates.weekday == 6, 2, np.where(dates.weekday == 5, 1, 0)), index=day.index)
    # holidays: weekdays far below the month's usual weekday
    month = dates.to_period("M")
    wk = day[(dtype == 0).to_numpy()]
    med = wk.groupby(pd.to_datetime(wk.index).to_period("M")).median()
    for d0, v in day.items():
        if dtype[d0] == 0 and v < 0.75 * med[pd.Timestamp(d0).to_period("M")]:
            dtype[d0] = 2
    out = {}
    unmatched = {}
    for kind, d in frames.items():
        miss = d[d.sid.isna()]
        unmatched[kind] = int(miss[hcols].to_numpy().sum())
        d = d.dropna(subset=["sid"])
        d = d.assign(dt=d.businessday.map(dtype), sid=d.sid.astype(int))
        g = d.groupby(["dt", "sid", "businessday"])[hcols].sum().groupby(["dt", "sid"]).mean()
        out[kind] = g
    ndays = dtype.value_counts().to_dict()
    total = float(day.sum())
    return out, ndays, unmatched, total, {str(k): int(v) for k, v in day.items()}, dtype


# ---------------------------------------------------------------- 4. destination shares
def od_shares(code_to, sids):
    od = pd.read_csv(W / "od_apr2023.csv", index_col=0)
    od.columns = [c.split(".")[0] for c in od.columns]
    od = od.T.groupby(level=0).sum().T.groupby(level=0).sum()
    pos = {s: k for k, s in enumerate(sids)}
    n = len(sids)
    M = np.zeros((n, n))
    lost = 0.0
    for o in od.index:
        so = code_to.get(o)
        for dcode, v in od.loc[o].items():
            if not np.isfinite(v) or v <= 0:
                continue
            sd = code_to.get(dcode)
            if so in pos and sd in pos:
                M[pos[so], pos[sd]] += v
            else:
                lost += v
    return M, float(np.nansum(od.to_numpy())), lost


def ipf(seed, rows, cols, iters=40):
    T = seed.copy()
    for _ in range(iters):
        rs = T.sum(1)
        T *= np.where(rs > 0, rows / np.maximum(rs, 1e-9), 0)[:, None]
        cs = T.sum(0)
        T *= np.where(cs > 0, cols / np.maximum(cs, 1e-9), 0)[None, :]
    return T


# ---------------------------------------------------------------- 5. quickest paths
def paths(sids, edges, walks=()):
    adj = defaultdict(list)
    for (line, u, v), t in edges.items():
        adj[u].append((v, line, t))
    for a, b, t, _ in walks:                    # walkways between stations: a change of line, no train
        adj[a].append((b, "WALK", t)); adj[b].append((a, "WALK", t))
    out = {}
    for s in sids:
        # state: (station, line); a change of line at a station costs CHANGE_MIN
        best = {}
        pq = [(0.0, s, None, ())]
        while pq:
            t, u, line, path = heapq.heappop(pq)
            if (u, line) in best:
                continue
            best[(u, line)] = (t, path)
            for v, l2, dt in adj[u]:
                pen = CHANGE_MIN if (line is not None and l2 != line and l2 != "WALK") else 0.0
                if (v, l2) not in best:
                    heapq.heappush(pq, (t + dt + pen, v, l2, path + ((l2, u, v, t + pen),)))
        per = {}
        alts = defaultdict(list)
        for (u, line), (t, path) in best.items():
            if u != s and (u not in per or t < per[u][0]):
                per[u] = (t, path)
            if u != s:
                alts[u].append((t, path))
        if SPLIT_MIN > 0:                       # every way of arriving (by a different last line) within SPLIT_MIN of the quickest, weighted exp(-extra / 2)
            for u, lst in alts.items():
                t0 = per[u][0]
                near = [(t, p) for t, p in lst if t - t0 <= SPLIT_MIN]
                w = np.array([np.exp(-(t - t0) / 2) for t, _ in near])
                per[u] = (t0, near[0][1], [(t, p, float(x)) for (t, p), x in zip(near, w / w.sum())])
        out[s] = per
    return out


def main():
    stations, edges, tph, services = network()
    code_to, report = match_gates(stations, edges)
    prof, ndays, unmatched, total, daily, dtype = gate_profiles(code_to)
    sids = sorted({s for s in code_to.values()})
    pos = {s: k for k, s in enumerate(sids)}
    M, od_total, od_lost = od_shares(code_to, sids)
    P = M / np.maximum(M.sum(1, keepdims=True), 1)          # where each station's riders go
    print(f"stations {len(stations)}, stretches {len(edges)}, gate codes matched {len(code_to)}/{len(report)}",
          file=sys.stderr)
    qp = paths(sids, edges, walk_links(stations))

    E = {dt: np.zeros((len(sids), 24)) for dt in (0, 1, 2)}
    X = {dt: np.zeros((len(sids), 24)) for dt in (0, 1, 2)}
    for kind, A in (("entry", E), ("exit", X)):
        for (dt, sid), row in prof[kind].iterrows():
            if sid in pos:
                A[dt][pos[sid]] = row.to_numpy()

    # every station pair's path as rows of (pair, stretch, minutes from entry): one table, so each
    # hour's flows are spread onto the stretches in one step
    ekeys = list(edges)
    eix = {e: k for k, e in enumerate(ekeys)}
    n = len(sids)
    P_pair, P_edge, P_t0, P_w = [], [], [], []
    tt_pair = np.full(n * n, np.nan)
    for i, o in enumerate(sids):
        per = qp[o]
        for j, d in enumerate(sids):
            if d in per:
                tt, path = per[d][0], per[d][1]
                options = per[d][2] if len(per[d]) > 2 else [(tt, path, 1.0)]
                tt_pair[i * n + j] = sum(wt * t for t, _, wt in options)
                for _, path, wt in options:
                    for (line, u, v, t0) in path:
                        if line == "WALK":
                            continue
                        P_pair.append(i * n + j); P_edge.append(eix[(line, u, v)]); P_t0.append(t0); P_w.append(wt)
    P_pair, P_edge, P_t0, P_w = np.array(P_pair), np.array(P_edge), np.array(P_t0), np.array(P_w)
    has = np.isfinite(tt_pair)
    load = {dt: np.zeros((len(ekeys), 24)) for dt in (0, 1, 2)}
    pred_exit = {dt: np.zeros((n, 24)) for dt in (0, 1, 2)}
    wsum = tsum = 0.0
    for dt in (0, 1, 2):
        for h in HOURS:
            rows = E[dt][:, h]
            if rows.sum() < 1:
                continue
            cols = 0.5 * X[dt][:, h] + 0.5 * X[dt][:, (h + 1) % 24]
            cols = cols * rows.sum() / max(cols.sum(), 1)
            T = ipf(P * rows[:, None] + 1e-6, rows, cols).ravel()
            T[~has] = 0
            w = T[P_pair] * P_w
            at = h + 0.5 + P_t0 / 60 - 0.5                 # riders entering through hour h, t0 later
            lo = np.floor(at).astype(int); fr = at - lo
            np.add.at(load[dt], (P_edge, lo % 24), w * (1 - fr))
            np.add.at(load[dt], (P_edge, (lo + 1) % 24), w * fr)
            arr = (h + 0.5 + np.nan_to_num(tt_pair) / 60).astype(int) % 24
            np.add.at(pred_exit[dt], (np.arange(n * n) % n, arr), T)
            if dt == 0:
                wsum += T.sum(); tsum += (T * np.nan_to_num(tt_pair)).sum()
    load = {dt: {e: load[dt][k] for k, e in enumerate(ekeys)} for dt in load}

    # an independent check: fit each hour to the station's daily share of exits only (no hourly
    # exits at all), then see how well the paths predict the hourly exits counted at the gates
    blind = np.zeros((n, 24))
    xd = X[0].sum(1)
    for h in HOURS:
        rows = E[0][:, h]
        if rows.sum() < 1:
            continue
        T = ipf(P * rows[:, None] + 1e-6, rows, xd * rows.sum() / max(xd.sum(), 1)).ravel()
        T[~has] = 0
        arr = (h + 0.5 + np.nan_to_num(tt_pair) / 60).astype(int) % 24
        np.add.at(blind, (np.arange(n * n) % n, arr), T)
    ob, bl = X[0].ravel(), blind.ravel()
    kb = ob > 50
    r_blind = float(np.corrcoef(ob[kb], bl[kb])[0, 1])
    err_blind = float(np.median(np.abs(bl[kb] - ob[kb]) / ob[kb]))
    # station totals: April 2023's trips from each station against 2024-25 entries
    r_od = float(np.corrcoef(M.sum(1), E[0].sum(1))[0, 1])

    # validation: hourly exits are only used blended into the fit; compare the exits the paths
    # predict (each trip arriving when it really would) with the exits counted at the gates
    obs, pre = X[0].ravel(), pred_exit[0].ravel()
    keep = obs > 50
    r_exit = float(np.corrcoef(obs[keep], pre[keep])[0, 1])
    err_exit = float(np.median(np.abs(pre[keep] - obs[keep]) / obs[keep]))
    mean_trip = tsum / max(wsum, 1)

    out_edges = []
    for (line, u, v), t in edges.items():
        trains = tph.get((line, u, v), np.zeros(24))
        cap_full = COACHES.get(line, 6) * FULL_PER_COACH
        cap_seat = COACHES.get(line, 6) * SEATS_PER_COACH
        rec = dict(line=line, a=u, b=v, min=round(t, 2), trains=[int(x) for x in trains])
        for dt, key in ((0, "wk"), (1, "sat"), (2, "sun")):
            L = load[dt].get((line, u, v))
            if L is None:
                continue
            # weekends: the timetable is the weekday one, scaled by how much lighter weekends are
            per_train = np.where(trains > 0, L / np.maximum(trains, 1), 0)
            rec[key] = [int(round(x)) for x in L]
            rec[key + "_pt"] = [int(round(x)) for x in per_train]
        out_edges.append(rec)

    shapes = pd.read_csv(G / "shapes.txt").sort_values(["shape_id", "shape_pt_sequence"])
    shp = {k: g[["shape_pt_lat", "shape_pt_lon"]].to_numpy() for k, g in shapes.groupby("shape_id")}

    def simplify(pts, tol=0.00012):                      # Douglas-Peucker, about 12 m
        if len(pts) < 3:
            return pts
        a_, b_ = pts[0], pts[-1]
        d_ = b_ - a_
        nd = np.hypot(*d_) or 1e-12
        dist = np.abs(d_[0] * (pts[:, 1] - a_[1]) - d_[1] * (pts[:, 0] - a_[0])) / nd
        k = int(np.argmax(dist))
        if dist[k] <= tol:
            return np.array([a_, b_])
        return np.vstack([simplify(pts[:k + 1], tol)[:-1], simplify(pts[k:], tol)])

    lines = defaultdict(list)
    for k, s in services.items():
        pts = shp.get(s["shape"])
        path = [[round(float(a_), 5), round(float(b_), 5)] for a_, b_ in simplify(pts)] if pts is not None else None
        lines[s["line"]].append(dict(name=s["name"], stops=s["stops"], path=path))
    used_station = {u for (l, u, v) in edges} | {v for (l, u, v) in edges}
    st_lines = defaultdict(set)
    for (l, u, v) in edges:
        st_lines[u].add(l); st_lines[v].add(l)
    out_st = []
    for sid in sorted(used_station):
        s = dict(stations[sid], lines=sorted(st_lines[sid]))
        if sid in pos:
            k = pos[sid]
            s["entries"] = {key: [int(round(x)) for x in E[dt][k]] for dt, key in ((0, "wk"), (1, "sat"), (2, "sun"))}
            s["exits"] = {key: [int(round(x)) for x in X[dt][k]] for dt, key in ((0, "wk"), (1, "sat"), (2, "sun"))}
        s["codes"] = sorted(c for c, v in code_to.items() if v == sid)
        out_st.append(s)

    wk_days = [v for d, v in daily.items() if dtype[d] == 0]
    out = dict(
        source=dict(gtfs="DMRC GTFS (public timetable)", gates="DMRC hourly station entries and exits, Sep 2024 - Feb 2025",
                    od="DMRC station-to-station trips, April 2023"),
        capacity=dict(seats_per_coach=SEATS_PER_COACH, full_per_coach=FULL_PER_COACH, coaches=COACHES,
                      change_min=CHANGE_MIN),
        lines={k: dict(name=LINE_NAME.get(k, LINE_NAME.get("ORANGE/AIRPORT") if k == "AIRPORT" else k),
                       color=LINE_HEX.get(k, "#666"), coaches=COACHES.get(k), services=v,
                       crowding=k in set(LINE_OF_GATE.values())) for k, v in lines.items()},
        stations=out_st, edges=out_edges,
        check=dict(gate_codes=len(report), gate_codes_matched=len(code_to), unmatched_codes=[r for r in report if not r["used"]],
                   riders_six_months=int(total), riders_unmatched_entries=unmatched["entry"],
                   days=dict(weekday=int(ndays.get(0, 0)), saturday=int(ndays.get(1, 0)), sunday_holiday=int(ndays.get(2, 0))),
                   avg_weekday_riders=int(np.mean(wk_days)) if wk_days else None,
                   od_trips_apr2023=int(od_total), od_trips_not_matched=int(od_lost),
                   exits_hourly_correlation=round(r_exit, 3), exits_hourly_median_error=round(err_exit, 3),
                   exits_blind_correlation=round(r_blind, 3), exits_blind_median_error=round(err_blind, 3),
                   od2023_vs_entries_correlation=round(r_od, 3),
                   mean_trip_minutes=round(mean_trip, 1)),
    )
    OUT_PATH.write_text(json.dumps(out, separators=(",", ":")))
    print(json.dumps(out["check"], indent=1)[:3000], file=sys.stderr)


if __name__ == "__main__":
    main()
