"""Read messy customer files (CSV with unknown encoding/delimiter, Excel) into string tables."""

from __future__ import annotations

import csv
from dataclasses import dataclass
from pathlib import Path

import pandas as pd

ENCODINGS = ("utf-8-sig", "cp1252", "latin-1")


@dataclass
class LoadedFile:
    name: str
    df: pd.DataFrame  # every column as text; empty cells are None
    encoding: str | None = None
    delimiter: str | None = None
    sheet: str | None = None


def _detect_encoding(raw: bytes) -> str:
    for enc in ENCODINGS:
        try:
            raw.decode(enc)
            return enc
        except UnicodeDecodeError:
            continue
    return "latin-1"  # decodes any byte sequence


def _detect_delimiter(text: str) -> str:
    sample = "\n".join(text.splitlines()[:50])
    try:
        return csv.Sniffer().sniff(sample, delimiters=",;\t|").delimiter
    except csv.Error:
        return ","


def _clean(df: pd.DataFrame) -> pd.DataFrame:
    df = df.astype("string").apply(lambda s: s.str.strip())
    df = df.replace({"": None})
    df.columns = [str(c).strip() for c in df.columns]
    return df.astype(object).where(df.notna(), None)


def load_file(path: str | Path) -> LoadedFile:
    path = Path(path)
    suffix = path.suffix.lower()
    if suffix in (".xlsx", ".xlsm", ".xls"):
        sheets = pd.read_excel(path, sheet_name=None, dtype=str)
        sheet, df = next(iter(sheets.items()))  # v1: first sheet only
        return LoadedFile(path.name, _clean(df), sheet=sheet)
    if suffix in (".csv", ".txt", ".tsv"):
        raw = path.read_bytes()
        enc = _detect_encoding(raw)
        text = raw.decode(enc)
        delim = _detect_delimiter(text)
        df = pd.read_csv(path, dtype=str, sep=delim, encoding=enc, keep_default_na=False)
        return LoadedFile(path.name, _clean(df), encoding=enc, delimiter=delim)
    raise ValueError(f"Unsupported file type: {path.name}")
