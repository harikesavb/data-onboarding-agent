"""Target data contract, loaded from config/contract.yml."""

from __future__ import annotations

import os
import re
from pathlib import Path

import yaml

ROOT = Path(__file__).resolve().parents[2]
CONTRACT_PATH = Path(os.getenv("CONTRACT_PATH", ROOT / "config" / "contract.yml"))

_IDENT = re.compile(r"^[a-z][a-z0-9_]*$")


def load_contract(path: Path = CONTRACT_PATH) -> dict:
    data = yaml.safe_load(path.read_text(encoding="utf-8"))
    for table, spec in data["tables"].items():
        names = [table, spec["key"], spec["key_column"], *spec["fields"]]
        bad = [n for n in names if not _IDENT.match(n)]
        if bad:
            raise ValueError(f"contract: invalid names {bad} (use lower_snake_case)")
        if spec["key"] not in spec["fields"]:
            raise ValueError(f"contract: key {spec['key']!r} is not a field of {table}")
    return data


CONTRACT = load_contract()
_T = CONTRACT["tables"]

TABLES: tuple[str, ...] = tuple(_T)
TARGET_SCHEMA: dict[str, dict[str, str]] = {
    t: {f: s.get("description", "") for f, s in spec["fields"].items()} for t, spec in _T.items()}
FIELD_TYPES: dict[str, dict[str, str]] = {
    t: {f: s["type"] for f, s in spec["fields"].items()} for t, spec in _T.items()}
REQUIRED: dict[str, set[str]] = {
    t: {f for f, s in spec["fields"].items() if s.get("required")} for t, spec in _T.items()}
ACCEPTED: dict[str, dict[str, list[str]]] = {
    t: {f: list(s["accepted_values"]) for f, s in spec["fields"].items() if s.get("accepted_values")}
    for t, spec in _T.items()}
ID_FIELD: dict[str, str] = {t: spec["key"] for t, spec in _T.items()}
KEY_COLUMN: dict[str, str] = {t: spec["key_column"] for t, spec in _T.items()}

# Used in AI instructions.
STATUS_VALUES = ACCEPTED.get("orders", {}).get("status", [])
CURRENCY_VALUES = ACCEPTED.get("orders", {}).get("currency", [])


def fields_of(table: str) -> list[str]:
    return list(TARGET_SCHEMA[table])


def schema_as_text() -> str:
    """Readable description of the target tables (for the AI mapper)."""
    lines = []
    for table, fields in TARGET_SCHEMA.items():
        lines.append(f"Table `{table}`:")
        for name, desc in fields.items():
            extra = []
            if name in REQUIRED[table]:
                extra.append("required")
            if name in ACCEPTED[table]:
                extra.append("one of " + ", ".join(ACCEPTED[table][name]))
            lines.append(f"  - {name}: {desc}" + (f" ({'; '.join(extra)})" if extra else ""))
    return "\n".join(lines)
