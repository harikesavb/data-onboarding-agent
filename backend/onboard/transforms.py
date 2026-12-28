"""Cleaning rules ("transforms") for each target field, and how they compile to DuckDB SQL.

The AI (or the rule baseline) only *chooses* a transform kind and its parameters.
The SQL itself is produced here by code, which keeps it predictable and checkable.
The one escape hatch, `sql_expression`, is checked by the safety module before use.
"""

from __future__ import annotations

from datetime import datetime
from typing import Literal

from pydantic import BaseModel, Field

from .models import FileMapping
from .profile import ColumnProfile, FileProfile
from .schema import FIELD_TYPES, TABLES

Kind = Literal[
    "copy", "lower", "upper", "phone", "parse_date", "parse_timestamp", "parse_number",
    "split_name", "map_values", "constant", "sql_expression",
]


class ValuePair(BaseModel):
    source: str
    target: str


class FieldTransform(BaseModel):
    field: str = Field(description="Target field name")
    source_column: str | None = Field(None, description="Source column; null for constant")
    kind: Kind
    date_format: str | None = Field(None, description="strptime format, e.g. %d/%m/%Y (parse_date/parse_timestamp)")
    strip_chars: str | None = Field(None, description="Characters to remove before parsing a number, e.g. '₹$ '")
    thousands_sep: str | None = Field(None, description="Thousands separator in numbers, e.g. ',' or '.'")
    decimal_sep: str | None = Field(None, description="Decimal separator, '.' or ','")
    divide_by: float | None = Field(None, description="Divide the number by this, e.g. 100 for cents")
    separator: str | None = Field(None, description="split_name: separator between name parts, e.g. ','")
    part: int | None = Field(None, description="split_name: which part (0-based) goes to this field")
    value_map: list[ValuePair] | None = Field(None, description="map_values: source value -> target value")
    constant: str | None = Field(None, description="constant: value for every row")
    country_code: str | None = Field(None, description="phone: default country calling code without '+', e.g. 91")
    expression: str | None = Field(None, description="sql_expression: DuckDB scalar expression; write {src} where the source value goes")


class TransformPlan(BaseModel):
    table: Literal[TABLES]  # type: ignore[valid-type]
    transforms: list[FieldTransform]


def _q(name: str) -> str:
    return '"' + name.replace('"', '""') + '"'


def _lit(value: str) -> str:
    return "'" + value.replace("'", "''") + "'"


def compile_expression(t: FieldTransform, table: str) -> str:
    """DuckDB SQL expression producing the target field, already cast to its type."""
    typ = FIELD_TYPES[table][t.field]
    src = f"nullif(trim({_q(t.source_column)}), '')" if t.source_column else "NULL"
    k = t.kind
    if k == "copy":
        expr = src
    elif k == "lower":
        expr = f"lower({src})"
    elif k == "upper":
        expr = f"upper({src})"
    elif k == "phone":
        d = f"regexp_replace({src}, '[^0-9+]', '', 'g')"
        cc = "".join(ch for ch in (t.country_code or "") if ch.isdigit())
        if cc:  # normalise to international format: +<country code><10-digit number>
            expr = (f"CASE WHEN {d} LIKE '+%' THEN {d} "
                    f"WHEN length({d}) = 10 THEN '+{cc}' || {d} "
                    f"WHEN length({d}) = 11 AND {d} LIKE '0%' THEN '+{cc}' || substr({d}, 2) "
                    f"WHEN length({d}) = {len(cc) + 10} AND {d} LIKE '{cc}%' THEN '+' || {d} "
                    f"ELSE nullif({d}, '') END")
        else:
            expr = f"nullif({d}, '')"
    elif k in ("parse_date", "parse_timestamp"):
        if t.date_format:
            expr = f"try_strptime({src}, {_lit(t.date_format)})"
        else:
            expr = f"try_cast({src} AS TIMESTAMPTZ)"
        expr = f"CAST({expr} AS {typ})"
        return expr
    elif k == "parse_number":
        s = src
        for ch in (t.strip_chars or ""):
            s = f"replace({s}, {_lit(ch)}, '')"
        if t.thousands_sep:
            s = f"replace({s}, {_lit(t.thousands_sep)}, '')"
        if t.decimal_sep and t.decimal_sep != ".":
            s = f"replace({s}, {_lit(t.decimal_sep)}, '.')"
        expr = f"try_cast({s} AS DOUBLE)"
        if t.divide_by and t.divide_by != 1:
            expr = f"({expr} / {float(t.divide_by)})"
    elif k == "split_name":
        sep = t.separator or " "
        expr = f"nullif(trim(split_part({src}, {_lit(sep)}, {(t.part or 0) + 1})), '')"
    elif k == "map_values":
        cases = " ".join(f"WHEN {_lit(p.source.lower())} THEN {_lit(p.target)}" for p in (t.value_map or []))
        expr = f"CASE lower({src}) {cases} ELSE NULL END"
    elif k == "constant":
        expr = _lit(t.constant) if t.constant else "NULL"
    elif k == "sql_expression":
        expr = f"({(t.expression or 'NULL').replace('{src}', src)})"
    else:  # pragma: no cover
        raise ValueError(k)
    return f"try_cast({expr} AS {typ})"


# ---------- Rule baseline: infer transforms from the profile, no AI ----------

DATE_FORMATS = ["%Y-%m-%d", "%d/%m/%Y", "%m/%d/%Y", "%d.%m.%Y", "%Y%m%d", "%b %d %Y", "%d %b %Y",
                "%B %d, %Y", "%d-%m-%Y"]
STATUS_WORDS = {
    "paid": "paid", "completed": "paid", "complete": "paid", "success": "paid", "settled": "paid",
    "refunded": "refunded", "refund": "refunded", "rfnd": "refunded", "returned": "refunded",
    "cancelled": "cancelled", "canceled": "cancelled", "cncl": "cancelled", "void": "cancelled",
    "pending": "pending", "pend": "pending", "processing": "pending", "open": "pending",
}
COUNTRY_WORDS = {"india": "IN", "germany": "DE", "deutschland": "DE", "united states": "US", "usa": "US",
                 "united kingdom": "GB", "uk": "GB"}


def _guess_date_format(samples: list[str]) -> str | None:
    for fmt in DATE_FORMATS:
        try:
            for s in samples:
                datetime.strptime(s, fmt)
            return fmt
        except ValueError:
            continue
    return None  # let DuckDB try ISO timestamps


def _infer(field: str, col: ColumnProfile, table: str, n_fields: int) -> FieldTransform:
    base = {"field": field, "source_column": col.name}
    samples = col.samples
    if n_fields == 2 and field in ("first_name", "last_name"):
        sep = "," if any("," in s for s in samples) else " "
        # "Last, First" when a comma is used; "First Last" when only a space is used
        first_part = "last_name" if sep == "," else "first_name"
        return FieldTransform(**base, kind="split_name", separator=sep, part=0 if field == first_part else 1)
    if field == "currency" and n_fields == 2:  # e.g. "Amt (INR)"
        code = col.name[col.name.find("(") + 1: col.name.find(")")].strip().upper() if "(" in col.name else ""
        return FieldTransform(field=field, kind="constant", constant=code or None)
    if field == "email":
        return FieldTransform(**base, kind="lower")
    if field == "phone":
        codes = [s.split()[0].lstrip("+") for s in samples if s.startswith("+") and " " in s]
        code = max(set(codes), key=codes.count) if codes else None
        return FieldTransform(**base, kind="phone", country_code=code)
    if field in ("signup_date", "order_date"):
        kind = "parse_date" if FIELD_TYPES[table][field] == "DATE" else "parse_timestamp"
        return FieldTransform(**base, kind=kind, date_format=_guess_date_format(samples))
    if field == "amount":
        joined = "".join(samples)
        strip = "".join(sorted({ch for ch in joined if ch in "₹$€£ "}))
        comma_decimal = any(s.count(",") == 1 and s.rsplit(",", 1)[-1].isdigit() and len(s.rsplit(",", 1)[-1]) == 2
                            and "." in s for s in samples)
        divide = 100.0 if "cent" in col.name.lower() else None
        return FieldTransform(**base, kind="parse_number", strip_chars=strip or None,
                              thousands_sep="." if comma_decimal else ",",
                              decimal_sep="," if comma_decimal else ".", divide_by=divide)
    if field == "status":
        values = col.top_values or samples
        pairs = [ValuePair(source=v, target=STATUS_WORDS[v.lower()]) for v in values if v.lower() in STATUS_WORDS]
        return FieldTransform(**base, kind="map_values", value_map=pairs)
    if field == "currency":
        return FieldTransform(**base, kind="upper")
    if field == "country":
        values = col.top_values or samples
        if all(len(v) == 2 for v in values):
            return FieldTransform(**base, kind="upper")
        pairs = [ValuePair(source=v, target=COUNTRY_WORDS[v.lower()]) for v in values if v.lower() in COUNTRY_WORDS]
        return FieldTransform(**base, kind="map_values", value_map=pairs)
    return FieldTransform(**base, kind="copy")


def plan_with_rules(profile: FileProfile, mapping: FileMapping) -> TransformPlan:
    cols = {c.name: c for c in profile.columns}
    out: list[FieldTransform] = []
    for m in mapping.columns:
        for field in m.target_fields:
            out.append(_infer(field, cols[m.source_column], mapping.target_table, len(m.target_fields)))
    return TransformPlan(table=mapping.target_table, transforms=out)
