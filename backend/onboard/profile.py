"""Profile every column with DuckDB: emptiness, distinct values, samples and value patterns."""

from __future__ import annotations

import duckdb
from pydantic import BaseModel

from .loader import LoadedFile

# Value patterns checked on every non-empty value (full-match regex, DuckDB syntax).
PATTERNS: dict[str, str] = {
    "email": r"[^@\s]+@[^@\s]+\.[A-Za-z]{2,}",
    "phone": r"\+?[0-9][0-9 ()\-]{8,17}[0-9]",
    "date": (
        r"\d{4}-\d{2}-\d{2}([T ][0-9:.]+([+-]\d{2}:?\d{2}|Z)?)?"  # ISO
        r"|\d{1,2}[/.-]\d{1,2}[/.-]\d{2,4}"                       # 05/03/2024
        r"|[A-Za-z]{3,9} \d{1,2},? \d{4}"                          # Mar 05 2024
        r"|(19|20)\d{2}(0[1-9]|1[0-2])(0[1-9]|[12]\d|3[01])"      # 20240305
    ),
    "integer": r"-?\d+",
    "decimal": r"-?\d{1,3}([,.]\d{3})*([.,]\d+)?|-?\d+[.,]\d+",
    "money": r"[₹$€£]\s?-?[\d,.]+|-?[\d,.]+\s?(INR|USD|EUR|GBP)",
    "code": r"[A-Za-z]{0,4}[-_]?\d{3,}",
}


class ColumnProfile(BaseModel):
    name: str
    non_empty: int
    empty_pct: float
    distinct: int
    samples: list[str]
    patterns: dict[str, float]  # pattern -> share of non-empty values matching
    top_values: list[str] | None = None  # only for low-cardinality columns


class FileProfile(BaseModel):
    file: str
    rows: int
    encoding: str | None
    delimiter: str | None
    columns: list[ColumnProfile]


def profile_file(loaded: LoadedFile) -> FileProfile:
    con = duckdb.connect()
    con.register("t", loaded.df)
    rows = len(loaded.df)
    cols: list[ColumnProfile] = []
    for name in loaded.df.columns:
        c = f'"{name.replace(chr(34), chr(34) * 2)}"'
        pattern_sql = ", ".join(
            f"avg(CASE WHEN regexp_full_match({c}, '{rx}') THEN 1 ELSE 0 END) FILTER (WHERE {c} IS NOT NULL)"
            for rx in (p.replace("'", "''") for p in PATTERNS.values())
        )
        non_empty, distinct, *ratios = con.execute(
            f"SELECT count({c}), count(DISTINCT {c}), {pattern_sql} FROM t"
        ).fetchone()
        samples = [r[0] for r in con.execute(
            f"SELECT DISTINCT {c} FROM t WHERE {c} IS NOT NULL LIMIT 5"
        ).fetchall()]
        top = None
        if 0 < distinct <= 12:
            top = [r[0] for r in con.execute(
                f"SELECT {c} FROM t WHERE {c} IS NOT NULL GROUP BY 1 ORDER BY count(*) DESC LIMIT 12"
            ).fetchall()]
        patterns = {k: round(v or 0.0, 3) for k, v in zip(PATTERNS, ratios) if (v or 0) > 0}
        cols.append(ColumnProfile(
            name=name,
            non_empty=non_empty,
            empty_pct=round(100 * (rows - non_empty) / rows, 1) if rows else 0.0,
            distinct=distinct,
            samples=samples,
            patterns=patterns,
            top_values=top,
        ))
    con.close()
    return FileProfile(file=loaded.name, rows=rows, encoding=loaded.encoding,
                       delimiter=loaded.delimiter, columns=cols)
