"""Build engine: raw load -> cleaning plan -> dbt models -> safety gate -> dbt build -> checks -> repair.

The engine knows nothing about accounts or the metadata store. It takes approved
mappings for a set of sources, builds them in a working directory and reports
what happened. The service layer decides what to do with the result.
"""

from __future__ import annotations

import json
import os
import subprocess
import sys
import time
from dataclasses import dataclass
from pathlib import Path
from typing import Callable, Literal

import duckdb
from pydantic import BaseModel

from .checks import CheckIssue, run_checks
from .codegen import build_models, write_dbt_project
from .loader import load_file
from .models import FileMapping
from .profile import FileProfile
from .safety import check_expression, check_model_sql
from .transforms import TransformPlan, plan_with_rules

MAX_ATTEMPTS = 3
REPAIR_MIN_SHARE = 0.02   # a field failing on fewer rows than this is treated as bad data, not a bad rule
REJECT_LIMIT = 0.05       # a run fails if more than this share of a source's rows is rejected

Mode = Literal["rules", "ai"]
Log = Callable[[str, str, str], None]  # (level, step, message)


@dataclass
class SourceInput:
    source: str              # source slug, also the raw table name
    path: Path
    profile: FileProfile
    mapping: FileMapping
    plan: TransformPlan | None = None   # saved cleaning rules from an earlier run, if still valid


class ModelReport(BaseModel):
    name: str
    sql: str
    safety_problems: list[str]


class TestResult(BaseModel):
    name: str
    status: str
    failures: int | None = None
    message: str | None = None


class Attempt(BaseModel):
    number: int
    safety_ok: bool
    dbt_ok: bool
    issues: list[CheckIssue]
    tests: list[TestResult]
    dbt_error: str | None = None
    repaired: list[str] = []


class Step(BaseModel):
    name: str
    seconds: float
    status: Literal["ok", "warning", "failed", "skipped"] = "ok"
    detail: str = ""


class BuildReport(BaseModel):
    status: Literal["succeeded", "warning", "failed"]
    reason: str = ""
    attempts: list[Attempt]
    models: list[ModelReport]
    plans: dict[str, TransformPlan]
    plans_changed: list[str] = []
    models_used: list[str] = []
    stats: dict = {}
    steps: list[Step] = []


def _short(e: Exception) -> str:
    """One-line reason for an AI failure, e.g. '429 quota exceeded on all models'."""
    def one(x: BaseException) -> str:
        code = getattr(x, "status_code", None)
        if code:
            label = {429: "quota exceeded", 503: "overloaded", 500: "server error"}.get(code, "error")
            return f"{code} {label}"
        t = str(x).strip()
        return t.splitlines()[0][:120] if t else type(x).__name__
    subs = getattr(e, "exceptions", None)
    return "; ".join(one(x) for x in subs)[:240] if subs else one(e)


def plan_matches(plan: TransformPlan | None, mapping: FileMapping) -> bool:
    """True when saved cleaning rules still fit the mapping (same fields from the same columns)."""
    if plan is None or plan.table != mapping.target_table:
        return False
    expected = {f: c.source_column for c in mapping.columns for f in c.target_fields}
    got = {t.field: t for t in plan.transforms}
    if set(expected) != set(got):
        return False
    return all(t.kind == "constant" or t.source_column == expected[f] for f, t in got.items())


def _load_raw(warehouse: Path, inputs: list[SourceInput]) -> None:
    if warehouse.exists():
        warehouse.unlink()
    con = duckdb.connect(str(warehouse))
    try:
        con.execute("CREATE SCHEMA raw")
        for s in inputs:
            df = load_file(s.path).df.copy()
            df.insert(0, "__row_id", range(1, len(df) + 1))
            con.register("df", df)
            con.execute(f"CREATE TABLE raw.{s.source} AS SELECT * FROM df")
            con.unregister("df")
    finally:
        con.close()


def _dbt_executable() -> str:
    exe = Path(sys.executable).parent / ("dbt.exe" if os.name == "nt" else "dbt")
    return str(exe) if exe.exists() else "dbt"


def _run_dbt(project: Path) -> tuple[bool, list[TestResult], str | None]:
    proc = subprocess.run(
        [_dbt_executable(), "build", "--project-dir", str(project), "--profiles-dir", str(project),
         "--no-use-colors"],
        capture_output=True, text=True, encoding="utf-8", errors="replace", timeout=600,
    )
    results_file = project / "target" / "run_results.json"
    tests: list[TestResult] = []
    if results_file.exists():
        for r in json.loads(results_file.read_text(encoding="utf-8")).get("results", []):
            uid = r["unique_id"]
            if uid.startswith("test."):
                tests.append(TestResult(name=uid.split(".")[2], status=r["status"],
                                        failures=r.get("failures"), message=r.get("message")))
            elif r["status"] == "error":
                tests.append(TestResult(name=uid.split(".")[-1], status="model error", message=r.get("message")))
    ok = proc.returncode == 0
    return ok, tests, None if ok else "\n".join(proc.stdout.splitlines()[-25:])


def _safety(models, plans: dict[str, TransformPlan], inputs: list[SourceInput]) -> list[ModelReport]:
    allowed = {s.source for s in inputs} | {m.name for m in models}
    reports = [ModelReport(name=m.name, sql=m.dbt_sql(), safety_problems=check_model_sql(m.plain_sql(), allowed))
               for m in models]
    cols = {s.source: {c.name for c in s.profile.columns} for s in inputs}
    for source, plan in plans.items():
        for t in plan.transforms:
            if t.kind != "sql_expression":
                continue
            probs = check_expression((t.expression or "").replace("{src}", "src"), {"src"})
            if t.source_column not in cols[source]:
                probs.append(f"unknown source column {t.source_column!r}")
            if probs:
                reports.append(ModelReport(name=f"{source}:{t.field}", sql=t.expression or "", safety_problems=probs))
    return reports


def _feedback(attempt: Attempt, models: list[ModelReport]) -> dict[str, list[str]]:
    """Failure messages per source, for the repair prompt. '*' = applies to every source."""
    fb: dict[str, list[str]] = {}
    for i in attempt.issues:
        if i.fatal or (i.kind in ("parse_failure", "rejected") and i.share >= REPAIR_MIN_SHARE):
            fb.setdefault(i.source, []).append(f"{i.message}; examples: {i.examples}")
    for m in models:
        if m.safety_problems:
            fb.setdefault(m.name.split(":")[0].removeprefix("stg_"), []).append(f"safety: {m.safety_problems}")
    bad_tests = [t for t in attempt.tests if t.status in ("fail", "error", "model error")]
    if attempt.dbt_error or bad_tests:
        msg = "; ".join(f"{t.name}: {t.status} {t.message or ''}" for t in bad_tests) or attempt.dbt_error
        fb.setdefault("*", []).append(f"dbt: {msg}")
    return fb


def build(workdir: Path, inputs: list[SourceInput], mode: Mode, log: Log | None = None) -> BuildReport:
    log = log or (lambda level, step, msg: None)
    workdir.mkdir(parents=True, exist_ok=True)
    warehouse, project = workdir / "build.duckdb", workdir / "dbt"
    steps: list[Step] = []
    by_source = {s.source: s for s in inputs}

    def timed(name: str, fn, detail=""):
        t0 = time.perf_counter()
        out = fn()
        steps.append(Step(name=name, seconds=round(time.perf_counter() - t0, 2), detail=detail))
        return out

    timed("load", lambda: _load_raw(warehouse, inputs), f"{len(inputs)} files into raw schema")
    log("info", "load", f"loaded {len(inputs)} files into raw schema")

    origin: dict[str, int] = {}

    def make_plans() -> dict[str, TransformPlan]:
        out = {}
        for s in inputs:
            if plan_matches(s.plan, s.mapping):
                out[s.source] = s.plan
                origin["saved"] = origin.get("saved", 0) + 1
                log("info", "plan", f"{s.source}: reusing saved cleaning rules")
            elif mode == "ai":
                from .transforms_ai import build_prompt, plan_with_ai_ex
                try:
                    out[s.source], model = plan_with_ai_ex(build_prompt(s.profile, s.mapping), s.mapping)
                    used.add(model)
                    origin["written by the model API"] = origin.get("written by the model API", 0) + 1
                    log("info", "plan", f"{s.source}: cleaning rules written by the model API ({len(out[s.source].transforms)} fields)")
                except Exception as e:  # model overloaded / quota: keep going with the baseline
                    out[s.source] = plan_with_rules(s.profile, s.mapping)
                    origin["rule baseline"] = origin.get("rule baseline", 0) + 1
                    log("warn", "plan", f"{s.source}: AI planner unavailable ({_short(e)}); used rule baseline")
            else:
                out[s.source] = plan_with_rules(s.profile, s.mapping)
                origin["rule baseline"] = origin.get("rule baseline", 0) + 1
                log("info", "plan", f"{s.source}: cleaning rules from rule baseline")
        return out

    used: set[str] = set()
    plans = timed("plan", make_plans)
    steps[-1].detail = "cleaning rules: " + ", ".join(f"{n} {k}" for k, n in origin.items())
    initial = {k: v.model_dump_json() for k, v in plans.items()}

    attempts: list[Attempt] = []
    reports: list[ModelReport] = []
    stats: dict = {}
    for number in range(1, MAX_ATTEMPTS + 1):
        try:
            models = build_models(plans)
            reports = timed("safety", lambda: _safety(models, plans, inputs), f"attempt {number}")
        except Exception as e:  # a plan that cannot even be compiled or parsed counts as blocked
            models, reports = [], [ModelReport(name="*", sql="", safety_problems=[f"could not generate SQL: {_short(e)}"])]
        safety_ok = not any(r.safety_problems for r in reports)
        dbt_ok, tests, err, issues = False, [], None, []
        if safety_ok:
            write_dbt_project(project, warehouse, plans, models)
            dbt_ok, tests, err = timed("dbt build", lambda: _run_dbt(project), f"attempt {number}")
            n_pass = sum(t.status == "pass" for t in tests)
            log("info" if dbt_ok else "error", "dbt build",
                f"attempt {number}: {len(models)} models, {n_pass}/{len(tests)} tests passed")
            try:
                issues, stats = timed("checks", lambda: run_checks(warehouse, plans), f"attempt {number}")
            except Exception as e:
                issues = [CheckIssue(source="*", field=None, kind="check_error", count=0, fatal=True,
                                     message=_short(e))]
        else:
            log("error", "safety", f"attempt {number}: generated SQL blocked by safety check")
        attempt = Attempt(number=number, safety_ok=safety_ok, dbt_ok=dbt_ok, issues=issues, tests=tests,
                          dbt_error=err)
        attempts.append(attempt)
        for i in issues:
            log("warn" if not i.fatal else "error", "checks", f"{i.source}: {i.message}"
                + (f"; e.g. {i.examples[0]}" if i.examples else ""))

        fb = _feedback(attempt, reports)
        if not fb:
            break
        if mode != "ai" or number == MAX_ATTEMPTS:
            break
        from .transforms_ai import build_prompt, plan_with_ai_ex

        def repair() -> str | None:
            for source in plans:
                msgs = fb.get(source, []) + fb.get("*", [])
                if msgs:
                    s = by_source[source]
                    try:
                        plans[source], model = plan_with_ai_ex(
                            build_prompt(s.profile, s.mapping, feedback=msgs, previous=plans[source]), s.mapping)
                        used.add(model)
                    except Exception as e:
                        return _short(e)
                    attempt.repaired.append(source)
            return None
        err = timed("repair", repair, f"after attempt {number}")
        if err:
            log("warn", "repair", f"AI repair unavailable ({err}); stopping repairs")
            break
        log("info", "repair", f"AI revised cleaning rules for {', '.join(attempt.repaired)}")

    last = attempts[-1]
    fatal = (not last.safety_ok or not last.dbt_ok or any(i.fatal for i in last.issues))
    status, reason = "succeeded", ""
    if fatal:
        status = "failed"
        reason = ("generated SQL blocked by safety check" if not last.safety_ok else
                  "dbt build failed" if not last.dbt_ok else
                  "; ".join(i.message for i in last.issues if i.fatal))
    else:
        over = [(src, s) for src, s in stats.get("sources", {}).items()
                if s["raw_rows"] and s["rejected_rows"] / s["raw_rows"] > REJECT_LIMIT]
        if over:
            status = "failed"
            reason = "; ".join(f"{src}: {s['rejected_rows']} of {s['raw_rows']} rows rejected "
                               f"(limit {REJECT_LIMIT:.0%})" for src, s in over)
        elif any(s["rejected_rows"] for s in stats.get("sources", {}).values()):
            status = "warning"
            n = sum(s["rejected_rows"] for s in stats["sources"].values())
            reason = f"{n} rows quarantined"
    changed = [k for k, v in plans.items() if v.model_dump_json() != initial[k] or not plan_matches(by_source[k].plan, by_source[k].mapping)]
    return BuildReport(status=status, reason=reason, attempts=attempts, models=reports, plans=plans,
                       plans_changed=changed, models_used=sorted(used), stats=stats, steps=steps)
