"""Walking network for Delhi, from an OpenStreetMap extract (.osm.pbf), for /api/walk.

Keeps every way a person can walk on inside the Delhi box: streets of every kind except motorways,
plus footpaths, pedestrian streets, steps, tracks and cycle paths. Leaves out ways marked foot=no or
access=private/no (unless foot is allowed), and roads under construction.
Writes data/walk.npz: lat and lon of every point (int, degrees x 1e5) and where each way starts.
Map data (c) OpenStreetMap contributors, ODbL.

    python -m pip install osmium numpy
    python pipeline/build_walk.py "C:/Seat Signal/dataset/northern-zone-261201.osm.pbf"
"""
import sys, time
import numpy as np
import osmium

W, S, E, N = 76.80, 28.38, 77.55, 28.90          # the same box as osm_extract.py
WALK = {"trunk", "primary", "secondary", "tertiary", "unclassified", "residential", "service", "living_street",
        "trunk_link", "primary_link", "secondary_link", "tertiary_link", "road",
        "pedestrian", "footway", "path", "steps", "track", "cycleway", "corridor"}
NO = {"no", "private"}
OK = {"yes", "designated", "permissive", "official"}

lat, lon, start = [], [], [0]


class H(osmium.SimpleHandler):
    def way(self, w):
        t = w.tags
        if t.get("highway") not in WALK or t.get("area") == "yes":
            return
        foot = t.get("foot")
        if foot in NO or (t.get("access") in NO and foot not in OK):
            return
        try:
            pts = [(n.lat, n.lon) for n in w.nodes]
        except osmium.InvalidLocationError:
            return
        if len(pts) < 2 or not any(S <= a <= N and W <= b <= E for a, b in pts):
            return
        for a, b in pts:
            lat.append(round(a * 1e5)); lon.append(round(b * 1e5))
        start.append(len(lat))


t0 = time.time()
H().apply_file(sys.argv[1], locations=True, idx="flex_mem")
out = sys.argv[2] if len(sys.argv) > 2 else "data/walk.npz"
np.savez_compressed(out, lat=np.array(lat, np.int32), lon=np.array(lon, np.int32), start=np.array(start, np.int32))
print(f"{len(start) - 1} ways, {len(lat)} points -> {out} in {time.time() - t0:.0f} s")
