"""Bus occupancy, an ESTIMATE (PS 5: "turn load into a crowding level, using the capacity of the bus").

The e-tickets are a sample of riders. We scale them to all riders with one assumed share (weekday e-tickets a day over the public daily
ridership), divide by the buses that actually ran (from the bus GPS, else the timetable), and compare with an assumed bus capacity.
Every number here is an assumption written down once, and the API and the pages call the result an estimate.
"""
from __future__ import annotations

from datetime import date

CAPACITY = 70                       # people in a standard 12 m bus: 35 seats + 35 standing at a comfortable density (assumption)
PUBLIC_DAILY_RIDERS = 2_560_000     # DTC riders a day, FY2024-25 (Economic Survey of Delhi 2025-26, as reported). Another source says 14.5 lakh.
SENS = (0.5, 2.0)                   # the real share may be half or double what we assume
BANDS = ((50, "Comfortable"), (85, "Moderate"), (110, "Busy"))      # % of capacity; beyond the last is Packed


def share(daily_totals: dict, holidays: list) -> float:
    """Mean weekday e-tickets a day (Monday to Friday, holidays left out) over the public daily ridership."""
    days = [v for k, v in daily_totals.items() if date.fromisoformat(k).weekday() < 5 and k not in holidays]
    return (sum(days) / len(days)) / PUBLIC_DAILY_RIDERS if days else 0.0


def level_cap(pct):
    if pct is None:
        return None
    for top, name in BANDS:
        if pct < top:
            return name
    return "Packed"


def estimate(load: float, buses, share_: float):
    """load: e-ticket riders on a stretch in a half hour. Returns None without buses or a share; else riders per bus, % of capacity,
    its level, and the range if the share were SENS[1] times (fewer riders per bus) or SENS[0] times (more) what we assume."""
    if not buses or buses <= 0 or share_ <= 0:
        return None
    per = load / share_ / buses
    return dict(per_bus=round(per, 1), pct_capacity=round(per / CAPACITY * 100), level_cap=level_cap(per / CAPACITY * 100),
                per_bus_low=round(per / SENS[1], 1), per_bus_high=round(per / SENS[0], 1))


def buses_per_half_hour(rid: str, d: int, slot: int, freq: dict, schedule: dict):
    """Buses on a route in a half hour (slot 0-47) of day type d (0 weekday, 1 Saturday, 2 Sunday): from the GPS if it saw at least one a day on average,
    else the timetable's departures in that half hour, else None."""
    f = freq.get(rid)
    if f is not None and f[d][slot] >= 1:     # under 1 is a mean over days of a bus seen now and then, not a service
        return float(f[d][slot])
    s = schedule.get(rid)
    if s is not None:
        n = int(((s[0] >= slot * 30) & (s[0] < slot * 30 + 30)).sum())
        if n > 0:
            return float(n)
    return None
