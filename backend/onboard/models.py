"""Shapes of a proposed mapping, shared by every mapper (rules, AI)."""

from __future__ import annotations

from typing import Literal

from pydantic import BaseModel, Field

from .schema import TABLES, TARGET_SCHEMA


class ColumnMapping(BaseModel):
    source_column: str = Field(description="Exact column name from the source file")
    target_fields: list[str] = Field(
        description="Target field(s) this column fills, in the chosen table. "
                    "Empty list = column is not needed and should be ignored. "
                    "Use two fields when one column holds two things (e.g. 'Last, First' names)."
    )
    confidence: float = Field(ge=0, le=1, description="How sure you are, 0 to 1")
    reason: str = Field(description="One short sentence explaining the choice")


class FileMapping(BaseModel):
    target_table: Literal[TABLES]  # type: ignore[valid-type]
    columns: list[ColumnMapping]


def validate_mapping(mapping: FileMapping, source_columns: list[str]) -> list[str]:
    """Return a list of problems; an empty list means the mapping is usable."""
    problems: list[str] = []
    allowed = set(TARGET_SCHEMA[mapping.target_table])
    seen = [c.source_column for c in mapping.columns]
    missing = set(source_columns) - set(seen)
    extra = set(seen) - set(source_columns)
    if missing:
        problems.append(f"Columns not mapped: {sorted(missing)}")
    if extra:
        problems.append(f"Unknown columns: {sorted(extra)}")
    if len(seen) != len(set(seen)):
        problems.append("A source column appears more than once")
    used: dict[str, str] = {}
    for c in mapping.columns:
        for f in c.target_fields:
            if f not in allowed:
                problems.append(f"{c.source_column!r} -> {f!r} is not a field of {mapping.target_table}")
            elif f in used:
                problems.append(f"Field {f!r} filled by both {used[f]!r} and {c.source_column!r}")
            else:
                used[f] = c.source_column
    return problems
