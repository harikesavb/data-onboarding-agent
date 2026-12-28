"""Create a demo workspace with two accounts in realistic states.

  Northwind Retail   AI mapper. First export reviewed and loaded; next month's POS file
                     arrived with a renamed column and is waiting for review.
  Bluefin Pharmacy   Rule baseline. First run failed: the rule mapper missed the customer ID
                     in the SAP export, so every row would have been quarantined.

Run:  uv run python scripts/seed_demo.py [--reset]
Uses DATA_DIR (default data/workspace). Stop the server first.
All data is made up.
"""

from __future__ import annotations

import argparse
import json
import shutil
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "backend"))

from onboard import service as S  # noqa: E402
from onboard.models import ColumnMapping, FileMapping  # noqa: E402

TRUTH = json.loads((ROOT / "data" / "ground_truth.json").read_text(encoding="utf-8"))
SAMPLES = ROOT / "data" / "samples"
NEXT = ROOT / "data" / "samples_next"


def files(folder: Path, names: list[str] | None = None) -> list[tuple[str, bytes]]:
    return [(p.name, p.read_bytes()) for p in sorted(folder.iterdir())
            if p.is_file() and (names is None or p.name in names)]


def review(run_id: int, reviewer: str) -> None:
    """Approve AI drafts as proposed; correct rule-baseline drafts the way a reviewer would."""
    for f in S.get_run(run_id)["file_list"]:
        if f["version_status"] != "draft":
            continue
        v = S.get_version(f["version_id"])
        if v["mapped_by"] == "rules" and f["file_name"] in TRUTH:
            t = TRUTH[f["file_name"]]
            S.update_version(v["id"], FileMapping(target_table=t["table"], columns=[
                ColumnMapping(source_column=c, target_fields=fs, confidence=1.0, reason="set by reviewer")
                for c, fs in t["columns"].items()]), reviewer)
        S.approve_version(v["id"], reviewer)


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--reset", action="store_true", help="delete the existing demo workspace first")
    args = ap.parse_args()
    S.init()
    if S.db().one("SELECT 1 FROM accounts LIMIT 1"):
        if not args.reset:
            sys.exit(f"{S.DATA} already has accounts. Use --reset to start over.")
        shutil.rmtree(S.DATA)
        S.init()

    nw = S.create_account("Northwind Retail", "priya", "ai", "priya")
    run = S.ingest(nw["slug"], files(SAMPLES), "priya")
    S.drain()
    review(run["id"], "priya")
    S.drain()
    print("Northwind first export:", S.get_run(run["id"])["status"])
    S.update_account(nw["slug"], {"status": "live"}, "priya")
    run2 = S.ingest(nw["slug"], files(NEXT), "arjun")
    S.drain()
    print("Northwind next month:", S.get_run(run2["id"])["status"])

    bf = S.create_account("Bluefin Pharmacy", "arjun", "rules", "arjun")
    run3 = S.ingest(bf["slug"], files(SAMPLES, ["crm_contacts.xlsx", "legacy_customers.csv"]), "arjun")
    S.drain()
    for f in S.get_run(run3["id"])["file_list"]:
        S.approve_version(f["version_id"], "arjun")
    S.drain()
    print("Bluefin first export:", S.get_run(run3["id"])["status"])
    print(f"Demo workspace ready in {S.DATA}")


if __name__ == "__main__":
    main()
