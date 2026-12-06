from fastapi.testclient import TestClient
from backend.app import app

c = TestClient(app)
KEYS = {"mode", "route_or_line", "direction", "from_stop", "to_stop", "half_hour_start", "load", "load_unit", "crowd_index", "level", "pct_capacity"}


def key(e):
    return (e["pct_capacity"] if e["pct_capacity"] is not None else -1, e["crowd_index"])


def test_top_bus_sorted_by_crowd_index_and_unique():
    j = c.get("/api/top?mode=bus&day=weekday&n=20").json()
    assert len(j) == 20 and all(KEYS <= set(e) for e in j)
    assert [e["crowd_index"] for e in j] == sorted((e["crowd_index"] for e in j), reverse=True)
    ids = [(e["route_or_line"], e["direction"]) for e in j]
    assert len(set(ids)) == 20


def test_top_bus_is_not_all_thin_sample_artefacts():
    j = c.get("/api/top?mode=bus&day=weekday&n=100").json()
    assert sum(1 for e in j if (e["pct_capacity"] or 0) > 200) < 50


def test_top_json_is_not_stale():
    from backend.app import TOP, _top_full
    for mode, day in (("metro", "weekday"), ("bus", "weekday")):
        assert TOP[f"{mode}|{day}"][:20] == _top_full(mode, day)[:20], "run pipeline/build_top.py"


def test_top_metro_has_blue_in_a_peak():
    j = c.get("/api/top?mode=metro&day=weekday&n=100").json()
    assert len(j) <= 100 and all(e["mode"] == "metro" for e in j)
    assert all(e["route_or_line"] not in ("AIRPORT", "AQUA") for e in j)
    blue = [e for e in j if e["route_or_line"] == "BLUE"]
    assert blue and any("08:00" <= e["half_hour_start"] <= "10:30" or "17:00" <= e["half_hour_start"] <= "20:00" for e in blue)


def test_top_n_is_clamped():
    assert len(c.get("/api/top?mode=metro&day=weekday&n=1000").json()) <= 100
    assert len(c.get("/api/top?mode=metro&day=weekday&n=0").json()) == 1
    assert c.get("/api/top?mode=tram").status_code == 400


def test_top_metro_entries_say_which_direction_index():
    j = c.get("/api/top?mode=metro&day=weekday&n=10").json()
    assert all(isinstance(e["dir"], int) for e in j)


def test_load_metro_has_train_capacity():
    j = c.get("/api/load?mode=metro&id=BLUE&day=weekday").json()
    assert j["capacity"] > 1000


def test_top_bus_entries_carry_route_number_and_capacity_level():
    j = c.get("/api/top?mode=bus&day=weekday&n=5").json()
    assert all(e["number"] and e["level_cap"] in (None, "Comfortable", "Moderate", "Busy", "Packed") for e in j)


def test_top_metro_ignores_stretches_with_under_two_trains_in_the_half_hour():
    j = c.get("/api/top?mode=metro&day=weekday&n=100").json()
    assert j and all(e["trains"] >= 2 for e in j)
    assert not any(e["half_hour_start"] < "05:30" for e in j)           # the first-train half hour had 0.5 trains: 759 people "per train" is an artefact


def test_load_metro_has_trains_per_cell():
    j = c.get("/api/load?mode=metro&id=BLUE&day=weekday").json()
    assert len(j["trains"]) == len(j["times"]) and len(j["trains"][0]) == len(j["stops"]) - 1
