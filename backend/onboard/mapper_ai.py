"""AI mapper: a PydanticAI agent (any model API, see llm.py) that maps a profiled file to the target schema."""

from __future__ import annotations

import json
import os
import time
from dataclasses import dataclass
from pathlib import Path

from pydantic_ai import Agent, ModelRetry, RunContext

from . import llm
from .llm import MissingKeyError  # noqa: F401  (re-exported for the evals)
from .models import FileMapping, validate_mapping
from .profile import FileProfile
from .schema import schema_as_text

_specs = llm.configured()
DEFAULT_MODEL = _specs[0]
# Tried in order when the model before is overloaded (503), rate limited or unavailable.
FALLBACK_MODELS = _specs[1:]

INSTRUCTIONS = f"""You are a data onboarding engineer. A customer has sent a file exported from one of
their own systems. You get a profile of every column (name, sample values, value patterns).
Decide which target table the file belongs to, then map EVERY source column.

{schema_as_text()}

Rules:
- Map every source column exactly once. Use the exact source column name.
- target_fields must be fields of the chosen table. Use [] for columns that are not needed
  (notes, internal flags, sales rep / cashier names, marketing tags, etc.).
- One column may fill two fields when it clearly holds two things, e.g. "Smith, John"
  -> ["last_name", "first_name"], or an amount header like "Amt (INR)" that also states
  the currency -> ["amount", "currency"].
- Never fill the same target field from two columns.
- Headers can be abbreviated, camelCase, or in another language (e.g. German SAP names
  such as KUNNR, ORT, LAND1, ERDAT). Use the sample values to decide.
- confidence: be honest; lower it when the header and values disagree or are unclear.
"""


@dataclass
class AIResult:
    mapping: FileMapping
    model: str
    seconds: float
    input_tokens: int
    output_tokens: int
    problems: list[str]
    self_corrections: int = 0


def ai_available() -> bool:
    return llm.available()


def ai_model(spec: str | None = None):
    return llm.build(spec)


def self_corrections(result) -> int:
    """How many times the agent was sent back to fix its own output."""
    return sum(getattr(part, "part_kind", "") == "retry-prompt"
               for msg in result.all_messages() for part in getattr(msg, "parts", []))


def used_model(result) -> str:
    """Name of the model that actually answered (after any fallback)."""
    for msg in reversed(result.all_messages()):
        if getattr(msg, "model_name", None):
            return msg.model_name
    return llm.parse(DEFAULT_MODEL)[1]


def _agent(model_name: str | None) -> Agent[list[str], FileMapping]:
    agent = Agent(ai_model(model_name), output_type=FileMapping, instructions=INSTRUCTIONS,
                  deps_type=list[str], retries=3)

    @agent.output_validator
    def check(ctx: RunContext[list[str]], output: FileMapping) -> FileMapping:
        # Self-correction: problems go straight back to the model before a person sees them.
        problems = validate_mapping(output, ctx.deps)
        if problems:
            raise ModelRetry("Fix these problems in your mapping: " + "; ".join(problems)
                             + f". The source columns are exactly: {ctx.deps}")
        return output

    return agent


def map_with_ai(profile: FileProfile, model_name: str | None = None) -> AIResult:
    agent = _agent(model_name)
    source_cols = [c.name for c in profile.columns]
    prompt = "Column profile of the file (JSON):\n" + json.dumps(
        profile.model_dump(), ensure_ascii=False, indent=1
    )
    start = time.perf_counter()
    result = agent.run_sync(prompt, deps=source_cols)
    seconds = time.perf_counter() - start
    mapping = result.output
    usage = result.usage
    return AIResult(
        mapping=mapping,
        model=used_model(result),
        seconds=round(seconds, 2),
        input_tokens=usage.input_tokens or 0,
        output_tokens=usage.output_tokens or 0,
        problems=validate_mapping(mapping, source_cols),
        self_corrections=self_corrections(result),
    )
