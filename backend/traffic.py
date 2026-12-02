"""Live road traffic from Google, to adjust bus ride times for what the roads are like right now.

Our bus ride times (Transport Stack ETA, else October GPS) already carry the traffic a bus usually meets
at that hour. What they can't know is today: a jam, rain, a closure. So for each bus leg we ask Google's
Routes API twice for the drive along the bus's way (from the boarding stop, through three stops on the
route, to the alighting stop):

  - now, with live traffic, and
  - the same time of day a week ahead, Google's forecast of usual traffic for that hour.

Their ratio says how much slower (or faster) the road is than usual right now; the bus leg's ride time
is scaled by it. Only for trips leaving now: there is no live traffic for a time you plan ahead.

The key is a Google server key (Routes API only), from GOOGLE_ROUTES_KEY or google_routes_key.txt (kept
out of git). Not the browser map key: that one is locked to the site's address and Google refuses it from
a server. Without a key, or when Google refuses or is slow, trips keep their usual times.
Live answers are cached 5 minutes per leg, the usual ones 6 hours per leg and hour.
"""
from __future__ import annotations

import json
import os
import threading
import time
import urllib.error
import urllib.request
from datetime import datetime, timedelta, timezone
from pathlib import Path

URL = "https://routes.googleapis.com/directions/v2:computeRoutes"
TIMEOUT_S = 4
LIVE_S, USUAL_S = 5 * 60, 6 * 3600
LOW, HIGH = 0.75, 2.0        # a factor outside this is more likely a bad route match than traffic
PAUSE_S = 10 * 60             # after Google refuses the key (billing, API off), wait before asking again


def _key(root: Path) -> str:
    k = os.environ.get("GOOGLE_ROUTES_KEY", "").strip()
    f = root / "google_routes_key.txt"
    if not k and f.exists():
        k = (f.read_text(encoding="utf-8").split() or [""])[0]
    return "" if k.startswith("<") else k


class Traffic:
    def __init__(self, root: Path):
        self.key = _key(root)
        self._cache: dict[tuple, tuple[float, float | None]] = {}
        self._lock = threading.Lock()
        self._paused_until = 0.0
        self.last_error: str | None = None

    @property
    def on(self) -> bool:
        return bool(self.key) and time.time() >= self._paused_until

    def _drive(self, pts: list[tuple[float, float]], when: datetime | None) -> float | None:
        """Seconds to drive through pts (first to last, the rest as pass-through points)."""
        ll = lambda p: {"location": {"latLng": {"latitude": round(p[0], 6), "longitude": round(p[1], 6)}}}
        body = {"origin": ll(pts[0]), "destination": ll(pts[-1]), "travelMode": "DRIVE", "routingPreference": "TRAFFIC_AWARE"}
        if len(pts) > 2:
            body["intermediates"] = [dict(ll(p), via=True) for p in pts[1:-1]]
        if when:
            body["departureTime"] = when.strftime("%Y-%m-%dT%H:%M:%SZ")
        req = urllib.request.Request(URL, data=json.dumps(body).encode(), method="POST", headers={
            "Content-Type": "application/json", "X-Goog-Api-Key": self.key, "X-Goog-FieldMask": "routes.duration"})
        try:
            with urllib.request.urlopen(req, timeout=TIMEOUT_S) as r:
                j = json.load(r)
        except urllib.error.HTTPError as e:
            msg = e.read().decode("utf-8", "replace")[:300]
            self.last_error = f"{e.code}: {msg}"
            if e.code in (400, 401, 403):          # key, billing or API problem: stop asking for a while
                self._paused_until = time.time() + PAUSE_S
            return None
        except Exception as e:                        # slow or unreachable: this leg keeps its usual time
            self.last_error = f"{type(e).__name__}: {e}"
            return None
        d = ((j.get("routes") or [{}])[0].get("duration") or "").rstrip("s")
        try:
            return float(d) if d else None
        except ValueError:
            return None

    def _cached(self, key: tuple, ttl: float, fn):
        now = time.time()
        with self._lock:
            hit = self._cache.get(key)
            if hit and now - hit[0] < ttl:
                return hit[1]
        v = fn()
        with self._lock:
            if len(self._cache) > 5000:
                self._cache.clear()
            self._cache[key] = (now, v)
        return v

    def factor(self, pts: list[tuple[float, float]]) -> float | None:
        """Live traffic over usual traffic for the drive through pts, now. None when not known."""
        if not self.on or len(pts) < 2:
            return None
        sig = tuple((round(a, 4), round(b, 4)) for a, b in pts)
        utc = datetime.now(timezone.utc)
        live = self._cached(("live", sig, int(time.time() // LIVE_S)), LIVE_S, lambda: self._drive(pts, None))
        if not live:
            return None
        week = (utc + timedelta(days=7)).replace(second=0, microsecond=0)
        usual = self._cached(("usual", sig, week.weekday(), week.hour), USUAL_S, lambda: self._drive(pts, week))
        if not usual:
            return None
        self.last_error = None
        return min(HIGH, max(LOW, live / usual))
