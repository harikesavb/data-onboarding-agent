"""Post-build checks.

1. Reconciliation: for every source, raw rows = staged rows = loaded rows + rejected rows.
2. Parse failures: a source value that was present but became empty after cleaning.
   These are what the AI repair loop works on; whatever is left is quarantined.
"""

from __future__ import annotations

from pathlib import Path

import duckdb
from pydantic import BaseModel

from .transforms import TransformPlan


class CheckIssue(BaseModel):
    source: str
    field: str | None
    kind: str          # rows_lost | reconcile | parse_failure | rejected
    count: int
    share: float = 0.0  # count / raw rows of the source
    examples: list[str] = []
    message: str
    fatal: bool = False


def _q(name: str) -> str:
    return '"' + name.replace('"', '""') + '"'


def run_checks(warehouse: Path, plans: dict[str, TransformPlan]) -> tuple[list[CheckIssue], dict]:
    issues: list[CheckIssue] = []
    stats: dict = {"sources": {}}
    con = duckdb.connect(str(warehouse), read_only=True)
    try:
        for source, plan in plans.items():
            raw, stg = f"raw.{source}", f"stg_{source}"
            n_raw = con.execute(f"SELECT count(*) FROM {raw}").fetchone()[0]
            n_stg = con.execute(f"SELECT count(*) FROM {stg}").fetchone()[0]
            n_ok = con.execute(f"SELECT count(*) FROM {plan.table} WHERE source_system = ?", [source]).fetchone()[0]
            n_rej = con.execute("SELECT count(*) FROM rejected_rows WHERE source_system = ?", [source]).fetchone()[0]
            reasons = con.execute(
                "SELECT split_part(reason, ':', 1) AS field, count(*) FROM rejected_rows "
                "WHERE source_system = ? GROUP BY 1 ORDER BY 2 DESC", [source]).fetchall()
            stats["sources"][source] = {"table": plan.table, "raw_rows": n_raw, "loaded_rows": n_ok,
                                        "rejected_rows": n_rej, "rejected_by_field": dict(reasons)}
            if n_raw != n_stg:
                issues.append(CheckIssue(source=source, field=None, kind="rows_lost", count=n_raw - n_stg,
                                         message=f"{n_raw} raw rows but {n_stg} staged rows", fatal=True))
            if n_ok + n_rej != n_raw:
                issues.append(CheckIssue(
                    source=source, field=None, kind="reconcile", count=n_raw - n_ok - n_rej, fatal=True,
                    message=f"{n_raw} raw rows, but {n_ok} loaded + {n_rej} rejected"))
            for t in plan.transforms:
                if not t.source_column or t.kind == "constant":
                    continue
                bad = [r[0] for r in con.execute(f"""
                    SELECT r.{_q(t.source_column)} FROM {raw} r JOIN {stg} s ON s._row = r.__row_id
                    WHERE nullif(trim(r.{_q(t.source_column)}), '') IS NOT NULL AND s.{t.field} IS NULL
                """).fetchall()]
                if bad:
                    issues.append(CheckIssue(
                        source=source, field=t.field, kind="parse_failure", count=len(bad),
                        share=len(bad) / max(n_raw, 1), examples=sorted(set(bad))[:3],
                        message=f"{len(bad)} values in '{t.source_column}' could not be read as "
                                f"{t.field} (rule {t.kind})"))
            # rows rejected by the contract (value not allowed, required value missing) for fields that
            # have a cleaning rule: often a wrong rule (e.g. an empty constant), so the repair loop sees them
            ruled = {t.field for t in plan.transforms}
            for field, n, ex in con.execute("""
                    SELECT split_part(reason, ':', 1) AS field, count(*), list(DISTINCT reason)[1:3]
                    FROM rejected_rows WHERE source_system = ? AND reason NOT LIKE '%cannot read%'
                      AND reason NOT LIKE '%duplicate of an earlier row%' GROUP BY 1""", [source]).fetchall():
                if field in ruled:
                    issues.append(CheckIssue(
                        source=source, field=field, kind="rejected", count=n, share=n / max(n_raw, 1),
                        examples=[str(e) for e in ex],
                        message=f"{n} rows rejected by the contract on '{field}'"))
        for table in sorted({p.table for p in plans.values()}):
            stats[table] = con.execute(f"SELECT count(*) FROM {table}").fetchone()[0]
        if "orders" in stats:
            stats["orders_total_by_currency"] = {k: float(v) for k, v in con.execute(
                "SELECT currency, round(sum(amount), 2) FROM orders GROUP BY 1 ORDER BY 1").fetchall()}
    finally:
        con.close()
    return issues, stats
