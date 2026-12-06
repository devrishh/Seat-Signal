"""Delhi Metro for Seat Signal: stations, lines, quickest trips and how crowded each stretch is.

Built by pipeline/build_metro.py into data/metro.json from DMRC's public timetable (GTFS),
hourly entries and exits at every station (Sep 2024 - Feb 2025) and station-to-station trips
(April 2023). Crowding is the typical number of riders on a train on each stretch, in each hour,
against the train's seats and full capacity.
"""
from __future__ import annotations

import heapq
import json
import math
import re
from pathlib import Path

LEVELS = ("comfortable", "moderate", "busy", "packed")
CHANGE_COST = 4.0          # when choosing a route, each change of line counts as this many extra minutes
AIRPORT_COST = 8.0         # the Airport Express has its own, higher fares: used only when clearly quicker
FARE_KM = (2, 5, 12, 21, 32)                      # DMRC fare slabs from 25 Aug 2025
FARE_WEEK = (11, 21, 32, 43, 54, 64)              # Monday to Saturday
FARE_SUNDAY = (11, 11, 21, 32, 43, 54)            # Sundays and national holidays
WALK_LINK_KM = 0.45       # stations this close but on separate networks are linked by a walk
# DMRC's timetable places these beyond a neighbour along their own line (order check: each was farther
# from one neighbour than the two neighbours are from each other); each is put back between them.
MISPLACED = (("Mundka Industrial Area (M.I.A)", "Mundka", "Ghevra Metro station"),
             ("Adarsh Nagar", "Jahangirpuri", "Azadpur"), ("Rajendra Place", "Karol Bagh", "Patel Nagar"))
# DMRC interchanges by walkway between stations further apart than WALK_LINK_KM (the only two among
# all stations of different lines within 1.5 km; the rest are separate stations, so stay unlinked)
INTERCHANGES = (("Punjabi Bagh", "Punjabi Bagh West"), ("Dhaula Kuan", "Durgabai Deshmukh South Campus"))
# The places people name a station by (a town or a nearby landmark), searched along with its own name
AKA = {"Raja Nahar Singh": "Ballabgarh Faridabad", "Escorts Mujesar": "Faridabad Mujesar", "Old Faridabad": "Faridabad",
       "NHPC Chowk": "Faridabad", "Neelam Chowk Ajronda": "Faridabad Ajronda", "Bata Chowk": "Faridabad",
       "Sant Surdas (Sihi)": "Faridabad Sihi", "Sarai": "Faridabad", "Badarpur Border": "Badarpur Faridabad",
       "Mohan Estate": "Faridabad", "Huda City Centre": "Gurugram Gurgaon", "Sikanderpur": "Gurugram Gurgaon",
       "Sikanderpur (Rapid Metro)": "Gurugram Gurgaon", "IFFCO Chowk": "Gurugram Gurgaon", "MG Road": "Gurugram Gurgaon",
       "Gurudronacharya": "Gurugram Gurgaon Guru Dronacharya", "Brigadier Hoshiyar Singh": "Bahadurgarh",
       "Bahadurgarh City": "Bahadurgarh", "Tikri Border": "Bahadurgarh", "Tikri Kalan": "Bahadurgarh",
       "Shaheed Sthal (New Bus Adda)": "Ghaziabad", "Hindon River": "Ghaziabad", "Arthala": "Ghaziabad",
       "Mohan Nagar": "Ghaziabad", "Shyam Park": "Ghaziabad", "Major Mohit Sharma Rajender Nagar": "Ghaziabad",
       "Raj Bagh": "Ghaziabad", "Dilshad Garden": "Ghaziabad", "Kaushambi": "Ghaziabad", "Vaishali": "Ghaziabad",
       "Pari Chowk": "Greater Noida", "Alpha 1": "Greater Noida", "Delta 1": "Greater Noida", "GNIDA Office": "Greater Noida",
       "Depot Station": "Greater Noida", "Knowledge Park": "Greater Noida", "Delhi Aerocity": "airport",
       "IGI Airport": "airport", "Terminal 1- IGI Airport": "airport", "New Delhi": "railway station",
       "Sarai Kale Khan - Nizamuddin": "Nizamuddin railway station", "Anand Vihar": "railway station ISBT",
       "Kashmere Gate": "ISBT", "Delhi Cantt.": "cantonment"}
WALK_CHANGE = 3.0                                 # minutes to walk between platforms when changing lines


def crowd_index(per: float, seats: float, full: float) -> int:
    """0-100 on the same bands as the bus crowd index: comfortable while most riders can sit (under
    35), then by how much of the standing room (about 250 a coach) is taken: a quarter (60), 60%
    (80), all of it (100)."""
    if per < 0.9 * seats:
        return round(35 * per / (0.9 * seats))
    st = (per - 0.9 * seats) / (full - 0.9 * seats)
    if st < 0.25:
        return round(35 + 25 * st / 0.25)
    if st < 0.6:
        return round(60 + 20 * (st - 0.25) / 0.35)
    return round(min(100, 80 + 20 * (st - 0.6) / 0.4))


def level_of(c: float) -> str:
    return "comfortable" if c < 35 else "moderate" if c < 60 else "busy" if c < 80 else "packed"


def _hav(a, b) -> float:
    r = math.pi / 180
    h = math.sin((b[0] - a[0]) * r / 2) ** 2 + math.cos(a[0] * r) * math.cos(b[0] * r) * math.sin((b[1] - a[1]) * r / 2) ** 2
    return 2 * 6371 * math.asin(math.sqrt(h))


def fix_positions(stations: dict, run) -> None:
    """Put the MISPLACED stations back between their neighbours, as far along as the timetable's running
    time says. stations: id -> station; run(a, b): minutes from station id a to b."""
    by_name = {s["name"]: s for s in stations.values()}
    for b, a, c in MISPLACED:
        B, A, C = by_name[b], by_name[a], by_name[c]
        f = run(A["id"], B["id"]) / (run(A["id"], B["id"]) + run(B["id"], C["id"]))
        # shortcut: straight line between the neighbours; fine for these three straight stretches
        B["lat"], B["lon"] = round(A["lat"] + f * (C["lat"] - A["lat"]), 6), round(A["lon"] + f * (C["lon"] - A["lon"]), 6)


def walk_links(stations: dict) -> list[tuple[int, int, float, float]]:
    """(id, id, minutes, km) for stations a short walk apart and the INTERCHANGES walkways."""
    sts, out = list(stations.values()), []
    for i, x in enumerate(sts):
        for y in sts[i + 1:]:
            km = _hav((x["lat"], x["lon"]), (y["lat"], y["lon"]))
            if km <= WALK_LINK_KM:
                out.append((x["id"], y["id"], km))
    by_name = {s["name"]: s for s in stations.values()}
    for a, b in INTERCHANGES:
        x, y = by_name[a], by_name[b]
        out.append((x["id"], y["id"], _hav((x["lat"], x["lon"]), (y["lat"], y["lon"]))))
    return [(a, b, max(3.0, km * 15 + 2), km) for a, b, km in out]


def _norm(x: str) -> str:
    x = x.lower().replace("(rapid metro)", " rapid")
    x = re.sub(r"\bsector\b|\bsec\b", "sec", x)
    return re.sub(r"\s+", " ", re.sub(r"[^a-z0-9 ]", " ", x)).strip()


class Metro:
    def __init__(self, root: Path):
        p = root / "data" / "metro.json"
        self.on = p.exists()
        if not self.on:
            return
        d = json.loads(p.read_text())
        self.check, self.capacity = d["check"], d["capacity"]
        self.stations = {s["id"]: s for s in d["stations"]}
        self.lines = d["lines"]
        self.edges = {(e["line"], e["a"], e["b"]): e for e in d["edges"]}
        # before distances and walking links use the positions (a no-op once metro.json has them)
        fix_positions(self.stations, lambda a, b: next(e["min"] for (_, p, q), e in self.edges.items() if (p, q) == (a, b)))
        tp = root / "data" / "metro_times.json"          # the minute each weekday train leaves each stretch (pipeline/build_metro_times.py)
        self.times = {}
        if tp.exists():
            for k, v in json.loads(tp.read_text()).items():
                ln, u, w = k.split("|")
                self.times[(ln, int(u), int(w))] = v
        self.adj: dict[int, list] = {}
        for (line, a, b), e in self.edges.items():
            e["km"] = _hav((self.stations[a]["lat"], self.stations[a]["lon"]), (self.stations[b]["lat"], self.stations[b]["lon"])) * 1.08
            self.adj.setdefault(a, []).append((b, line, e))
        for s in self.stations.values():
            s["key"] = f"m{s['id']}"
            if s["name"] == "Raja Nahar Singh":
                s["name"] = "Raja Nahar Singh (Ballabgarh)"     # DMRC's own name for it
            s["_n"] = _norm(s["name"])
            s["_a"] = _norm(AKA.get(s["name"].replace(" (Ballabgarh)", ""), ""))     # searched after its name, never before
            s["volume"] = sum(s.get("entries", {}).get("wk", [])) + sum(s.get("exits", {}).get("wk", []))
        self.stations_by_name = {s["name"]: s["id"] for s in self.stations.values()}
        # stations of different lines a short walk apart (Noida Sector 52 and the Aqua Line's
        # Sector 51, the two Sikanderpurs): walking links, so trips can change between them
        for a, b, mins, km in walk_links(self.stations):
            w = dict(min=mins, km=0.0, trains=[0] * 24, walk_m=int(round(km * 1000, -1)))
            self.adj.setdefault(a, []).append((b, "WALK", w))
            self.adj.setdefault(b, []).append((a, "WALK", w))
        for k, ln in self.lines.items():
            ln["key"] = k
            ln["main"] = self._main_services(ln["services"])

    # ------------------------------------------------------------ basics
    @staticmethod
    def _main_services(services):
        """Drop services that only run part of a longer one in the same direction (short trips)."""
        keep = []
        for s in sorted(services, key=lambda x: -len(x["stops"])):
            seq = s["stops"]
            if not any(_is_part(seq, k["stops"]) for k in keep):
                keep.append(s)
        return keep

    def station(self, key) -> dict | None:
        if isinstance(key, str) and key.startswith("m"):
            key = key[1:]
        try:
            return self.stations.get(int(key))
        except (TypeError, ValueError):
            return None

    def search(self, q: str, limit: int = 6) -> list[dict]:
        n = _norm(q)
        if not n:
            return []
        hits = []
        for s in self.stations.values():
            if s["_n"] == n:
                score = -1                                    # the exact name before longer ones that start with it
            elif s["_n"].startswith(n):
                score = 0
            elif f" {n}" in f" {s['_n']}":
                score = 1
            elif n in s["_n"].replace(" ", ""):
                score = 2
            elif f" {n}" in f" {s['_a']}":
                score = 3
            else:
                continue
            hits.append((score, -s["volume"], s))
        hits.sort(key=lambda x: x[:2])
        return [self.brief(s) for _, _, s in hits[:limit]]

    def brief(self, s: dict) -> dict:
        return dict(key=s["key"], name=s["name"], lat=s["lat"], lon=s["lon"], lines=s["lines"],
                    line_names=[self.lines[l]["name"] for l in s["lines"]],
                    line_colors=[self.lines[l]["color"] for l in s["lines"]], volume=s["volume"])

    def near(self, lat: float, lon: float, km: float = 1.0, limit: int = 4) -> list[tuple[dict, float]]:
        out = [(s, _hav((lat, lon), (s["lat"], s["lon"]))) for s in self.stations.values()]
        out = [x for x in out if x[1] <= km]
        return sorted(out, key=lambda x: x[1])[:limit]

    # ------------------------------------------------------------ crowding
    def crowd(self, line: str, a: int, b: int, minute: float, d: int) -> dict | None:
        """How full trains usually are on one stretch at a time of day. d: 0 weekday, 1 Saturday, 2 Sunday."""
        e = self.edges.get((line, a, b))
        key = ("wk", "sat", "sun")[d]
        if e is None or key not in e or not self.lines[line]["crowding"]:
            return None
        x = (minute / 60.0) - 0.5                 # values are hour averages, centred on the half hour
        h0 = math.floor(x)
        f = x - h0
        riders = e[key][h0 % 24] * (1 - f) + e[key][(h0 + 1) % 24] * f
        trains = e["trains"][h0 % 24] * (1 - f) + e["trains"][(h0 + 1) % 24] * f
        if trains < 0.5:
            return dict(riders=round(riders), trains=0, per_train=None, level=None, index=None, seat=None)
        coaches = self.capacity["coaches"].get(line, 6)
        full = coaches * self.capacity["full_per_coach"]
        seats = coaches * self.capacity["seats_per_coach"]
        per = riders / trains
        index = crowd_index(per, seats, full)
        # a seat: likely while riders are fewer than the seats, rare once there are twice as many
        seat = 1 / (1 + math.exp(4 * (per / seats - 1.1)))
        return dict(riders=round(riders), trains=round(trains, 1), per_train=round(per), full=full, seats=seats,
                    level=level_of(index), index=index, seat=round(min(95, max(3, seat * 100))))

    def line_profile(self, key: str, minute: float, d: int) -> list[dict]:
        ln = self.lines[key]
        out = []
        for s in ln["main"]:
            seq = s["stops"]
            stretch = [self.crowd(key, seq[k], seq[k + 1], minute, d) for k in range(len(seq) - 1)]
            out.append(dict(name=s["name"], stops=[self.brief(self.stations[i]) for i in seq], path=s.get("path"),
                            stretches=stretch))
        return out

    def day_curve(self, key: str, d: int) -> list[dict]:
        """For each half hour: the busiest stretch of the line, riders per train and level."""
        out = []
        for m in range(0, 1440, 30):              # 48 half hours, like the bus profiles
            best = None
            for s in self.lines[key]["main"]:
                seq = s["stops"]
                for k in range(len(seq) - 1):
                    c = self.crowd(key, seq[k], seq[k + 1], m, d)
                    if c and c["per_train"] is not None and c["trains"] >= 4 and (best is None or c["per_train"] > best["per_train"]):
                        best = dict(c, a=self.stations[seq[k]]["name"], b=self.stations[seq[k + 1]]["name"])
            out.append(dict(minute=m, **(best or {})))
        return out

    def network_curve(self, d: int) -> list[int]:
        """The metro's crowd index through the day: for each half hour, how full the trains are on the
        stretches people ride, weighted by how many ride each one (so it reads as a typical rider's
        train, on the same bands as the bus index)."""
        if not hasattr(self, "_net"):
            self._net = {}
        if d not in self._net:
            out = []
            for m in range(15, 1440, 30):         # the middle of each half hour
                tot = w = 0.0
                for (line, a, b) in self.edges:
                    c = self.crowd(line, a, b, m, d)
                    if c and c["index"] is not None and c["riders"] > 0:
                        tot += c["index"] * c["riders"]; w += c["riders"]
                out.append(round(tot / w) if w else 0)
            self._net[d] = out
        return self._net[d]

    # ------------------------------------------------------------ trips
    def fare(self, km: float, d: int) -> int:
        k = sum(km > x for x in FARE_KM)
        return (FARE_SUNDAY if d == 2 else FARE_WEEK)[k]

    def _tph(self, line: str, a: int, b: int, minute: float) -> float:
        e = self.edges[(line, a, b)]
        return float(e["trains"][int(minute // 60) % 24])

    def wait(self, line: str, a: int, b: int, minute: float) -> float:
        e = self.edges[(line, a, b)]
        h = int(minute // 60) % 24
        tph = max(e["trains"][h], e["trains"][(h + 1) % 24] if minute % 60 > 40 else 0)
        return 60.0 / tph / 2 if tph >= 1 else math.inf

    def late(self, line: str, a: int, b: int, minute: float) -> str | None:
        """Is boarding this stretch at `minute` close to the last train? The timetable we have counts trains
        per hour, not the last train's minute, so: "last" when it's the last hour trains run on this stretch
        (and past its first half) or after 11 pm; "near" from 10:30 pm, or in the last hour's first half."""
        e = self.edges[(line, a, b)]
        m = minute % 1440
        if m < 4 * 60:                              # after midnight: whatever runs is the very last
            return "last"
        h = int(m // 60)
        last_hour = e["trains"][h] > 0 and e["trains"][(h + 1) % 24] == 0
        if m >= 23 * 60 or (last_hour and m % 60 >= 30):
            return "last"
        if m >= 22 * 60 + 30 or last_hour:
            return "near"
        return None

    def trips(self, o: int, t: int, minute: float, d: int, k: int = 4, slack: float = 45) -> list[dict]:
        """The quickest trip and the real alternatives to it: other ways through the network (another
        interchange, another line), each within `slack` minutes of the quickest. Found by asking again with
        one change of the trips found so far ruled out, then with one of their lines ruled out."""
        first = self.trip(o, t, minute, d)
        if not first:
            return []
        sig = lambda r: tuple((l["line"], l["board_key"]) for l in r["legs"])
        found, queue, tried = {sig(first): first}, [(first, frozenset(), frozenset())], set()
        while queue and len(tried) < 40:
            r, nb, nl = queue.pop(0)
            options = [(nb | {(l["line"], l["ids"][0])}, nl) for l in r["legs"][1:]]          # not that change
            options += [(nb, nl | {l["line"]}) for l in (r["legs"][1:-1] if len(r["legs"]) > 1 else r["legs"])]   # not that line
            for b2, l2 in options:
                if (b2, l2) in tried:
                    continue
                tried.add((b2, l2))
                alt = self.trip(o, t, minute, d, no_board=b2, no_lines=l2)
                if alt and alt["minutes"] <= first["minutes"] + slack:
                    if sig(alt) not in found:
                        found[sig(alt)] = alt
                    queue.append((alt, b2, l2))
        return sorted(found.values(), key=lambda r: (r["minutes"] + CHANGE_COST * r["changes"]))[:k]

    def trip(self, o: int, t: int, minute: float, d: int, no_board=(), no_lines=()) -> dict | None:
        """Quickest metro trip between two stations leaving at `minute`, with waits from trains per hour.
        no_board: (line, station) pairs where you may not get on that line; no_lines: lines not to use."""
        if o == t or o not in self.stations or t not in self.stations:
            return None
        best: dict = {}
        pq = [(minute, 0, 0, o, None, (), minute)]
        n = 0
        while pq:
            _, changes, _, u, line, path, now = heapq.heappop(pq)
            if (u, line) in best:
                continue
            best[(u, line)] = (now, path)
            if u == t:
                break
            for v, l2, e in self.adj.get(u, ()):
                if (v, l2) in best or l2 in no_lines or (l2 != line and (l2, u) in no_board):
                    continue
                if l2 == "WALK":                   # walk to a nearby station; you board there
                    if line is None:
                        continue                   # (start from the nearest station instead)
                    t_board = now
                elif l2 != line:                   # board (or change to) line l2 here
                    w = self.wait(l2, u, v, now) + (WALK_CHANGE if line not in (None, "WALK") else 0)
                    if not math.isfinite(w):
                        continue
                    t_board = now + w
                else:
                    t_board = now
                n += 1
                t_arr = t_board + e["min"]
                ch = changes + (l2 != line and line is not None)
                cost = t_arr + CHANGE_COST * ch + (AIRPORT_COST if l2 == "AIRPORT" and line != "AIRPORT" else 0)
                heapq.heappush(pq, (cost, ch, n, v, l2, path + ((l2, u, v, now, t_board, t_arr),), t_arr))
        hits = [(v[0], v[1]) for (u, _), v in best.items() if u == t]
        if not hits:
            return None
        arrive, path = hits[0] if len(hits) == 1 else min(hits, key=lambda x: x[0] + CHANGE_COST * len({p[0] for p in x[1]}))
        legs, walk_next = [], None
        for (line, u, v, t_at, t_board, t_arr) in path:
            if line == "WALK":
                walk_next = (round(t_arr - t_at), self.edges.get((line, u, v), {}).get("walk_m") or
                             next((e["walk_m"] for v2, l2, e in self.adj[u] if v2 == v and l2 == "WALK"), 0))
                continue
            if not legs or legs[-1]["line"] != line or walk_next:
                legs.append(dict(line=line, stops=[u], wait=round(t_board - t_at - (WALK_CHANGE if legs and not walk_next else 0), 1),
                                 depart=t_board, crowd=[], walk_before=walk_next))
                walk_next = None
            legs[-1]["stops"].append(v)
            legs[-1]["crowd"].append(self.crowd(line, u, v, t_board, d))
            legs[-1]["arrive"] = t_arr
        km = sum(self.edges[(l, u, v)]["km"] for (l, u, v, *_x) in path if l != "WALK")
        out_legs = []
        for lg in legs:
            cs = [c for c in lg["crowd"] if c and c.get("per_train") is not None]
            worst = max(cs, key=lambda c: c["per_train"]) if cs else None
            ln = self.lines[lg["line"]]
            towards = self._towards(lg["line"], lg["stops"][0], lg["stops"][1])
            out_legs.append(dict(
                ids=lg["stops"], walk_before=lg["walk_before"], mode="metro", line=lg["line"], line_name=ln["name"], color=ln["color"], towards=towards,
                board=self.stations[lg["stops"][0]]["name"], alight=self.stations[lg["stops"][-1]]["name"],
                board_key=f"m{lg['stops'][0]}", alight_key=f"m{lg['stops'][-1]}",
                stops=len(lg["stops"]) - 1, stop_names=[self.stations[i]["name"] for i in lg["stops"]],
                points=[[self.stations[i]["lat"], self.stations[i]["lon"]] for i in lg["stops"]],
                wait=lg["wait"], depart=lg["depart"], arrive=lg["arrive"], minutes=round(lg["arrive"] - lg["depart"], 1),
                crowd=worst["index"] if worst else None, level=worst["level"] if worst else None,
                seat=cs[0]["seat"] if cs else None, per_train=worst["per_train"] if worst else None,
                every=round(60 / self._tph(lg["line"], lg["stops"][0], lg["stops"][1], lg["depart"]), 1)
                if self._tph(lg["line"], lg["stops"][0], lg["stops"][1], lg["depart"]) else None,
                km=round(sum(self.edges[(lg["line"], lg["stops"][k], lg["stops"][k + 1])]["km"] for k in range(len(lg["stops"]) - 1)), 1),
                full=worst["full"] if worst else None,
                profile=[(c or {}).get("index") for c in lg["crowd"]],
                levels=[(c or {}).get("level") for c in lg["crowd"]],
                late=self.late(lg["line"], lg["stops"][0], lg["stops"][1], lg["depart"])))
        if path and path[-1][0] == "WALK":       # never end on a walk between stations
            return None
        return dict(legs=out_legs, depart=minute, arrive=arrive, minutes=round(arrive - minute, 1),
                    km=round(km, 1), fare=self.fare(km, d), changes=len(out_legs) - 1)

    def _service(self, line: str, a: int, b: int):
        """The service (stop list) that runs a -> b: a through service first, a short one if that is all there is."""
        for group in (self.lines[line]["main"], self.lines[line]["services"]):
            for sv in group:
                seq = sv["stops"]
                for k in range(len(seq) - 1):
                    if seq[k] == a and seq[k + 1] == b:
                        return seq, k
        return None, -1

    def board(self, sid: int, minute: float, label, ahead: int = 12, back: int = 12) -> list[dict]:
        """The next trains leaving station sid, by direction, and for the first one its whole run as the app's schedule shows it:
        stops from where that train is now to `ahead` stations past sid, each with the seconds until it gets there.
        Times are the DMRC weekday timetable; a station-to-station time is the usual (median) one, so mid-run stops are close, not exact.
        minute = minutes since midnight (with seconds); label(minute) -> "5:42 pm"."""
        out = []
        for (line, a, b), e in self.edges.items():
            if a != sid:
                continue
            dep = sorted({round(t, 1) for t in self.times.get((line, a, b), []) if t >= minute - 0.5})     # one train, not the same timetable row twice
            ln = self.lines[line]
            row = dict(line=line, line_name=ln["name"], color=ln["color"], towards=self._towards(line, a, b),
                       next=[max(0, round((t - minute) * 60)) for t in dep[:3]], run=None)
            seq, k = self._service(line, a, b)
            if dep and seq:
                T = dep[0]
                # minutes from the train's departure at sid to each stop of the service (before it: negative)
                cum = [0.0] * len(seq)
                for j in range(k + 1, len(seq)):
                    cum[j] = cum[j - 1] + self.edges[(line, seq[j - 1], seq[j])]["min"]
                for j in range(k - 1, -1, -1):
                    cum[j] = cum[j + 1] - self.edges[(line, seq[j], seq[j + 1])]["min"]
                lo = k
                while lo > 0 and lo > k - back and (T + cum[lo] - minute) > 0:     # back to where that train is now
                    lo -= 1
                hi = min(len(seq), k + ahead + 1)
                stops = []
                for j in range(lo, hi):
                    sec = round((T + cum[j] - minute) * 60)
                    stops.append(dict(name=self.stations[seq[j]]["name"], sec=sec, eta=round(sec / 60),
                                      time=label(int(T + cum[j])), here=(j == k)))
                passed = [i for i, x in enumerate(stops) if x["sec"] <= 0]
                at = passed[-1] if passed else 0
                row["run"] = dict(stops=stops, at=at, age=-stops[at]["sec"])
            out.append(row)
        out.sort(key=lambda r: (r["line_name"], r["towards"]))
        return out

    def _towards(self, line: str, a: int, b: int) -> str:
        for s in self.lines[line]["main"]:
            seq = s["stops"]
            for k in range(len(seq) - 1):
                if seq[k] == a and seq[k + 1] == b:
                    return self.stations[seq[-1]]["name"]
        for s in self.lines[line]["services"]:
            seq = s["stops"]
            for k in range(len(seq) - 1):
                if seq[k] == a and seq[k + 1] == b:
                    return self.stations[seq[-1]]["name"]
        return ""


def _is_part(seq, longer) -> bool:
    if len(seq) >= len(longer):
        return False
    n = len(seq)
    return any(longer[k:k + n] == seq for k in range(len(longer) - n + 1))
