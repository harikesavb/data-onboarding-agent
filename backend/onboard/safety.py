"""Safety checks for generated SQL (sqlglot). Only read-only SELECT logic is allowed."""

from __future__ import annotations

import sqlglot
from sqlglot import exp

BLOCKED_STATEMENTS = (
    exp.Insert, exp.Update, exp.Delete, exp.Drop, exp.Create, exp.Alter, exp.Command,
    exp.Copy, exp.Pragma, exp.Set, exp.Use, exp.Merge, exp.TruncateTable, exp.Attach, exp.Detach,
    exp.Install,
)
# Functions that read files, reach the network or the system: never allowed in a model.
BLOCKED_FUNCTIONS = {
    "read_csv", "read_csv_auto", "read_parquet", "read_json", "read_json_auto", "read_ndjson",
    "read_text", "read_blob", "read_xlsx", "glob", "parquet_scan", "csv_scan", "sniff_csv",
    "httpfs", "http_get", "getenv", "current_setting", "pg_read_file", "system", "shell",
    "query", "query_table",
}


class SafetyError(ValueError):
    pass


def _function_names(tree: exp.Expression) -> set[str]:
    names = set()
    for f in tree.find_all(exp.Func):
        name = f.name if isinstance(f, exp.Anonymous) else f.sql_name()
        names.add(name.lower())
    return names


def check_model_sql(sql: str, allowed_tables: set[str]) -> list[str]:
    """Problems found in one model's SQL; empty list = safe."""
    try:
        statements = [s for s in sqlglot.parse(sql, read="duckdb") if s is not None]
    except sqlglot.errors.SqlglotError as e:
        return [f"SQL does not parse: {str(e).splitlines()[0]}"]
    if len(statements) != 1:
        return [f"Expected exactly 1 statement, found {len(statements)}"]
    tree = statements[0]
    problems = []
    if not isinstance(tree, (exp.Select, exp.Union)):
        problems.append(f"Only SELECT is allowed, found {type(tree).__name__}")
    for node in tree.walk():
        if isinstance(node, BLOCKED_STATEMENTS):
            problems.append(f"Blocked statement: {type(node).__name__}")
    bad_funcs = _function_names(tree) & BLOCKED_FUNCTIONS
    if bad_funcs:
        problems.append(f"Blocked functions: {sorted(bad_funcs)}")
    cte_names = {c.alias_or_name.lower() for c in tree.find_all(exp.CTE)}
    tables = {t.name.lower() for t in tree.find_all(exp.Table)} - cte_names
    unknown = tables - {t.lower() for t in allowed_tables}
    if unknown:
        problems.append(f"Reads tables that are not allowed: {sorted(unknown)}")
    return problems


def check_expression(expression: str, allowed_columns: set[str]) -> list[str]:
    """Problems in an AI-written scalar expression (the sql_expression transform)."""
    try:
        tree = sqlglot.parse_one(expression, read="duckdb")
    except sqlglot.errors.SqlglotError as e:
        return [f"Expression does not parse: {str(e).splitlines()[0]}"]
    problems = []
    if any(isinstance(n, (exp.Select, exp.Subquery)) for n in tree.walk()):
        problems.append("Subqueries are not allowed in an expression")
    if any(isinstance(n, BLOCKED_STATEMENTS) for n in tree.walk()):
        problems.append("Statements are not allowed in an expression")
    bad_funcs = _function_names(tree) & BLOCKED_FUNCTIONS
    if bad_funcs:
        problems.append(f"Blocked functions: {sorted(bad_funcs)}")
    cols = {c.name for c in tree.find_all(exp.Column)}
    unknown = cols - allowed_columns
    if unknown:
        problems.append(f"Uses columns that are not in the file: {sorted(unknown)}")
    return problems
