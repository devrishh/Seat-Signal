"""Check that every raw input needed to rebuild Seat Signal is where the pipeline expects it. Run from deploy: python pipeline/preflight.py
Set TICKETS_CSV and GPS_DIR if your files are elsewhere. Exit code 1 when a required input is missing. The inputs are not in the repo."""
import os
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]


def inputs(root: Path = ROOT, gps_dir: Path | None = None) -> list:
    gps = Path(gps_dir or os.environ.get("GPS_DIR", "D:/data-dtc"))
    tickets = Path(os.environ.get("TICKETS_CSV", root.parent / "October 2026 bus e-ticketing" / "October-Delhi.csv"))
    gtfs = root.parent / "gtfs"
    m, rt = root / "work" / "metro", root / "work" / "runtimes"
    n_gps = len(list(gps.glob("bus_movements_2026_10_??.db"))) if gps.exists() else 0
    n_slices = len(list(rt.glob("d??_??.npz"))) if rt.exists() else 0
    row = lambda name, ok, path, required=True, note="": dict(name=name, ok=bool(ok), path=str(path), required=required, note=note)
    return [
        row("October e-ticket CSV (build_model.py)", tickets.is_file(), tickets),
        row("Delhi bus GTFS, unzipped (build_geometry.py, build_schedule.py)", (gtfs / "stops.txt").is_file(), gtfs),
        row("DMRC GTFS (build_metro.py, build_metro_times.py)", (m / "dmrc_gtfs").is_dir(), m / "dmrc_gtfs"),
        row("DMRC gate entries and exits, Sep 2024 to Feb 2025", (m / "gates_sep2024_feb2025.xlsx").is_file(), m / "gates_sep2024_feb2025.xlsx"),
        row("DMRC trips between stations, April 2023", (m / "od_apr2023.csv").is_file(), m / "od_apr2023.csv"),
        row("Bus GPS databases, 31 days (build_frequency.py)", n_gps >= 31, gps, note=f"{n_gps} of 31 found"),
        row("Stop order for the GPS slices", (rt / "route_stops.json").is_file(), rt / "route_stops.json"),
        row("GPS ride-time slices (build_runtimes.py)", n_slices > 0, rt, required=False, note=f"{n_slices} slices; only needed to rebuild ride times"),
    ]


def main(root: Path = ROOT, gps_dir: Path | None = None) -> int:
    rows = inputs(root, gps_dir)
    for r in rows:
        print(f"{'OK     ' if r['ok'] else 'MISSING'} {r['name']}: {r['path']}{' (' + r['note'] + ')' if r['note'] else ''}")
    bad = [r for r in rows if r["required"] and not r["ok"]]
    print(f"\n{len(bad)} required input(s) missing." if bad else "\nEvery required input is in place.")
    return 1 if bad else 0


if __name__ == "__main__":
    sys.exit(main())
