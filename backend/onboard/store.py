"""Metadata store (SQLite): accounts, sources, mapping versions, runs, run events, audit log.

Warehouse data lives in DuckDB files; this database only holds the control plane.
"""

from __future__ import annotations

import json
import sqlite3
from contextlib import contextmanager
from datetime import datetime, timezone
from pathlib import Path

SCHEMA = """
CREATE TABLE IF NOT EXISTS accounts (
    id          INTEGER PRIMARY KEY,
    slug        TEXT NOT NULL UNIQUE,
    name        TEXT NOT NULL,
    status      TEXT NOT NULL DEFAULT 'onboarding',   -- onboarding | live | paused
    mapper      TEXT NOT NULL DEFAULT 'ai',           -- ai | rules
    owner       TEXT,
    stats       TEXT NOT NULL DEFAULT '{}',
    created_at  TEXT NOT NULL,
    updated_at  TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS sources (
    id           INTEGER PRIMARY KEY,
    account_id   INTEGER NOT NULL REFERENCES accounts(id),
    slug         TEXT NOT NULL,
    target_table TEXT,
    created_at   TEXT NOT NULL,
    UNIQUE (account_id, slug)
);
CREATE TABLE IF NOT EXISTS mapping_versions (
    id           INTEGER PRIMARY KEY,
    source_id    INTEGER NOT NULL REFERENCES sources(id),
    version      INTEGER NOT NULL,
    status       TEXT NOT NULL,          -- draft | approved | superseded | discarded
    based_on     INTEGER,                -- version number this draft started from
    mapping      TEXT NOT NULL,
    plan         TEXT,                   -- cleaning rules saved after a successful run
    profile      TEXT NOT NULL,
    columns      TEXT NOT NULL,
    changes      TEXT NOT NULL DEFAULT '[]',
    problems     TEXT NOT NULL DEFAULT '[]',
    mapped_by    TEXT NOT NULL,
    edited_by    TEXT,
    created_at   TEXT NOT NULL,
    approved_by  TEXT,
    approved_at  TEXT,
    UNIQUE (source_id, version)
);
CREATE TABLE IF NOT EXISTS runs (
    id           INTEGER PRIMARY KEY,
    account_id   INTEGER NOT NULL REFERENCES accounts(id),
    status       TEXT NOT NULL,          -- received | mapping | needs_review | queued | running | succeeded | warning | failed
    trigger      TEXT NOT NULL,
    created_by   TEXT NOT NULL,
    mapper       TEXT,
    created_at   TEXT NOT NULL,
    started_at   TEXT,
    finished_at  TEXT,
    attempts     INTEGER,
    rows_in      INTEGER,
    rows_loaded  INTEGER,
    rows_rejected INTEGER,
    error        TEXT,
    report       TEXT
);
CREATE TABLE IF NOT EXISTS run_files (
    id                 INTEGER PRIMARY KEY,
    run_id             INTEGER NOT NULL REFERENCES runs(id),
    file_name          TEXT NOT NULL,
    path               TEXT NOT NULL,
    size_bytes         INTEGER,
    source_id          INTEGER REFERENCES sources(id),
    mapping_version_id INTEGER REFERENCES mapping_versions(id),
    intake             TEXT,             -- new | matched | drift
    rows               INTEGER,
    columns            TEXT,
    profile            TEXT
);
CREATE TABLE IF NOT EXISTS run_events (
    id       INTEGER PRIMARY KEY,
    run_id   INTEGER NOT NULL REFERENCES runs(id),
    ts       TEXT NOT NULL,
    level    TEXT NOT NULL,
    step     TEXT NOT NULL,
    message  TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS audit_log (
    id          INTEGER PRIMARY KEY,
    account_id  INTEGER REFERENCES accounts(id),
    ts          TEXT NOT NULL,
    actor       TEXT NOT NULL,
    action      TEXT NOT NULL,
    target      TEXT,
    detail      TEXT
);
CREATE INDEX IF NOT EXISTS ix_runs_account ON runs(account_id, id);
CREATE INDEX IF NOT EXISTS ix_runs_status ON runs(status);
CREATE INDEX IF NOT EXISTS ix_events_run ON run_events(run_id, id);
CREATE INDEX IF NOT EXISTS ix_versions_source ON mapping_versions(source_id, version);
"""

JSON_COLUMNS = {"stats", "mapping", "plan", "profile", "columns", "changes", "problems", "report"}


def now() -> str:
    return datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def _decode(row: sqlite3.Row | None) -> dict | None:
    if row is None:
        return None
    out = dict(row)
    for k in JSON_COLUMNS & out.keys():
        if isinstance(out[k], str):
            out[k] = json.loads(out[k])
    return out


def enc(value) -> str | None:
    """JSON-encode a value for a JSON column (pydantic models included)."""
    if value is None:
        return None
    if hasattr(value, "model_dump"):
        value = value.model_dump(mode="json")
    return json.dumps(value, ensure_ascii=False, default=str)


class Store:
    def __init__(self, path: Path):
        self.path = path
        path.parent.mkdir(parents=True, exist_ok=True)
        with self.tx() as con:
            con.execute("PRAGMA journal_mode=WAL")
            con.executescript(SCHEMA)

    @contextmanager
    def tx(self):
        con = sqlite3.connect(self.path, timeout=30, check_same_thread=False)
        con.row_factory = sqlite3.Row
        con.execute("PRAGMA foreign_keys=ON")
        try:
            yield con
            con.commit()
        except BaseException:
            con.rollback()
            raise
        finally:
            con.close()

    def one(self, sql: str, *args) -> dict | None:
        with self.tx() as con:
            return _decode(con.execute(sql, args).fetchone())

    def all(self, sql: str, *args) -> list[dict]:
        with self.tx() as con:
            return [_decode(r) for r in con.execute(sql, args).fetchall()]

    def run(self, sql: str, *args) -> int:
        """Execute a write; returns lastrowid (inserts) or rowcount (updates)."""
        with self.tx() as con:
            cur = con.execute(sql, args)
            return cur.lastrowid if sql.lstrip().upper().startswith("INSERT") else cur.rowcount
