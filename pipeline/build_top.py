"""Write data/top.json: the 100 busiest stretches of each mode and day type (served by /api/top; computing them live takes ~15 s).
Run after build_frequency.py (bus estimates use it). Usage, from deploy: python pipeline/build_top.py"""
import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
from backend import app as A

out = {}
for mode in ("bus", "metro"):
    for day in ("weekday", "saturday", "sunday"):
        out[f"{mode}|{day}"] = A._top_full(mode, day)
        print(mode, day, len(out[f"{mode}|{day}"]), flush=True)
(ROOT / "data" / "top.json").write_text(json.dumps(out, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
