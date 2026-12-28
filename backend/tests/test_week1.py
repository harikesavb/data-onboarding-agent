import json
from pathlib import Path

import pytest

from onboard.loader import load_file
from onboard.mapper_rules import map_with_rules
from onboard.models import ColumnMapping, FileMapping, validate_mapping
from onboard.profile import profile_file

ROOT = Path(__file__).resolve().parents[2]
SAMPLES = ROOT / "data" / "samples"
TRUTH = {k: v for k, v in json.loads((ROOT / "data" / "ground_truth.json").read_text(encoding="utf-8")).items()
         if not k.startswith("_")}


def test_legacy_file_encoding_and_delimiter():
    f = load_file(SAMPLES / "legacy_customers.csv")
    assert f.delimiter == ";"
    assert f.encoding in ("cp1252", "latin-1")
    assert "KUNNR" in f.df.columns
    assert len(f.df) == 80


def test_excel_loads_first_sheet():
    f = load_file(SAMPLES / "crm_contacts.xlsx")
    assert f.sheet == "Contacts"
    assert "Contact Name" in f.df.columns


@pytest.mark.parametrize("name", list(TRUTH))
def test_ground_truth_covers_every_column(name):
    f = load_file(SAMPLES / name)
    assert set(f.df.columns) == set(TRUTH[name]["columns"])


def test_profiler_detects_patterns():
    p = profile_file(load_file(SAMPLES / "crm_contacts.xlsx"))
    cols = {c.name: c for c in p.columns}
    assert cols["E-mail Address"].patterns["email"] >= 0.95
    assert cols["E-mail Address"].empty_pct > 0  # some emails were left blank on purpose
    assert cols["Nation"].top_values == ["India"]


def test_rules_map_easy_columns():
    m = map_with_rules(profile_file(load_file(SAMPLES / "webshop_orders.csv")))
    got = {c.source_column: c.target_fields for c in m.columns}
    assert m.target_table == "orders"
    assert got["orderNumber"] == ["order_id"]
    assert got["currencyCode"] == ["currency"]


def test_validate_mapping_catches_problems():
    m = FileMapping(target_table="orders", columns=[
        ColumnMapping(source_column="a", target_fields=["amount"], confidence=0.9, reason=""),
        ColumnMapping(source_column="b", target_fields=["amount", "email"], confidence=0.9, reason=""),
    ])
    problems = validate_mapping(m, ["a", "b", "c"])
    text = " ".join(problems)
    assert "not mapped" in text and "email" in text and "filled by both" in text
