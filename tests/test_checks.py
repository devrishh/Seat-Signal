import sys
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "pipeline"))
import check_load as ck


def test_blue_line_flips():
    b = ck.blue_line_example()
    assert b["flips"] is True
    assert b["morning_heavier"] != b["evening_heavier"]
    top = b["morning"]["towards Noida Electronic City"]
    assert (top["from"], top["to"]) == ("Mayur Vihar Ext", "New Ashok Nagar") and top["index"] >= 70


def test_metro_gate_r_floor():
    g = ck.metro_gate_check()
    assert g["exits_blind_r"] >= 0.8 and g["exits_blind_median_error"] < 0.35


def test_continuity_function_runs():
    n, ok = ck.continuity_ok()
    assert isinstance(n, int) and isinstance(ok, int) and n > 1000 and ok == n


def test_network_flow_is_conserved():
    assert ck.network_conserved() < 1e-6


def test_event_days_reads_the_file_or_says_none(tmp_path):
    assert ck.event_days(tmp_path / "missing.json") == []
    f = tmp_path / "e.json"
    f.write_text('{"days":[{"date":"2026-10-20","type":"weekday","trips":50000,"vs_median_pct":-30}],"day_counts":[1,0,0]}')
    assert ck.event_days(f)[0]["date"] == "2026-10-20"
