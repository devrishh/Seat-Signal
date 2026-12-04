"""A second opinion on ride times from the Transport Stack "ETA Calculator for Buses" service.

The service is a journey planner (GET .../journey-planner/multi_modal) that takes two points and
a time and returns bus legs with their own ride times. For one of our ride legs (route, board stop,
alight stop, time) we ask it for the trip between the two stops and read the ride time of the leg on
the same route. Its route ids use the same GTFS naming as ours ("419DOWN").

The API key comes from the TS_ETA_KEY environment variable, or eta_key.txt next to the app (kept out
of git). Without a key, or when the service is slow or down, the check is simply left out.
"""
from __future__ import annotations

import json
import os
import threading
import time
import urllib.parse
import urllib.request
from pathlib import Path

URL = "https://dts-backend.transportstack.in/api/serviceset/journey-planner/multi_modal"
TIMEOUT_S = 20          # the service sometimes takes 20 s; a plan waits only ETA_BUDGET_S, a late answer is cached for the next look
FAIL_S = 90             # a leg the service failed on isn't asked again for this long, so a repeat look doesn't wait on it
CACHE_S = 15 * 60          # the same leg at the same 5-minute time is asked once per 15 minutes
CACHE_MAX = 4000


def _key(root: Path) -> str:
    k = os.environ.get("TS_ETA_KEY", "").strip()
    if not k and (root / "eta_key.txt").exists():
        k = (root / "eta_key.txt").read_text().strip()
    return k


class EtaCalc:
    def __init__(self, root: Path):
        self.key = _key(root)
        self._cache: dict[tuple, tuple[float, dict | None]] = {}
        self._lock = threading.Lock()

    @property
    def on(self) -> bool:
        return bool(self.key)

    def leg(self, rid: str, a: tuple[float, float], b: tuple[float, float], minute: int) -> dict | None:
        """Ride time the service gives for route rid from point a to point b, leaving around `minute`.
        None when the service can't be asked. {'minutes': None, ...} when it answered without that route."""
        if not self.on:
            return None
        m5 = (int(minute) // 5) * 5 % 1440
        ck = (rid, round(a[0], 5), round(a[1], 5), round(b[0], 5), round(b[1], 5), m5)
        now = time.time()
        with self._lock:
            hit = self._cache.get(ck)
            if hit and now - hit[0] < CACHE_S:
                return hit[1]
        q = urllib.parse.urlencode({"src": f"[{a[0]:.6f},{a[1]:.6f}]", "src_type": "place",
                                    "dst": f"[{b[0]:.6f},{b[1]:.6f}]", "dst_type": "place",
                                    "mode": "bus", "time": f"{m5 // 60:02d}:{m5 % 60:02d}:00"})
        try:
            req = urllib.request.Request(f"{URL}?{q}", headers={"x-api-key": self.key, "User-Agent": "SeatSignal/1.0"})
            with urllib.request.urlopen(req, timeout=TIMEOUT_S) as r:
                j = json.loads(r.read().decode("utf-8", "replace"))
        except Exception:
            with self._lock:
                self._cache[ck] = (now - CACHE_S + FAIL_S, None)   # down or slow: no second opinion for a while
            return None
        out = dict(minutes=None, routes=[], departure=None, every=None)
        for opt in j.get("data") or []:
            for leg in (opt.get("directions") or {}).get("routes") or []:
                if leg.get("type") == "walk":
                    continue
                names = leg.get("routes") or []
                out["routes"].extend(n for n in names if n not in out["routes"])
                if out["minutes"] is None and rid in names:
                    out.update(minutes=leg.get("trip_time"), departure=leg.get("departure_time") or None,
                               every=leg.get("frequency") or None)
        with self._lock:
            if len(self._cache) > CACHE_MAX:
                self._cache.clear()
            self._cache[ck] = (now, out)
        return out
