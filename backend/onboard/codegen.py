"""Turn approved mappings + cleaning plans into a dbt project.

Per source:  stg_<source>   every raw row, typed, with a _reject_reason (NULL when the row is fine)
Per table:   <table>        valid rows from all sources, one row per (source, key)
Shared:      rejected_rows  rows that broke the contract or were duplicates, with the reason

The contract tests (unique, not_null, accepted_values) run on the clean tables.
"""

from __future__ import annotations

import json
import re
from dataclasses import dataclass, field
from pathlib import Path

from .schema import ACCEPTED, FIELD_TYPES, ID_FIELD, KEY_COLUMN, REQUIRED, TARGET_SCHEMA
from .transforms import TransformPlan, compile_expression

REF = "__REF__({})"
SRC = "__SRC__({})"


def slug(name: str) -> str:
    stem = Path(name).stem.lower() if "." in name else name.lower()
    return re.sub(r"[^a-z0-9]+", "_", stem).strip("_") or "source"


@dataclass
class Model:
    name: str
    folder: str
    sql: str                         # with placeholders, used for the safety check
    reads: set[str] = field(default_factory=set)

    def plain_sql(self) -> str:
        return re.sub(r"__(?:REF|SRC)__\((\w+)\)", r"\1", self.sql)

    def dbt_sql(self) -> str:
        s = re.sub(r"__REF__\((\w+)\)", r"{{ ref('\1') }}", self.sql)
        return re.sub(r"__SRC__\((\w+)\)", r"{{ source('raw', '\1') }}", s)


def _q(name: str) -> str:
    return '"' + name.replace('"', '""') + '"'


def _lit(v: str) -> str:
    return "'" + v.replace("'", "''") + "'"


def staging_model(source: str, plan: TransformPlan) -> Model:
    table = plan.table
    by_field = {t.field: t for t in plan.transforms}
    inner = ["    __row_id AS _row", f"    {_lit(source)} AS source_system"]
    reasons: list[str] = []
    for f, typ in FIELD_TYPES[table].items():
        t = by_field.get(f)
        inner.append(f"    {compile_expression(t, table) if t else f'CAST(NULL AS {typ})'} AS {f}")
        has_input = bool(t and t.source_column and t.kind != "constant")
        if has_input:
            inner.append(f"    nullif(trim({_q(t.source_column)}), '') AS __in_{f}")
            reasons.append(f"CASE WHEN __in_{f} IS NOT NULL AND {f} IS NULL "
                           f"THEN '{f}: cannot read ' || __in_{f} END")
        if f in REQUIRED[table]:
            cond = f"{f} IS NULL AND __in_{f} IS NULL" if has_input else f"{f} IS NULL"
            reasons.append(f"CASE WHEN {cond} THEN '{f}: missing' END")
        if f in ACCEPTED[table]:
            vals = ", ".join(_lit(v) for v in ACCEPTED[table][f])
            reasons.append(f"CASE WHEN {f} IS NOT NULL AND {f} NOT IN ({vals}) "
                           f"THEN '{f}: not allowed ' || {f} END")
    reason = ("nullif(concat_ws('; ',\n        " + ",\n        ".join(reasons) + "\n    ), '')") if reasons else "NULL"
    cols = ["_row", "source_system", *FIELD_TYPES[table], f"{reason} AS _reject_reason"]
    sql = ("SELECT\n    " + ",\n    ".join(cols) + "\nFROM (\n  SELECT\n" + ",\n".join(inner)
           + f"\n  FROM {SRC.format(source)}\n) AS typed\n")
    return Model(name=f"stg_{source}", folder="staging", sql=sql, reads={source})


def mart_model(table: str, staging: list[Model]) -> Model:
    key, key_col = ID_FIELD[table], KEY_COLUMN[table]
    fields = list(TARGET_SCHEMA[table])
    cols = ", ".join(["source_system", "_row", *fields])
    union = "\n    UNION ALL\n    ".join(
        f"SELECT {cols} FROM {REF.format(m.name)} WHERE _reject_reason IS NULL" for m in staging)
    sql = (f"WITH valid AS (\n    {union}\n)\n"
           f"SELECT\n    source_system || ':' || {key} AS {key_col},\n    source_system,\n    "
           + ",\n    ".join(fields) + ",\n    _row AS _source_row\n"
           f"FROM valid\nQUALIFY row_number() OVER (PARTITION BY source_system, {key} ORDER BY _row) = 1\n")
    return Model(name=table, folder="marts", sql=sql, reads={m.name for m in staging})


def rejected_model(staging_by_table: dict[str, list[Model]]) -> Model:
    parts = []
    for table, models in staging_by_table.items():
        key = ID_FIELD[table]
        for m in models:
            parts.append(
                f"SELECT {_lit(table)} AS target_table, source_system, _row AS source_row, "
                f"CAST({key} AS VARCHAR) AS record_key, _reject_reason AS reason\n"
                f"    FROM {REF.format(m.name)} WHERE _reject_reason IS NOT NULL")
            parts.append(
                f"SELECT {_lit(table)}, source_system, _row, CAST({key} AS VARCHAR), "
                f"'{key}: duplicate of an earlier row'\n"
                f"    FROM (SELECT source_system, _row, {key}, row_number() OVER "
                f"(PARTITION BY source_system, {key} ORDER BY _row) AS n\n"
                f"          FROM {REF.format(m.name)} WHERE _reject_reason IS NULL) AS d WHERE n > 1")
    sql = "\nUNION ALL\n".join(parts) + "\n"
    return Model(name="rejected_rows", folder="marts", sql=sql,
                 reads={m.name for ms in staging_by_table.values() for m in ms})


def build_models(plans: dict[str, TransformPlan]) -> list[Model]:
    """plans: source slug -> cleaning plan."""
    staging = {src: staging_model(src, plan) for src, plan in plans.items()}
    by_table: dict[str, list[Model]] = {}
    for src, plan in plans.items():
        by_table.setdefault(plan.table, []).append(staging[src])
    models = list(staging.values())
    models += [mart_model(t, ms) for t, ms in by_table.items()]
    models.append(rejected_model(by_table))
    return models


def _schema_yml(tables: set[str]) -> str:
    out = ["version: 2", "models:"]
    for table in sorted(tables):
        out += [f"  - name: {table}", "    columns:",
                f"      - name: {KEY_COLUMN[table]}", "        data_tests: [unique, not_null]"]
        for f in TARGET_SCHEMA[table]:
            tests = []
            if f in REQUIRED[table]:
                tests.append("          - not_null")
            if f in ACCEPTED[table]:
                tests += ["          - accepted_values:", "              arguments:",
                          f"                values: {json.dumps(ACCEPTED[table][f])}"]
            if tests:
                out += [f"      - name: {f}", "        data_tests:", *tests]
    return "\n".join(out) + "\n"


def write_dbt_project(project_dir: Path, warehouse: Path, plans: dict[str, TransformPlan],
                      models: list[Model]) -> None:
    project_dir.mkdir(parents=True, exist_ok=True)
    (project_dir / "dbt_project.yml").write_text(
        "name: onboarding\nversion: '1.0'\nprofile: onboarding\nmodel-paths: ['models']\n"
        "models:\n  onboarding:\n    staging:\n      +materialized: view\n"
        "    marts:\n      +materialized: table\n", encoding="utf-8")
    (project_dir / "profiles.yml").write_text(
        "onboarding:\n  target: dev\n  outputs:\n    dev:\n      type: duckdb\n"
        f"      path: {json.dumps(warehouse.as_posix())}\n      threads: 1\n"
        "      settings:\n        TimeZone: 'UTC'\n", encoding="utf-8")
    mdir = project_dir / "models"
    for folder in ("staging", "marts"):
        (mdir / folder).mkdir(parents=True, exist_ok=True)
        for old in (mdir / folder).glob("*.sql"):
            old.unlink()
    sources = "\n".join(f"      - name: {s}" for s in plans)
    (mdir / "staging" / "sources.yml").write_text(
        f"version: 2\nsources:\n  - name: raw\n    schema: raw\n    tables:\n{sources}\n", encoding="utf-8")
    for m in models:
        (mdir / m.folder / f"{m.name}.sql").write_text(m.dbt_sql(), encoding="utf-8")
    (mdir / "marts" / "schema.yml").write_text(_schema_yml({p.table for p in plans.values()}),
                                                encoding="utf-8")
