import json
from pathlib import Path

import duckdb
import pytest

from onboard import service as S
from onboard.loader import load_file
from onboard.models import ColumnMapping, FileMapping
from onboard.safety import check_expression, check_model_sql
from onboard.transforms import FieldTransform, ValuePair, compile_expression

ROOT = Path(__file__).resolve().parents[2]
SAMPLES = ROOT / "data" / "samples"
ALL = json.loads((ROOT / "data" / "ground_truth.json").read_text(encoding="utf-8"))
FILES = sorted(k for k in ALL if not k.startswith("_"))


def run_expr(t: FieldTransform, table: str, value: str):
    con = duckdb.connect()
    con.execute(f'CREATE TABLE x AS SELECT ?::VARCHAR AS "{t.source_column or "c"}"', [value])
    return con.execute(f"SELECT {compile_expression(t, table)} FROM x").fetchone()[0]


@pytest.mark.parametrize("t,table,value,expected", [
    (FieldTransform(field="amount", source_column="a", kind="parse_number", strip_chars="₹",
                    thousands_sep=",", decimal_sep="."), "orders", "₹1,234.50", 1234.50),
    (FieldTransform(field="amount", source_column="a", kind="parse_number", thousands_sep=".",
                    decimal_sep=","), "orders", "1.234,50", 1234.50),
    (FieldTransform(field="amount", source_column="a", kind="parse_number", divide_by=100), "orders", "12345", 123.45),
    (FieldTransform(field="last_name", source_column="n", kind="split_name", separator=",", part=0),
     "customers", "Smith, John", "Smith"),
    (FieldTransform(field="first_name", source_column="n", kind="split_name", separator=",", part=1),
     "customers", "Smith, John", "John"),
    (FieldTransform(field="status", source_column="s", kind="map_values",
                    value_map=[ValuePair(source="RFND", target="refunded")]), "orders", "rfnd", "refunded"),
    (FieldTransform(field="phone", source_column="p", kind="phone"), "customers", "+91 98765 43210", "+919876543210"),
    (FieldTransform(field="phone", source_column="p", kind="phone", country_code="91"), "customers", "09876543210", "+919876543210"),
    (FieldTransform(field="phone", source_column="p", kind="phone", country_code="91"), "customers", "91-9876543210", "+919876543210"),
    (FieldTransform(field="phone", source_column="p", kind="phone", country_code="91"), "customers", "9876543210", "+919876543210"),
])
def test_transforms(t, table, value, expected):
    got = run_expr(t, table, value)
    assert (float(got) if isinstance(expected, float) else got) == expected


def test_date_formats():
    t = FieldTransform(field="signup_date", source_column="d", kind="parse_date", date_format="%Y%m%d")
    assert str(run_expr(t, "customers", "20240305")) == "2024-03-05"
    t = FieldTransform(field="order_date", source_column="d", kind="parse_timestamp")
    assert str(run_expr(t, "orders", "2025-01-03T10:20:00+00:00")).startswith("2025-01-03")


@pytest.mark.parametrize("sql", [
    "DROP TABLE customers",
    "SELECT * FROM read_csv('C:/secrets.csv')",
    "SELECT 1; DELETE FROM orders",
    "INSERT INTO orders SELECT * FROM stg_pos_export",
    "SELECT * FROM other_schema_table",
    "COPY orders TO 'out.csv'",
    "ATTACH 'x.db' AS x",
    "SELECT getenv('OPENAI_API_KEY')",
])
def test_safety_blocks_planted_bad_sql(sql):
    assert check_model_sql(sql, {"stg_pos_export", "orders"})


def test_safety_allows_normal_model():
    sql = "WITH u AS (SELECT order_id FROM stg_pos_export) SELECT * FROM u"
    assert check_model_sql(sql, {"stg_pos_export"}) == []


def test_expression_checks():
    assert check_expression("upper(src)", {"src"}) == []
    assert check_expression("(SELECT max(x) FROM t)", {"src"})
    assert check_expression("read_csv('a.csv')", {"src"})


def _truth(name):
    t = ALL[name]
    return FileMapping(target_table=t["table"], columns=[
        ColumnMapping(source_column=c, target_fields=v, confidence=1, reason="reviewed")
        for c, v in t["columns"].items()])


@pytest.fixture
def account(tmp_path):
    S.init(tmp_path / "Ops' workspace")  # an apostrophe in the path once broke the publish step
    a = S.create_account("Northwind Retail", None, "rules", "tester")
    run = S.ingest(a["slug"], [(f, (SAMPLES / f).read_bytes()) for f in FILES], "tester")
    S.drain()
    for f in S.get_run(run["id"])["file_list"]:
        S.update_version(f["version_id"], _truth(f["file_name"]), "tester")
        S.approve_version(f["version_id"], "tester")
    S.drain()
    return a["slug"], run["id"]


def test_end_to_end_with_reviewed_mapping(account):
    slug, run_id = account
    run = S.get_run(run_id)
    assert run["status"] == "succeeded", run["events"]
    assert (run["rows_in"], run["rows_loaded"], run["rows_rejected"]) == (900, 900, 0)
    con = duckdb.connect(str(S.warehouse_path(slug)), read_only=True)
    totals = {k: float(v) for k, v in con.execute("SELECT currency, round(sum(amount),2) FROM orders GROUP BY 1").fetchall()}
    for cur, v in ALL["_expected"]["orders_total_by_currency"].items():
        assert abs(totals[cur] - v) < 0.01
    city = con.execute("SELECT city FROM customers WHERE city LIKE 'K%ln'").fetchone()[0]
    assert city == "Köln"  # latin-1 file decoded correctly
    bad_phones = con.execute("SELECT count(*) FROM customers WHERE phone NOT SIMILAR TO '\\+[0-9]{11,13}'").fetchone()[0]
    assert bad_phones == 0  # every phone normalised to +<country code><number>
    con.close()


def test_same_files_again_reuse_approved_mappings(account):
    slug, _ = account
    run = S.ingest(slug, [(f, (SAMPLES / f).read_bytes()) for f in FILES], "tester")
    S.drain()
    run = S.get_run(run["id"])
    assert run["status"] == "succeeded"
    assert {f["intake"] for f in run["file_list"]} == {"matched"}
    assert all(f["version"] == 1 for f in run["file_list"])  # no new mapping versions
    assert S.get_account(slug)["stats"]["orders"] == 700      # upsert by key, no duplicates


def test_schema_drift_creates_draft_and_quarantines_bad_rows(account):
    slug, _ = account
    nxt = ROOT / "data" / "samples_next" / "pos_export_2027_01.csv"
    run = S.ingest(slug, [(nxt.name, nxt.read_bytes())], "tester")
    S.drain()
    run = S.get_run(run["id"])
    f = run["file_list"][0]
    assert (run["status"], f["source"], f["intake"], f["version"]) == ("needs_review", "pos_export", "drift", 2)
    v = S.get_version(f["version_id"])
    changes = {(c["column"], c["change"]) for c in v["changes"]}
    assert changes == {("Status", "added"), ("Disc %", "added"), ("Sts", "removed")}
    kept = {c["source_column"]: c["target_fields"] for c in v["mapping"]["columns"]}
    assert kept["Amt (INR)"] == ["amount", "currency"]  # approved v1 mapping carried over
    S.approve_version(v["id"], "tester")
    S.drain()
    run = S.get_run(run["id"])
    assert run["status"] == "warning"
    assert (run["rows_in"], run["rows_loaded"], run["rows_rejected"]) == (200, 197, 3)
    q = S.quarantine(slug)
    assert {r[1] for r in q["by_reason"]} == {"order_date", "amount", "order_id"}


def test_file_names_with_dates_map_to_one_source():
    assert S.source_key("pos_export_2027_01.csv") == "pos_export"
    assert S.source_key("POS Export 2027-01-31.xlsx") == "pos_export"
    assert S.source_key("crm_contacts_jan2027.csv") == "crm_contacts"
    assert S.source_key("webshop_orders.csv") == "webshop_orders"


def test_legacy_umlauts_survive_loading():
    df = load_file(SAMPLES / "legacy_customers.csv").df
    assert any("ö" in v or "ü" in v for v in df["ORT"].dropna())


def test_plan_validator_rejects_empty_or_disallowed_values():
    from onboard.transforms import TransformPlan
    from onboard.transforms_ai import plan_problems
    m = FileMapping(target_table="orders", columns=[
        ColumnMapping(source_column="Amt (INR)", target_fields=["amount", "currency"], confidence=1, reason=""),
        ColumnMapping(source_column="Sts", target_fields=["status"], confidence=1, reason="")])
    amount = FieldTransform(field="amount", source_column="Amt (INR)", kind="parse_number")
    status = FieldTransform(field="status", source_column="Sts", kind="map_values",
                            value_map=[ValuePair(source="PAID", target="paid")])
    ok = TransformPlan(table="orders", transforms=[amount, status,
                                                   FieldTransform(field="currency", kind="constant", constant="INR")])
    assert plan_problems(ok, m) == []
    empty = ok.model_copy(update={"transforms": [amount, status, FieldTransform(field="currency", kind="constant")]})
    assert any("needs a value" in p for p in plan_problems(empty, m))
    bad_map = ok.model_copy(update={"transforms": [amount, FieldTransform(
        field="status", source_column="Sts", kind="map_values", value_map=[ValuePair(source="PAID", target="done")]),
        FieldTransform(field="currency", kind="constant", constant="INR")]})
    assert any("not in" in p for p in plan_problems(bad_map, m))
