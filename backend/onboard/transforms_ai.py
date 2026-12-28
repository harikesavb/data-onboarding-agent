"""AI cleaning planner: chooses a transform for every mapped field, and repairs it from check errors."""

from __future__ import annotations

import json

from pydantic_ai import Agent, ModelRetry, RunContext

from .mapper_ai import ai_model
from .models import FileMapping
from .profile import FileProfile
from .schema import ACCEPTED, CURRENCY_VALUES, FIELD_TYPES, STATUS_VALUES
from .safety import check_expression
from .transforms import TransformPlan

INSTRUCTIONS = f"""You write cleaning rules that turn a messy source column into a clean target field.
For EVERY target field in the approved mapping, return exactly one transform.

Target field types: {json.dumps(FIELD_TYPES)}
status must become one of {STATUS_VALUES}. currency must become one of {CURRENCY_VALUES}.

Transform kinds (pick the simplest that works):
- copy: keep the text as is (trimmed)
- lower / upper: change case (emails -> lower, currency/country codes -> upper)
- phone: keep only digits and '+'; set country_code (e.g. 91) so local numbers become +<code><number>
- parse_date / parse_timestamp: set date_format as a strptime format (e.g. %d/%m/%Y, %b %d %Y, %Y%m%d).
  Leave date_format empty for ISO 8601 values such as 2025-01-03T10:20:00+00:00.
- parse_number: strip_chars (currency symbols, spaces), thousands_sep, decimal_sep, divide_by
  (e.g. 100 when the column holds cents)
- split_name: separator and part (0-based) for a column holding two names, e.g. "Smith, John":
  last_name = part 0, first_name = part 1
- map_values: value_map pairs from every source value seen to the allowed target value
- constant: one value for every row (e.g. currency INR stated only in a header like "Amt (INR)");
  source_column must be null
- sql_expression: last resort only; a DuckDB scalar expression with {{src}} where the value goes.
  No subqueries, no table or file functions.

Use the sample values and top values in the profile to choose formats exactly.
"""


def plan_problems(plan: TransformPlan, mapping: FileMapping) -> list[str]:
    """Structural problems in a plan (checked before any SQL is generated)."""
    problems = []
    expected = {f: c.source_column for c in mapping.columns for f in c.target_fields}
    got = [t.field for t in plan.transforms]
    if plan.table != mapping.target_table:
        problems.append(f"table must be {mapping.target_table!r}")
    missing = set(expected) - set(got)
    extra = set(got) - set(expected)
    if missing:
        problems.append(f"missing transforms for fields {sorted(missing)}")
    if extra:
        problems.append(f"transforms for fields that are not in the mapping {sorted(extra)}")
    if len(got) != len(set(got)):
        problems.append("each field needs exactly one transform")
    for t in plan.transforms:
        if t.field in expected and t.kind != "constant" and t.source_column != expected[t.field]:
            problems.append(f"{t.field}: source_column must be {expected[t.field]!r}")
        if t.kind == "sql_expression":
            problems += [f"{t.field}: {p}" for p in check_expression((t.expression or "").replace("{src}", "src"), {"src"})]
        allowed = ACCEPTED.get(plan.table, {}).get(t.field)
        if t.kind == "constant" and not (t.constant or "").strip():
            problems.append(f"{t.field}: kind constant needs a value in 'constant'")
        if allowed and t.kind == "constant" and t.constant and t.constant not in allowed:
            problems.append(f"{t.field}: constant {t.constant!r} is not one of {allowed}")
        if allowed and t.kind == "map_values":
            bad = sorted({p.target for p in (t.value_map or []) if p.target not in allowed})
            if bad:
                problems.append(f"{t.field}: map_values targets {bad} are not in {allowed}")
    return problems


def _agent(model_name: str | None) -> Agent[FileMapping, TransformPlan]:
    agent = Agent(ai_model(model_name), output_type=TransformPlan, instructions=INSTRUCTIONS,
                  deps_type=FileMapping, retries=3)

    @agent.output_validator
    def check(ctx: RunContext[FileMapping], output: TransformPlan) -> TransformPlan:
        problems = plan_problems(output, ctx.deps)
        if problems:
            raise ModelRetry("Fix these problems in your plan: " + "; ".join(problems))
        return output

    return agent


def plan_with_ai(profile: FileProfile, mapping: FileMapping, feedback: list[str] | None = None,
                 previous: TransformPlan | None = None, model_name: str | None = None) -> TransformPlan:
    return plan_with_ai_ex(build_prompt(profile, mapping, feedback, previous), mapping, model_name)[0]


def build_prompt(profile: FileProfile, mapping: FileMapping, feedback: list[str] | None = None,
                 previous: TransformPlan | None = None) -> str:
    prompt = {
        "table": mapping.target_table,
        "approved_mapping": [c.model_dump(include={"source_column", "target_fields"})
                             for c in mapping.columns if c.target_fields],
        "profile": profile.model_dump(),
    }
    text = json.dumps(prompt, ensure_ascii=False, indent=1)
    if feedback:
        text += ("\n\nYour previous plan failed these checks. Fix ONLY what is needed:\n- "
                 + "\n- ".join(feedback)
                 + "\n\nPrevious plan:\n" + (previous.model_dump_json(indent=1) if previous else ""))
    return text


def plan_with_ai_ex(text: str, mapping: FileMapping, model_name: str | None = None) -> tuple[TransformPlan, str]:
    """Run the planner on a prepared prompt; returns the plan and the model that answered."""
    from .mapper_ai import used_model
    result = _agent(model_name).run_sync(text, deps=mapping)
    return result.output, used_model(result) or model_name
