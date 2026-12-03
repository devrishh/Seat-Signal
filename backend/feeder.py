"""The planned metro feeder buses (data/feeder_plan.json, pipeline/build_feeder.py), run as if they existed.

Only for the preview ("how the app would work once the 500 feeder buses run") and the planner page: nothing
here is live. Each route's timetable follows the plan itself: buses from 6 am to 10 pm, every `headway_peak`
minutes in the peaks and `headway_offpeak` otherwise, a trip taking the plan's round-trip time (minus a
layover at each end) split between the way out and the way back by their lengths.
"""
from __future__ import annotations

import json
import math
from pathlib import Path

M_PER_DEG = 111195


def _km(a, b):
    return math.hypot(a[0] - b[0], (a[1] - b[1]) * math.cos(math.radians(a[0]))) * M_PER_DEG / 1000


class Feeder:
    def __init__(self, root: Path):
        p = root / "data" / "feeder_plan.json"
        self.plan = json.loads(p.read_text(encoding="utf-8")) if p.exists() else None
        self.routes = {r["id"]: r for r in (self.plan or {}).get("routes", [])}

    def _peak(self, minute: float) -> bool:
        h = (minute % 1440) / 60
        return any(a <= h < b for a, b in self.plan["rules"]["peak_hours"])

    def ride_back(self, r: dict, minute: float) -> float:
        """Minutes from the far end back to the station, at that time of day."""
        cyc = r["cycle_peak_min"] if self._peak(minute) else r["cycle_offpeak_min"]
        lay = self.plan["rules"]["layover_min"]
        return (cyc - 2 * lay) * r["km_back"] / (r["km_out"] + r["km_back"])

    def passes(self, r: dict, m: float) -> list[float]:
        """Every minute of the day a bus heading for the station passes the point `m` metres along the way back."""
        s0, s1 = (h * 60 for h in self.plan["rules"]["service_hours"])
        lay = self.plan["rules"]["layover_min"]
        total = r["stops_back"][-1]["m"] or 1
        t, out = s0 + (r["cycle_peak_min"] - 2 * lay) - self.ride_back(r, s0) + lay, []   # first bus out, then back
        while t <= s1:
            out.append(t + self.ride_back(r, t) * m / total)
            t += r["headway_peak"] if self._peak(t) else r["headway_offpeak"]
        return out

    def next_at(self, r: dict, m: float, minute: float) -> tuple[float, int]:
        """(minute the next bus passes, its headway). After the last bus: the first one tomorrow."""
        ps = self.passes(r, m)
        nxt = next((p for p in ps if p >= minute), ps[0] + 1440)
        return nxt, (r["headway_peak"] if self._peak(nxt) else r["headway_offpeak"])

    def _path_from(self, r: dict, i: int) -> list[list[float]]:
        """The road line from back stop i to the station (the way back cut at the point nearest the stop)."""
        pb, s = r["path_back"], r["stops_back"][i]
        k = min(range(len(pb)), key=lambda j: _km(pb[j], (s["lat"], s["lon"])))
        return [[s["lat"], s["lon"]]] + [list(p) for p in pb[k + 1:]]

    def ride_out(self, r: dict, minute: float) -> float:
        """Minutes from the station to the far end, at that time of day."""
        cyc = r["cycle_peak_min"] if self._peak(minute) else r["cycle_offpeak_min"]
        return (cyc - 2 * self.plan["rules"]["layover_min"]) * r["km_out"] / (r["km_out"] + r["km_back"])

    def leaves(self, r: dict, minute: float) -> tuple[float, int]:
        """(minute the next bus leaves the station, its headway). After the last bus: the first one tomorrow."""
        s0, s1 = (h * 60 for h in self.plan["rules"]["service_hours"])
        t = s0
        while t <= s1:
            if t >= minute:
                return t, (r["headway_peak"] if self._peak(t) else r["headway_offpeak"])
            t += r["headway_peak"] if self._peak(t) else r["headway_offpeak"]
        return s0 + 1440, (r["headway_peak"] if self._peak(s0) else r["headway_offpeak"])

    def nearest(self, rid: str | None, at: tuple[float, float], way: str, max_km: float = 0.6, min_m: float = 1000):
        """(route, stop index, km) of the stop nearest `at`, within max_km and at least min_m of road from the
        station, on one route or on any ("any"); way "back" is towards the station, "out" away from it."""
        best = None
        for r in (self.routes.values() if rid == "any" else [self.routes[rid]] if rid in self.routes else []):
            st = r["stops_back"] if way == "back" else r["stops"]
            for i, s in enumerate(st):
                if (st[-1]["m"] - s["m"] if way == "back" else s["m"]) < min_m:
                    continue
                k = _km(at, (s["lat"], s["lon"]))
                if k <= max_km and (best is None or k < best[2]):
                    best = (r, i, k)
        return best

    def far_out(self, stations, other_than: int | None = None) -> dict | None:
        """The outbound stop furthest from every metro station (another station's feeder): a place only a feeder reaches."""
        best = None
        for r in self.routes.values():
            if r["station_id"] == other_than:
                continue
            for i, s in enumerate(r["stops"]):
                if s["m"] < 1500:
                    continue
                k = min((_km((s["lat"], s["lon"]), q) for q in stations), default=0)
                if best is None or k > best[0]:
                    best = (k, dict(lat=s["lat"], lon=s["lon"], route=r["id"], station=r["station"], n=i + 1))
        return best and best[1]

    @staticmethod
    def _along(path, f: float) -> list[float]:
        """The point a fraction f of the way along a line (by length)."""
        seg = [_km(path[j], path[j + 1]) for j in range(len(path) - 1)]
        left = max(0.0, min(1.0, f)) * sum(seg)
        for j, k in enumerate(seg):
            if left <= k and k:
                g = left / k
                return [round(path[j][0] + (path[j + 1][0] - path[j][0]) * g, 6), round(path[j][1] + (path[j + 1][1] - path[j][1]) * g, 6)]
            left -= k
        return list(path[-1])

    def _starts(self, r: dict, s0: float) -> list[float]:
        """Every trip's start (from s0, on the route's headways) until service ends."""
        out, t = [], s0
        while t <= self.plan["rules"]["service_hours"][1] * 60:
            out.append(t)
            t += r["headway_peak"] if self._peak(t) else r["headway_offpeak"]
        return out

    def buses_now(self, r: dict, minute: float) -> list[dict]:
        """Where each bus would be at `minute` on the plan's timetable: out from the station, or back to it."""
        out = []
        for t in self._starts(r, self.plan["rules"]["service_hours"][0] * 60):
            ride = self.ride_out(r, t)
            if t <= minute < t + ride:
                out.append(dict(zip(("lat", "lon"), self._along(r["path"], (minute - t) / ride)), to=r["towards"], way="out"))
        lay = self.plan["rules"]["layover_min"]
        s0 = self.plan["rules"]["service_hours"][0] * 60
        for t in self._starts(r, s0 + (r["cycle_peak_min"] - 2 * lay) - self.ride_back(r, s0) + lay):
            ride = self.ride_back(r, t)
            if t <= minute < t + ride:
                out.append(dict(zip(("lat", "lon"), self._along(r["path_back"], (minute - t) / ride)), to=f"{r['station']} metro", way="back"))
        return out

    def near(self, at: tuple[float, float], minute: float, km: float = 1.0) -> list[dict]:
        """Feeder routes with a stop within km of `at` (else the three nearest), each with its nearest stop,
        the next bus there each way, and where its buses are now."""
        rows = []
        for r in self.routes.values():
            back = min(range(len(r["stops_back"])), key=lambda i: _km(at, (r["stops_back"][i]["lat"], r["stops_back"][i]["lon"])))
            sb = r["stops_back"][back]
            d = _km(at, (sb["lat"], sb["lon"]))
            nb, hb = self.next_at(r, sb["m"], minute)
            o = min(range(len(r["stops"])), key=lambda i: _km(at, (r["stops"][i]["lat"], r["stops"][i]["lon"])))
            so, total = r["stops"][o], r["stops"][-1]["m"] or 1
            no = next((t + self.ride_out(r, t) * so["m"] / total for t in self._starts(r, self.plan["rules"]["service_hours"][0] * 60)
                       if t + self.ride_out(r, t) * so["m"] / total >= minute), None)
            rows.append(dict(route=r["id"], station=r["station"], towards=r["towards"], km=round(d, 2),
                             stop=dict(lat=sb["lat"], lon=sb["lon"], n=back + 1),
                             to_station=dict(wait=round(nb - minute), every=hb),
                             from_station=dict(wait=None if no is None else round(no - minute)),
                             line=r["path"], line_back=r["path_back"], buses=self.buses_now(r, minute)))
        rows.sort(key=lambda x: x["km"])
        close = [x for x in rows if x["km"] <= km]
        return close[:8] if close else rows[:3]

    def preview(self, rid: str, minute: float, want: float = 5, stations=(), walk_km: float = 1.2) -> dict | None:
        """A stop on the route, at least 1.5 km from its station and further than `walk_km` from every metro
        station (`stations`, (lat, lon)): somewhere the feeder is the way to the metro. Of those, the one whose
        next bus is nearest `want` minutes away."""
        r = self.routes.get(rid)
        if not r:
            return None
        back, total = r["stops_back"], r["stops_back"][-1]["m"]
        far = lambda s: not any(_km((s["lat"], s["lon"]), q) <= walk_km for q in stations)
        pool = [i for i, s in enumerate(back) if total - s["m"] >= 1500]
        pool = [i for i in pool if far(back[i])] or pool       # every stop near a station: show the route anyway
        best = None
        for i in pool:
            s = back[i]
            t, hw = self.next_at(r, s["m"], minute)
            if best is None or abs(t - minute - want) < abs(best[1] - minute - want):
                best = (i, t, hw)
        if best is None:
            return None
        i, t, hw = best
        s = back[i]
        ride = self.ride_back(r, t) * (total - s["m"]) / total
        return dict(route=r["id"], station=r["station"], station_key=f"m{r['station_id']}", towards=r["towards"],
                    stop=dict(lat=s["lat"], lon=s["lon"], n=i + 1, of=len(back)), wait=round(t - minute),
                    every=hw, ride=max(1, round(ride)), stops_left=len(back) - 1 - i,
                    km_left=round((total - s["m"]) / 1000, 1), line=self._path_from(r, i),
                    hours=self.plan["rules"]["service_hours"], peak=self.plan["rules"]["peak_hours"],
                    every_peak=r["headway_peak"], every_offpeak=r["headway_offpeak"], buses=r["buses"])

    def leg(self, rid: str, at: tuple[float, float], minute: float, walk_min_per_km: float, fmt) -> tuple[int, dict] | None:
        """From a point within 600 m of one of the route's stops: (station id, a ride shaped like a planned bus
        option, for metro_options), boarding at the nearest stop at least 1 km from the station."""
        hit = self.nearest(rid, at, "back")
        if not hit:
            return None
        r, i, km = hit
        back, total = r["stops_back"], r["stops_back"][-1]["m"]
        s, walk = back[i], round(km * walk_min_per_km)
        t, hw = self.next_at(r, s["m"], minute + walk)
        ride = max(1, round(self.ride_back(r, t) * (total - s["m"]) / total))
        line = self._path_from(r, i)
        leg = dict(route=dict(id=r["id"], number=r["id"], direction="", ac=True, towards=f"{r['station']} metro", low_data=False, feeder=True),
                   board=f"Feeder stop {i + 1}", board_key=None, alight=f"{r['station']} metro station", alight_key=None,
                   stops=len(back) - 1 - i, depart=fmt(t), arrive=fmt(t + ride), minutes=ride, crowd=None, peak=None,
                   level=None, seat_chance=None, km=round((total - s["m"]) / 1000, 1), time_source="feeder",
                   fare=None, wait=round(t - minute - walk), every=hw, wait_source="feeder",
                   stop_names=[f"Feeder stop {j + 1}" for j in range(i, len(back))] + [f"{r['station']} metro"],
                   profile=[None] * (len(back) - i + 1),        # a new route: no crowd data
                   shape=dict(segments=[line], stops=[[x["lat"], x["lon"]] for x in back[i:]] + [line[-1]], approx=False),
                   misplaced=[])
        return r["station_id"], dict(legs=[leg], minutes=round(t + ride - minute), arrive=fmt(t + ride), walk_start=walk,
                                     walk_start_m=int(round(km * 1000, -1)), walk_end=0, walk_end_m=0, fare=None,
                                     km=leg["km"], wait=leg["wait"], time_source="feeder", _key=())

    def leg_from(self, rid: str, to: tuple[float, float], minute: float, walk_min_per_km: float, fmt) -> tuple[int, dict] | None:
        """The other end: off the metro at the route's station at `minute`, the feeder out to the stop nearest `to`
        (within 600 m), shaped like a planned bus option for metro_options. (station id, option)"""
        hit = self.nearest(rid, to, "out")
        if not hit:
            return None
        r, i, km = hit
        st, total = r["stops"], r["stops"][-1]["m"] or 1
        t, hw = self.leaves(r, minute)
        ride = max(1, round(self.ride_out(r, t) * st[i]["m"] / total))
        pa = r["path"]
        k = min(range(len(pa)), key=lambda j: _km(pa[j], (st[i]["lat"], st[i]["lon"])))
        line = [list(p) for p in pa[:k]] + [[st[i]["lat"], st[i]["lon"]]]
        leg = dict(route=dict(id=r["id"], number=r["id"], direction="", ac=True, towards=r["towards"], low_data=False, feeder=True),
                   board=f"{r['station']} metro station", board_key=None, alight=f"Feeder stop {i + 1}", alight_key=None,
                   stops=i, depart=fmt(t), arrive=fmt(t + ride), minutes=ride, crowd=None, peak=None,
                   level=None, seat_chance=None, km=round(st[i]["m"] / 1000, 1), time_source="feeder",
                   fare=None, wait=round(t - minute), every=hw, wait_source="feeder",
                   stop_names=[f"{r['station']} metro"] + [f"Feeder stop {j + 1}" for j in range(1, i + 1)],
                   profile=[None] * (i + 1),
                   shape=dict(segments=[line], stops=[[x["lat"], x["lon"]] for x in st[:i + 1]], approx=False),
                   misplaced=[])
        return r["station_id"], dict(legs=[leg], minutes=round(t + ride - minute), arrive=fmt(t + ride), walk_start=0,
                                     walk_start_m=0, walk_end=round(km * walk_min_per_km), walk_end_m=int(round(km * 1000, -1)),
                                     fare=None, km=leg["km"], wait=leg["wait"], time_source="feeder", _key=())


if __name__ == "__main__":                       # self-check: the example route answers, a bus comes within a headway
    F = Feeder(Path(__file__).resolve().parent.parent)
    for at in (8 * 60, 13 * 60 + 7, 21 * 60 + 50, 23 * 60):
        p = F.preview("F-108-3", at)
        assert p and 0 <= p["wait"] <= 24 * 60 and p["ride"] > 0 and len(p["line"]) >= 2, p
        print(f"{at // 60:02d}:{at % 60:02d} stop {p['stop']['n']}/{p['stop']['of']}: next in {p['wait']} min, every {p['every']}, {p['ride']} min to {p['station']}")
    s = F.routes["F-108-3"]["stops_back"][2]
    st, x = F.leg("F-108-3", (s["lat"], s["lon"]), 9 * 60, 13.0, lambda m: f"{int(m // 60) % 24:02d}:{int(m % 60):02d}")
    assert st == 108 and x["legs"][0]["minutes"] > 0, x
    print("leg ok:", x["legs"][0]["board"], "->", x["legs"][0]["alight"], x["legs"][0]["depart"], x["legs"][0]["arrive"])
    s = F.routes["F-178-1"]["stops"][6]
    st, x = F.leg_from("any", (s["lat"], s["lon"]), 9 * 60 + 3, 13.0, lambda m: f"{int(m // 60) % 24:02d}:{int(m % 60):02d}")
    l = x["legs"][0]
    assert st == F.routes["F-178-1"]["station_id"] and l["alight"] == "Feeder stop 7" and 0 <= l["wait"] <= l["every"] and l["minutes"] > 0, l
    assert len(l["profile"]) == len(l["stop_names"]), l
    ns = F.near((28.6315, 77.2167), 9 * 60)
    assert ns and ns[0]["km"] <= 1 and all(len(x["buses"]) > 0 for x in ns), [(x["route"], len(x["buses"])) for x in ns]
    print("near ok:", [(x["route"], x["km"], len(x["buses"]), x["to_station"]["wait"]) for x in ns][:4])
    print("leg_from ok:", l["board"], "->", l["alight"], l["depart"], l["arrive"], "wait", l["wait"])
