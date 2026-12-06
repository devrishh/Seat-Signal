"""PS 5 checks: /api/load inputs. Run from deploy: python -m pytest tests -q"""
from fastapi.testclient import TestClient
from backend.app import app

c = TestClient(app)


def test_load_bad_day_is_400():
    assert c.get("/api/load?mode=bus&id=717AUP&day=holiday2").status_code == 400


def test_load_holiday_alias():
    r = c.get("/api/load?mode=bus&id=717AUP&day=holiday")
    assert r.status_code == 200 and r.json()["day"] == "sunday"


def test_load_bad_mode_is_400():
    assert c.get("/api/load?mode=tram&id=717AUP").status_code == 400


def test_load_unknown_route_is_404():
    assert c.get("/api/load?mode=bus&id=ZZZ").status_code == 404


def test_load_time_is_clamped_and_checked():
    r = c.get("/api/load?mode=bus&id=717AUP&time=23:59")
    assert r.status_code == 200 and r.json()["now"] == len(r.json()["times"]) - 1
    assert c.get("/api/load?mode=bus&id=717AUP&time=zz").status_code == 400
