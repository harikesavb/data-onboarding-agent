"""CI quality gate. Exits with an error if any bar below is missed.

- Rule baseline mapping accuracy must not drop below its recorded level.
- With a reviewed mapping, the full pipeline must reproduce the expected totals exactly.
- If a model API key is set: the AI mapper must beat the baseline, and AI end-to-end must be correct.
"""

from __future__ import annotations

import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "evals"))
sys.path.insert(0, str(ROOT / "backend"))

import run_mapping_eval as M  # noqa: E402
import run_pipeline_eval as E  # noqa: E402
from onboard.mapper_ai import ai_available  # noqa: E402

BASELINE_MIN = 0.76  # rules baseline measured at 26/34 = 76.5 %


def main() -> int:
    failures = []
    rules = M.run("rules")
    print(f"rules mapping accuracy: {rules['column_accuracy']:.1%}")
    if rules["column_accuracy"] < BASELINE_MIN:
        failures.append(f"rules accuracy {rules['column_accuracy']:.1%} < {BASELINE_MIN:.0%}")

    reviewed = E.evaluate("rules+review")
    if not reviewed["drift"].get("correct"):
        failures.append(f"drift replay not correct: {reviewed['drift']}")
    print(f"reviewed pipeline end-to-end correct: {reviewed['end_to_end_correct']}")
    if not reviewed["end_to_end_correct"]:
        failures.append(f"reviewed pipeline not correct: {reviewed}")

    if ai_available():
        try:
            ai = M.run("ai")
            print(f"AI mapping accuracy: {ai['column_accuracy']:.1%}")
            if ai["column_accuracy"] <= rules["column_accuracy"]:
                failures.append("AI mapper does not beat the rule baseline")
            ai_e2e = E.evaluate("ai")
            print(f"AI pipeline end-to-end correct: {ai_e2e['end_to_end_correct']}")
            if not ai_e2e["end_to_end_correct"]:
                failures.append(f"AI pipeline not correct: {ai_e2e}")
        except Exception as e:  # provider down or out of quota: fail with a readable reason
            from onboard.engine import _short
            failures.append(f"AI checks could not run: {_short(e)}")
    else:
        print("no model API key set: AI checks skipped")

    for f in failures:
        print("GATE FAILED:", f)
    return 1 if failures else 0


if __name__ == "__main__":
    raise SystemExit(main())
