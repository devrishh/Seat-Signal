import numpy as np
from backend import occupancy as oc


def test_level_cap_bands():
    got = [oc.level_cap(x) for x in (49, 50, 84, 85, 109, 110, None)]
    assert got == ["Comfortable", "Moderate", "Moderate", "Busy", "Busy", "Packed", None]


def test_estimate_scales_with_share():
    e = oc.estimate(10, 2, 0.04)
    assert e["per_bus"] == 125.0 and e["pct_capacity"] == 179 and e["level_cap"] == "Packed"
    assert e["per_bus_low"] == 62.5 and e["per_bus_high"] == 250.0      # a larger share of riders means fewer riders per bus


def test_estimate_none_without_buses():
    assert oc.estimate(10, None, 0.04) is None and oc.estimate(10, 0, 0.04) is None


def test_share_uses_weekdays_only():
    totals = {"2026-10-05": 100000, "2026-10-03": 1, "2026-10-02": 5}        # a Monday, a Saturday, a holiday Friday
    assert oc.share(totals, ["2026-10-02"]) == 100000 / oc.PUBLIC_DAILY_RIDERS


def test_buses_per_half_hour_prefers_gps_then_timetable_then_none():
    gps = np.zeros((3, 48)); gps[0, 18] = 4
    freq = {"R": gps}
    sched = {"R": (np.array([540.0, 550.0, 560.0, 600.0]), None), "S": (np.array([540.0, 550.0, 560.0, 600.0]), None)}
    assert oc.buses_per_half_hour("R", 0, 18, freq, sched) == 4          # GPS wins
    assert oc.buses_per_half_hour("R", 0, 20, freq, sched) == 1          # GPS has none there: the timetable has 600
    assert oc.buses_per_half_hour("S", 0, 18, freq, sched) == 3          # no GPS for the route: the timetable
    assert oc.buses_per_half_hour("S", 0, 30, freq, sched) is None       # neither
    assert oc.buses_per_half_hour("Z", 0, 18, freq, sched) is None


def test_load_bus_has_estimate_fields():
    from fastapi.testclient import TestClient
    from backend.app import app
    j = TestClient(app).get("/api/load?mode=bus&id=717AUP&day=weekday").json()
    t, s = len(j["index"]), len(j["index"][0])
    assert j["estimate"] is True and 0 < j["share"] < 0.2 and j["capacity"] == oc.CAPACITY
    assert len(j["buses"]) == t
    for k in ("per_bus", "pct_capacity", "level_cap", "per_bus_low", "per_bus_high"):
        assert len(j[k]) == t and all(len(row) == s for row in j[k]), k
    at9 = j["pct_capacity"][j["times"].index(540)]
    assert any(x is not None for x in at9)                       # the morning peak has an estimate somewhere on the route


def test_freq_has_the_shape_the_estimate_needs():
    from backend.app import FREQ
    assert all(v.shape == (3, 48) for v in FREQ.values())


def test_fewer_than_one_gps_bus_a_half_hour_is_not_used():
    gps = np.zeros((3, 48)); gps[0, 18] = 0.2            # one trip seen on one day in five: not a bus every half hour
    sched = {"R": (np.array([540.0, 550.0]), None)}
    assert oc.buses_per_half_hour("R", 0, 18, {"R": gps}, sched) == 2          # the timetable
    assert oc.buses_per_half_hour("R", 0, 30, {"R": gps}, sched) is None      # neither has a bus
