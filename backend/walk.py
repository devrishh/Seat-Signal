"""Walking routes along Delhi's streets and footpaths, for the stop card on Home.

The network is data/walk.npz (pipeline/build_walk.py, from OpenStreetMap, ODbL): every walkable way as a run
of points. A route takes only the ways in a box round the two ends, joins them where they share a point,
and finds the shortest walk (Dijkstra) between the points nearest each end.
"""
from __future__ import annotations

import heapq
import math
from collections import defaultdict
from pathlib import Path

import numpy as np

M_PER_E5 = 1.11195          # metres in 1e-5 degree of latitude
PAD = 0.004                 # look this far (about 450 m) beyond the box round the two ends


class Walk:
    def __init__(self, root: Path):
        self.path = root / "data" / "walk.npz"
        self.on = self.path.exists()
        self._d = None

    def _data(self):
        if self._d is None:
            z = np.load(self.path)
            la, lo, st = z["lat"].astype(np.int64), z["lon"].astype(np.int64), z["start"]
            last = np.zeros(len(la), bool); last[st[1:] - 1] = True        # a way's last point starts no segment
            self._d = (la, lo, np.flatnonzero(~last[:-1]))                  # segment i joins point i and i + 1
        return self._d

    def route(self, a: tuple[float, float], b: tuple[float, float]):
        """Shortest walk from a to b (lat, lon): (metres, [[lat, lon], ...]), or None if no path is found."""
        la, lo, seg = self._data()
        y0, y1 = sorted((a[0], b[0])); x0, x1 = sorted((a[1], b[1]))
        m = ((la[seg] >= (y0 - PAD) * 1e5) & (la[seg] <= (y1 + PAD) * 1e5)
             & (lo[seg] >= (x0 - PAD) * 1e5) & (lo[seg] <= (x1 + PAD) * 1e5))
        s = seg[m]
        if not len(s):
            return None
        kx = math.cos(math.radians((y0 + y1) / 2))
        ka, kb = la[s] * 10**8 + lo[s], la[s + 1] * 10**8 + lo[s + 1]
        w = np.hypot(la[s + 1] - la[s], (lo[s + 1] - lo[s]) * kx) * M_PER_E5
        adj = defaultdict(list)
        for u, v, d in zip(ka.tolist(), kb.tolist(), w.tolist()):
            adj[u].append((v, d)); adj[v].append((u, d))
        keys = np.fromiter(adj, np.int64)
        ny, nx = keys // 10**8, keys % 10**8

        def near(p):                                  # the network point nearest p, and how far p is from it
            d = np.hypot(ny - p[0] * 1e5, (nx - p[1] * 1e5) * kx) * M_PER_E5
            i = int(d.argmin()); return int(keys[i]), float(d[i])

        (sa, da), (sb, db) = near(a), near(b)
        dist, prev, todo = {sa: 0.0}, {}, [(0.0, sa)]
        while todo:
            d, u = heapq.heappop(todo)
            if u == sb:
                break
            if d > dist[u]:
                continue
            for v, e in adj[u]:
                if d + e < dist.get(v, math.inf):
                    dist[v] = d + e; prev[v] = u; heapq.heappush(todo, (d + e, v))
        if sb not in dist:
            return None
        path, u = [sb], sb
        while u != sa:
            u = prev[u]; path.append(u)
        pts = [[a[0], a[1]]] + [[k // 10**8 / 1e5, k % 10**8 / 1e5] for k in reversed(path)] + [[b[0], b[1]]]
        return dist[sb] + da + db, pts


if __name__ == "__main__":                            # self-check: a short walk in Connaught Place follows streets
    W = Walk(Path(__file__).resolve().parent.parent)
    m, pts = W.route((28.6315, 77.2167), (28.6289, 77.2193))
    straight = math.hypot(28.6315 - 28.6289, (77.2167 - 77.2193) * math.cos(math.radians(28.63))) * 111195
    assert straight <= m < 3 * straight and len(pts) > 3, (m, straight, len(pts))
    print(f"{m:.0f} m by street vs {straight:.0f} m straight, {len(pts)} points")
