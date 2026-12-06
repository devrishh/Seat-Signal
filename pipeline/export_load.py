"""Write every load estimate as gzip CSV: all bus routes and all metro lines, for each day type (PS 5 deliverable: an open format).

Usage, from deploy: python pipeline/export_load.py <out dir>       -> load_bus_<day>.csv.gz, load_metro_<day>.csv.gz
"""
import gzip
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from backend import loadexport as LX
from backend.app import ROUTES, METRO, load_map, level, metro_full, _metro_on


def main(out: Path):
    out.mkdir(parents=True, exist_ok=True)
    (out / "README.txt").write_text(LX.NOTE + "\nColumns: " + ", ".join(LX.COLUMNS) + "\n", encoding="utf-8")
    _metro_on()
    lines = [(k, len(l["main"])) for k, l in METRO.lines.items() if l["crowding"]]
    for day in ("weekday", "saturday", "sunday"):
        with gzip.open(out / f"load_metro_{day}.csv.gz", "wt", encoding="utf-8", newline="") as f:
            f.writelines(LX.csv_lines(LX.rows("metro", None, day, load=load_map, level=level, full=metro_full, lines=lines)))
        with gzip.open(out / f"load_bus_{day}.csv.gz", "wt", encoding="utf-8", newline="") as f:
            first = True
            for rid in ROUTES:
                chunk = list(LX.csv_lines(LX.rows("bus", rid, day, load=load_map, level=level, full=metro_full)))
                f.writelines(chunk if first else chunk[1:])               # one header for the whole file
                first = False
        print(day, "done", flush=True)


if __name__ == "__main__":
    main(Path(sys.argv[1]))
