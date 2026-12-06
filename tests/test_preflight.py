import sys
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "pipeline"))
import preflight as pf


def test_missing_inputs_are_reported_and_fail(tmp_path):
    rows = pf.inputs(root=tmp_path / "deploy", gps_dir=tmp_path / "gps")
    assert rows and all(not r["ok"] for r in rows if r["required"])
    assert pf.main(root=tmp_path / "deploy", gps_dir=tmp_path / "gps") == 1


def test_a_complete_tree_passes(tmp_path):
    root = tmp_path / "deploy"; gps = tmp_path / "gps"
    (root / "work/metro/dmrc_gtfs").mkdir(parents=True); (root / "work/runtimes").mkdir(parents=True); gps.mkdir()
    for f in ("work/metro/gates_sep2024_feb2025.xlsx", "work/metro/od_apr2023.csv", "work/runtimes/route_stops.json", "work/runtimes/d14_06.npz"):
        (root / f).write_text("x")
    (tmp_path / "October 2026 bus e-ticketing").mkdir(); (tmp_path / "October 2026 bus e-ticketing/October-Delhi.csv").write_text("x")
    (tmp_path / "gtfs").mkdir(); (tmp_path / "gtfs/stops.txt").write_text("x")
    for d in range(1, 32):
        (gps / f"bus_movements_2026_10_{d:02d}.db").write_text("x")
    assert pf.main(root=root, gps_dir=gps) == 0
