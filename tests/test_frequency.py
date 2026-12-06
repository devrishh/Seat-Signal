import sqlite3
import numpy as np
from pipeline.build_frequency import trips_per_half_hour

DAY0 = 20000 * 86400 - 19800          # IST midnight of some day, unix seconds


def feed(rows):
    con = sqlite3.connect(":memory:")
    con.execute("create table vehicle_feed (vehicle_id text, lat real, lng real, speed real, route_id text, trip_id text, timestamp text, date text, time text)")
    for veh, route, trip, t in rows:
        con.execute("insert into vehicle_feed values (?,?,?,?,?,?,?,?,?)", (veh, 28.6, 77.2, 0, route, trip, str(DAY0 + int(t * 3600)), "", ""))
    return con


def test_trips_per_half_hour_counts_by_middle_ping():
    con = feed([
        ("v1", "1.0", "tA", 9 + 5 / 60), ("v1", "1.0", "tA", 9 + 20 / 60),     # middle 9:12, slot 18
        ("v2", "1.0", "tB", 9 + 10 / 60), ("v2", "1.0", "tB", 9 + 25 / 60),    # middle 9:17, slot 18
        ("v3", "1.0", "tC", 9 + 40 / 60), ("v3", "1.0", "tC", 9 + 50 / 60),    # middle 9:45, slot 19
        ("v4", "1.0", "", 9.2), ("v4", "1.0", "", 9.3),                        # no trip id: ignored
        ("v5", "99.0", "tD", 9.2), ("v5", "99.0", "tD", 9.3),                  # route we don't know: ignored
        ("v6", "1.0", "tE", 25.0), ("v6", "1.0", "tE", 25.5),                  # next day: ignored
    ])
    out = trips_per_half_hour(con, {"1": "102ADOWN"}, DAY0)
    assert list(out) == ["102ADOWN"]
    a = out["102ADOWN"]
    assert a.shape == (48,) and a[18] == 2 and a[19] == 1 and a.sum() == 3
