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
        r = self.routes.get(rid)
        if not r:
            return None
        back, total = r["stops_back"], r["stops_back"][-1]["m"]
        near = [(i, _km(at, (s["lat"], s["lon"]))) for i, s in enumerate(back) if total - s["m"] >= 1000]
        near = [x for x in near if x[1] <= 0.6]
        if not near:
            return None
        i, km = min(near, key=lambda x: x[1])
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
