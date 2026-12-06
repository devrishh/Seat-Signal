import csv
import io
from fastapi.testclient import TestClient
from backend.app import app
from backend.loadexport import COLUMNS, rows, to_csv

c = TestClient(app)


def parsed(text):
    lines = [x for x in text.splitlines() if not x.startswith("#")]
    return list(csv.reader(io.StringIO("\n".join(lines))))


def test_csv_metro_weekday_all_lines():
    r = c.get("/api/load.csv?mode=metro&day=weekday")
    assert r.status_code == 200 and r.headers["content-type"].startswith("text/csv")
    t = parsed(r.text)
    assert t[0] == COLUMNS and all(len(x) == len(COLUMNS) for x in t)
    names = {x[1] for x in t[1:]}
    assert "BLUE" in names and "AIRPORT" not in names and "AQUA" not in names
    assert any(x[6] == "Yamuna Bank" for x in t[1:])


def test_csv_bus_needs_id():
    assert c.get("/api/load.csv?mode=bus&day=weekday").status_code == 400


def test_csv_bus_row_count_and_estimate_columns():
    t = parsed(c.get("/api/load.csv?mode=bus&id=717AUP&day=weekday").text)
    from backend.app import load_map
    j = load_map(mode="bus", id="717AUP", day="weekday")
    assert len(t) - 1 == len(j["times"]) * (len(j["stops"]) - 1)
    assert t[0] == COLUMNS and all(len(x) == len(COLUMNS) for x in t)


def test_csv_quotes_names_that_have_commas_and_quotes():
    fake = dict(id="X1", route={}, stops=['Stop, "A" & B', "राजीव चौक"], times=[540], index=[[50]], load=[[3.0]], buses=[2.0], share=0.04,
                per_bus=[[37.5]], pct_capacity=[[54]], level_cap=[["Moderate"]], estimate=True)
    text = to_csv(rows("bus", "X1", "weekday", load=lambda **k: fake, level=lambda x: "Moderate", full=lambda k: 2400))
    t = parsed(text)
    assert t[1][6] == 'Stop, "A" & B' and t[1][7] == "राजीव चौक" and t[1][0] == "bus"


def test_csv_first_line_is_the_header_so_pandas_and_spreadsheets_read_it():
    first = c.get("/api/load.csv?mode=metro&id=BLUE&day=weekday").text.splitlines()[0]
    assert first == ",".join(COLUMNS)


def test_csv_columns_name_the_estimates():
    assert "est_riders_half_hour" in COLUMNS and "est_on_board" not in COLUMNS
    assert "level_cap" in COLUMNS and "pct_capacity_kind" in COLUMNS
    t = parsed(c.get("/api/load.csv?mode=bus&id=717AUP&day=weekday").text)
    kinds = {x[COLUMNS.index("pct_capacity_kind")] for x in t[1:]}
    assert kinds == {"estimate"}
    t = parsed(c.get("/api/load.csv?mode=metro&id=BLUE&day=weekday").text)
    assert {x[COLUMNS.index("pct_capacity_kind")] for x in t[1:]} == {"of a full train"}
