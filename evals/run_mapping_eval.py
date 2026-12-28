"""Score mappers against the ground truth.

Run:
  uv run python evals/run_mapping_eval.py              # rules baseline (+ the model API if a key is set)
  uv run python evals/run_mapping_eval.py --mapper rules

A column counts as correct only when its set of target fields exactly matches the
ground truth (so correctly ignoring a junk column counts as correct). If the file is
sent to the wrong table, all its columns count as wrong.
"""

from __future__ import annotations

import argparse
import json
import sys
from datetime import datetime
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "backend"))

from onboard.loader import load_file  # noqa: E402
from onboard.mapper_ai import DEFAULT_MODEL, MissingKeyError, map_with_ai  # noqa: E402
from onboard.mapper_rules import map_with_rules  # noqa: E402
from onboard.models import FileMapping  # noqa: E402
from onboard.profile import profile_file  # noqa: E402

SAMPLES = ROOT / "data" / "samples"
TRUTH = {k: v for k, v in json.loads((ROOT / "data" / "ground_truth.json").read_text(encoding="utf-8")).items()
         if not k.startswith("_")}
RESULTS = ROOT / "evals" / "results"


def score(mapping: FileMapping, truth: dict) -> dict:
    table_ok = mapping.target_table == truth["table"]
    got = {c.source_column: set(c.target_fields) for c in mapping.columns}
    rows = []
    for col, expected in truth["columns"].items():
        pred = got.get(col)
        ok = table_ok and pred is not None and pred == set(expected)
        rows.append({"column": col, "expected": expected,
                     "predicted": sorted(pred) if pred is not None else None, "correct": ok})
    correct = sum(r["correct"] for r in rows)
    return {"table_correct": table_ok, "correct": correct, "total": len(rows), "columns": rows}


def run(mapper: str) -> dict:
    files = {}
    meta = {"seconds": 0.0, "input_tokens": 0, "output_tokens": 0}
    for name, truth in TRUTH.items():
        profile = profile_file(load_file(SAMPLES / name))
        if mapper == "rules":
            mapping = map_with_rules(profile)
            extra = {}
        else:
            res = map_with_ai(profile, DEFAULT_MODEL)
            mapping = res.mapping
            extra = {"problems": res.problems, "seconds": res.seconds, "model": res.model,
                     "self_corrections": res.self_corrections}
            meta["seconds"] += res.seconds
            meta["input_tokens"] += res.input_tokens
            meta["output_tokens"] += res.output_tokens
        files[name] = score(mapping, truth) | extra
    correct = sum(f["correct"] for f in files.values())
    total = sum(f["total"] for f in files.values())
    tables = sum(f["table_correct"] for f in files.values())
    label = "rules" if mapper == "rules" else f"ai:{DEFAULT_MODEL}"
    return {"mapper": label, "column_accuracy": round(correct / total, 4), "correct": correct,
            "total": total, "table_accuracy": round(tables / len(files), 4), **meta, "files": files}


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--mapper", choices=["rules", "ai", "all"], default="all")
    args = ap.parse_args()
    mappers = ["rules", "ai"] if args.mapper == "all" else [args.mapper]

    results = []
    for m in mappers:
        try:
            results.append(run(m))
        except MissingKeyError as e:
            print(f"[skip {m}] {e}")

    print(f"\n{'Mapper':<28}{'Columns correct':>18}{'Accuracy':>10}{'Tables':>8}")
    for r in results:
        print(f"{r['mapper']:<28}{r['correct']:>12}/{r['total']:<5}{r['column_accuracy']:>10.1%}"
              f"{r['table_accuracy']:>8.0%}")
    for r in results:
        wrong = [(f, c) for f, fr in r["files"].items() for c in fr["columns"] if not c["correct"]]
        if wrong:
            print(f"\nWrong for {r['mapper']}:")
            for f, c in wrong:
                print(f"  {f:<22} {c['column']:<16} expected {c['expected']}  got {c['predicted']}")

    RESULTS.mkdir(parents=True, exist_ok=True)
    out = RESULTS / f"mapping_{datetime.now():%Y%m%d_%H%M%S}.json"
    out.write_text(json.dumps(results, indent=2, ensure_ascii=False), encoding="utf-8")
    print(f"\nSaved {out.relative_to(ROOT)}")


if __name__ == "__main__":
    main()
