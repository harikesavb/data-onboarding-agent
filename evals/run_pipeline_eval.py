"""End-to-end eval: does a new account end up with correct clean tables?

Modes:
  rules          rule mapper + rule cleaning rules, mappings approved as proposed (the baseline)
  rules+review   a reviewer corrects the mappings (simulated with the answer key), rule cleaning rules
  ai             AI mapper + AI cleaning rules with the repair loop, approved as proposed

Each mode also replays next month's POS export (renamed column, new column, 3 broken rows)
to check that drift is caught, only the changed columns are re-proposed, and bad rows are quarantined.

Run:  uv run python evals/run_pipeline_eval.py [--modes rules rules+review ai]
"""

from __future__ import annotations

import argparse
import json
import sys
import tempfile
from datetime import datetime
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "backend"))

import duckdb  # noqa: E402

from onboard import service as S  # noqa: E402
from onboard.mapper_ai import ai_available  # noqa: E402
from onboard.models import ColumnMapping, FileMapping  # noqa: E402

ALL_TRUTH = json.loads((ROOT / "data" / "ground_truth.json").read_text(encoding="utf-8"))
EXPECTED = ALL_TRUTH["_expected"]
FILES = sorted(k for k in ALL_TRUTH if not k.startswith("_"))
SAMPLES = ROOT / "data" / "samples"
NEXT = ROOT / "data" / "samples_next" / "pos_export_2027_01.csv"


def truth_mapping(name: str) -> FileMapping:
    t = ALL_TRUTH[name]
    return FileMapping(target_table=t["table"], columns=[
        ColumnMapping(source_column=c, target_fields=v, confidence=1.0, reason="reviewer")
        for c, v in t["columns"].items()])


def _approve_all(run_id: int, review: bool) -> list[str]:
    problems = []
    for f in S.get_run(run_id)["file_list"]:
        if f["version_status"] != "draft":
            continue
        if review and f["file_name"] in ALL_TRUTH:
            S.update_version(f["version_id"], truth_mapping(f["file_name"]), "eval")
        try:
            S.approve_version(f["version_id"], "eval")
        except S.Conflict as e:
            problems.append(f"{f['file_name']}: {e}")
    return problems


def evaluate(mode: str) -> dict:
    S.init(tempfile.mkdtemp(prefix="onboard_eval_"))
    acct = S.create_account(f"Eval {mode}", None, "ai" if mode == "ai" else "rules", "eval")
    run = S.ingest(acct["slug"], [(f, (SAMPLES / f).read_bytes()) for f in FILES], "eval")
    S.drain()
    approve_problems = _approve_all(run["id"], review=mode == "rules+review")
    S.drain()
    run = S.get_run(run["id"])
    rep = run["report"] or {}
    last = (rep.get("attempts") or [{}])[-1]
    tests = last.get("tests", [])
    result = {
        "mode": mode, "status": run["status"], "attempts": run["attempts"],
        "dbt_tests": f"{sum(t['status'] == 'pass' for t in tests)}/{len(tests)}",
        "rows_in": run["rows_in"], "rows_loaded": run["rows_loaded"], "rows_rejected": run["rows_rejected"],
        "reason": run["error"] or rep.get("reason", ""), "approve_problems": approve_problems,
    }
    got_totals, got_status = {}, {}
    wh = S.warehouse_path(acct["slug"])
    if wh.exists():
        con = duckdb.connect(str(wh), read_only=True)
        try:
            got_totals = {k: float(v) for k, v in con.execute(
                "SELECT currency, round(sum(amount), 2) FROM orders GROUP BY 1").fetchall() if k}
            got_status = dict(con.execute("SELECT status, count(*) FROM orders GROUP BY 1").fetchall())
        except duckdb.Error:
            pass
        finally:
            con.close()
    result["totals_correct"] = all(abs(got_totals.get(k, 0) - v) < 0.01
                                   for k, v in EXPECTED["orders_total_by_currency"].items())
    result["status_counts_correct"] = all(got_status.get(k) == v for k, v in EXPECTED["orders_by_status"].items())
    result["end_to_end_correct"] = bool(run["status"] == "succeeded" and result["totals_correct"]
                                        and result["status_counts_correct"])

    # next month: drift + bad rows
    drift = {"ran": False}
    if run["status"] == "succeeded":
        r2 = S.ingest(acct["slug"], [(NEXT.name, NEXT.read_bytes())], "eval")
        S.drain()
        f = S.get_run(r2["id"])["file_list"][0]
        v = S.get_version(f["version_id"])
        status_col = next((c["target_fields"] for c in v["mapping"]["columns"] if c["source_column"] == "Status"), None)
        _approve_all(r2["id"], review=False)
        S.drain()
        r2 = S.get_run(r2["id"])
        drift = {"ran": True, "intake": f["intake"], "version": f["version"],
                 "changes": sorted(f"{c['change']}:{c['column']}" for c in v["changes"]),
                 "new_column_mapped": status_col == ["status"], "status": r2["status"],
                 "rows_rejected": r2["rows_rejected"]}
        drift["correct"] = (f["intake"] == "drift" and drift["new_column_mapped"]
                            and r2["status"] == "warning" and r2["rows_rejected"] == 3)
    result["drift"] = drift
    return result


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--modes", nargs="+", default=["rules", "rules+review", "ai"])
    args = ap.parse_args()
    results = []
    for m in args.modes:
        if m == "ai" and not ai_available():
            print("[skip ai] no model API key is set")
            continue
        results.append(evaluate(m))
    cols = ["mode", "status", "attempts", "dbt_tests", "rows_loaded", "rows_rejected", "totals_correct",
            "end_to_end_correct"]
    print("\n" + " | ".join(f"{c:>14}" for c in cols + ["drift_correct"]))
    for r in results:
        print(" | ".join(f"{str(r[c]):>14}" for c in cols) + f" | {str(r['drift'].get('correct')):>14}")
        if r["reason"]:
            print(f"{'':>14}   reason: {r['reason']}")
    out = ROOT / "evals" / "results" / f"pipeline_{datetime.now():%Y%m%d_%H%M%S}.json"
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(json.dumps(results, indent=2, default=str), encoding="utf-8")
    print(f"\nSaved {out.relative_to(ROOT)}")


if __name__ == "__main__":
    main()
