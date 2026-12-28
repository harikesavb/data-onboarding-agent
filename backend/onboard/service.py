r"""Onboarding service: accounts, file intake, versioned mappings, runs and publishing.

Lifecycle of an upload (one run):

  received -> mapping -> needs_review -> queued -> running -> succeeded | warning | failed
                     \-> queued (every file matched an approved mapping: no AI call, no review)

Each account sends the same exports again and again. A file is matched to its source by
name (date suffixes ignored). If its columns equal the approved mapping's columns, the
mapping is reused as is. If not (schema drift), a new draft version is made: known columns
keep their approved mapping and only the new columns are proposed by the mapper.
"""

from __future__ import annotations

import os
import re
import threading
import time
import traceback
from pathlib import Path

import duckdb

from .codegen import slug as _slug
from .engine import REJECT_LIMIT, SourceInput, Step, _short, build
from .loader import load_file
from .mapper_ai import ai_available, map_with_ai
from .mapper_rules import map_with_rules
from .models import ColumnMapping, FileMapping, validate_mapping
from .profile import FileProfile, profile_file
from .schema import KEY_COLUMN, TABLES
from .store import Store, enc, now
from .transforms import TransformPlan

ROOT = Path(__file__).resolve().parents[2]
ALLOWED_EXT = {".csv", ".txt", ".tsv", ".xlsx", ".xlsm", ".xls"}
MAX_BYTES = 20 * 1024 * 1024

DATA: Path = ROOT / "data" / "workspace"
_store: Store | None = None
_wh_locks: dict[str, threading.Lock] = {}
_wh_locks_guard = threading.Lock()


class NotFound(LookupError):
    pass


class Conflict(ValueError):
    pass


def init(data_dir: Path | str | None = None) -> Store:
    global _store, DATA
    DATA = Path(data_dir or os.getenv("DATA_DIR") or ROOT / "data" / "workspace").resolve()
    _store = Store(DATA / "meta.db")
    return _store


def db() -> Store:
    return _store or init()


# ---------- helpers ----------

_MONTHS = "jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec"
_DATE_SUFFIX = re.compile(
    rf"([\s_.\-]+(\d{{4}}([\s_.\-]?\d{{2}}){{0,2}}|\d{{8}}|({_MONTHS})[a-z]*[\s_.\-]?\d{{2,4}}))+$", re.I)


def source_key(file_name: str) -> str:
    """'pos_export_2027_01.csv' -> 'pos_export'. Files with the same key belong to one source."""
    stem = Path(file_name).stem
    stem = _DATE_SUFFIX.sub("", stem) or stem
    return _slug(stem)


def _account_slug(name: str) -> str:
    return re.sub(r"[^a-z0-9]+", "-", name.lower()).strip("-") or "account"


def account_dir(slug: str) -> Path:
    return DATA / "accounts" / slug


def _audit(account_id: int | None, actor: str, action: str, target: str | None = None,
           detail: str | None = None) -> None:
    db().run("INSERT INTO audit_log (account_id, ts, actor, action, target, detail) VALUES (?,?,?,?,?,?)",
             account_id, now(), actor, action, target, detail)


def _event(run_id: int, level: str, step: str, message: str) -> None:
    db().run("INSERT INTO run_events (run_id, ts, level, step, message) VALUES (?,?,?,?,?)",
             run_id, now(), level, step, message)


def _wh_lock(path: Path) -> threading.Lock:
    with _wh_locks_guard:
        return _wh_locks.setdefault(str(path), threading.Lock())


def effective_mapper(account: dict) -> str:
    return "ai" if account["mapper"] == "ai" and ai_available() else "rules"


# ---------- accounts ----------

def create_account(name: str, owner: str | None, mapper: str, actor: str) -> dict:
    name = name.strip()
    if not name:
        raise Conflict("Account name is required")
    if mapper not in ("ai", "rules"):
        raise Conflict("mapper must be 'ai' or 'rules'")
    base = slug = _account_slug(name)
    n = 2
    while db().one("SELECT 1 FROM accounts WHERE slug = ?", slug):
        slug, n = f"{base}-{n}", n + 1
    ts = now()
    aid = db().run("INSERT INTO accounts (slug, name, mapper, owner, created_at, updated_at) VALUES (?,?,?,?,?,?)",
                   slug, name, mapper, owner or actor, ts, ts)
    _audit(aid, actor, "account.created", name, f"mapper={mapper}")
    return get_account(slug)


def get_account(slug: str) -> dict:
    a = db().one("SELECT * FROM accounts WHERE slug = ?", slug)
    if not a:
        raise NotFound(f"account {slug!r} not found")
    return a


def update_account(slug: str, changes: dict, actor: str) -> dict:
    a = get_account(slug)
    allowed = {"status": {"onboarding", "live", "paused"}, "mapper": {"ai", "rules"}}
    for k, v in changes.items():
        if v is None:
            continue
        if k in allowed and v not in allowed[k]:
            raise Conflict(f"{k} must be one of {sorted(allowed[k])}")
        if k not in ("status", "mapper", "owner", "name"):
            continue
        if v != a[k]:
            db().run(f"UPDATE accounts SET {k} = ?, updated_at = ? WHERE id = ?", v, now(), a["id"])
            _audit(a["id"], actor, f"account.{k}_changed", a["name"], f"{a[k]} -> {v}")
    return get_account(slug)


def list_accounts() -> list[dict]:
    rows = db().all("""
        SELECT a.*,
          (SELECT count(*) FROM sources s WHERE s.account_id = a.id) AS sources,
          (SELECT count(*) FROM mapping_versions v JOIN sources s ON s.id = v.source_id
             WHERE s.account_id = a.id AND v.status = 'draft') AS pending_reviews,
          (SELECT id FROM runs r WHERE r.account_id = a.id ORDER BY id DESC LIMIT 1) AS last_run_id
        FROM accounts a ORDER BY a.updated_at DESC
    """)
    for r in rows:
        r["last_run"] = _run_summary(r.pop("last_run_id"))
    return rows


def account_detail(slug: str) -> dict:
    a = get_account(slug)
    sources = db().all("SELECT * FROM sources WHERE account_id = ? ORDER BY slug", a["id"])
    for s in sources:
        s.update(_source_state(s["id"]))
    runs = db().all("SELECT id FROM runs WHERE account_id = ? ORDER BY id DESC LIMIT 10", a["id"])
    a["sources"] = sources
    a["runs"] = [_run_summary(r["id"]) for r in runs]
    a["effective_mapper"] = effective_mapper(a)
    return a


def _source_state(source_id: int) -> dict:
    approved = db().one("SELECT id, version, approved_at, approved_by, plan IS NOT NULL AS has_plan "
                        "FROM mapping_versions WHERE source_id = ? AND status = 'approved'", source_id)
    draft = db().one("SELECT id, version, changes, created_at, mapped_by FROM mapping_versions "
                     "WHERE source_id = ? AND status = 'draft' ORDER BY version DESC LIMIT 1", source_id)
    last = db().one("SELECT rf.file_name, rf.rows, rf.run_id, r.created_at FROM run_files rf "
                    "JOIN runs r ON r.id = rf.run_id WHERE rf.source_id = ? ORDER BY rf.id DESC LIMIT 1", source_id)
    versions = db().one("SELECT count(*) AS n FROM mapping_versions WHERE source_id = ?", source_id)["n"]
    return {"approved": approved, "draft": draft, "last_file": last, "versions": versions}


# ---------- intake ----------

def ingest(slug: str, files: list[tuple[str, bytes]], actor: str, trigger: str = "upload") -> dict:
    a = get_account(slug)
    if not files:
        raise Conflict("No files")
    seen: dict[str, str] = {}
    for name, data in files:
        if Path(name).suffix.lower() not in ALLOWED_EXT:
            raise Conflict(f"{name}: only CSV and Excel files are accepted")
        if len(data) > MAX_BYTES:
            raise Conflict(f"{name}: larger than 20 MB")
        if not data:
            raise Conflict(f"{name}: file is empty")
        key = source_key(name)
        if key in seen:
            raise Conflict(f"{name} and {seen[key]} are both '{key}'. Upload one file per source at a time.")
        seen[key] = name
    ts = now()
    run_id = db().run("INSERT INTO runs (account_id, status, trigger, created_by, created_at) VALUES (?,?,?,?,?)",
                      a["id"], "received", trigger, actor, ts)
    inbox = account_dir(slug) / "inbox" / str(run_id)
    inbox.mkdir(parents=True, exist_ok=True)
    for name, data in files:
        safe = Path(name).name
        (inbox / safe).write_bytes(data)
        db().run("INSERT INTO run_files (run_id, file_name, path, size_bytes) VALUES (?,?,?,?)",
                 run_id, safe, (inbox / safe).relative_to(DATA).as_posix(), len(data))
        _event(run_id, "info", "receive", f"received {safe} ({len(data):,} bytes)")
    db().run("UPDATE accounts SET updated_at = ? WHERE id = ?", ts, a["id"])
    _audit(a["id"], actor, "files.uploaded", f"run #{run_id}", ", ".join(n for n, _ in files))
    return get_run(run_id)


def _propose(profile: FileProfile, mapper: str, run_id: int) -> tuple[FileMapping, str]:
    if mapper == "ai":
        try:
            res = map_with_ai(profile)
            note = f", self-corrected {res.self_corrections}x" if res.self_corrections else ""
            _event(run_id, "info", "map", f"{profile.file}: AI mapping in {res.seconds:.1f}s "
                                          f"({res.input_tokens + res.output_tokens:,} tokens{note})")
            return res.mapping, res.model
        except Exception as e:  # model overloaded, quota, network: fall back, don't block intake
            _event(run_id, "warn", "map", f"{profile.file}: AI mapper unavailable ({_short(e)}); used rule baseline")
    return map_with_rules(profile), "rules"


def merge_drift(prev: FileMapping, proposed: FileMapping, columns: list[str]) -> tuple[FileMapping, list[dict]]:
    """Keep the approved mapping for known columns; take the proposal only for new columns."""
    prev_by = {c.source_column: c for c in prev.columns}
    prop_by = {c.source_column: c for c in proposed.columns}
    out, changes = [], []
    for col in columns:
        if col in prev_by:
            out.append(prev_by[col])
        else:
            c = prop_by.get(col) or ColumnMapping(source_column=col, target_fields=[], confidence=0,
                                                  reason="not mapped by the mapper")
            out.append(c)
            changes.append({"column": col, "change": "added", "fields": c.target_fields})
    for col, c in prev_by.items():
        if col not in columns:
            changes.append({"column": col, "change": "removed", "fields": c.target_fields})
    return FileMapping(target_table=prev.target_table, columns=out), changes


def _create_draft(source_id: int, mapping: FileMapping, profile: FileProfile, columns: list[str],
                  changes: list[dict], mapped_by: str, based_on: int | None) -> dict:
    db().run("UPDATE mapping_versions SET status = 'discarded' WHERE source_id = ? AND status = 'draft'", source_id)
    n = db().one("SELECT coalesce(max(version), 0) + 1 AS n FROM mapping_versions WHERE source_id = ?", source_id)["n"]
    vid = db().run(
        "INSERT INTO mapping_versions (source_id, version, status, based_on, mapping, profile, columns, changes, "
        "problems, mapped_by, created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)",
        source_id, n, "draft", based_on, enc(mapping), enc(profile), enc(columns), enc(changes),
        enc(validate_mapping(mapping, columns)), mapped_by, now())
    return db().one("SELECT * FROM mapping_versions WHERE id = ?", vid)


def _intake(run_id: int) -> None:
    run = db().one("SELECT * FROM runs WHERE id = ?", run_id)
    a = db().one("SELECT * FROM accounts WHERE id = ?", run["account_id"])
    mapper = effective_mapper(a)
    if a["mapper"] == "ai" and mapper == "rules":
        _event(run_id, "warn", "map", "AI mapper selected but no model API key is set; using rule baseline")
    needs_review = False
    used: set[str] = set()
    for rf in db().all("SELECT * FROM run_files WHERE run_id = ? ORDER BY id", run_id):
        loaded = load_file(DATA / rf["path"])
        prof = profile_file(loaded)
        cols = [c.name for c in prof.columns]
        key = source_key(rf["file_name"])
        src = db().one("SELECT * FROM sources WHERE account_id = ? AND slug = ?", a["id"], key)
        if not src:
            sid = db().run("INSERT INTO sources (account_id, slug, created_at) VALUES (?,?,?)", a["id"], key, now())
            src = db().one("SELECT * FROM sources WHERE id = ?", sid)
        approved = db().one("SELECT * FROM mapping_versions WHERE source_id = ? AND status = 'approved'", src["id"])
        draft = db().one("SELECT * FROM mapping_versions WHERE source_id = ? AND status = 'draft' "
                         "ORDER BY version DESC LIMIT 1", src["id"])
        enc_info = f"{prof.rows:,} rows, {len(cols)} columns, {prof.encoding or 'xlsx'}"
        if approved and set(approved["columns"]) == set(cols):
            version, intake = approved, "matched"
            _event(run_id, "info", "match", f"{rf['file_name']} -> {key} v{approved['version']}: "
                                            f"columns unchanged, approved mapping reused ({enc_info})")
        elif draft and set(draft["columns"]) == set(cols):
            version, intake = draft, "drift" if approved else "new"
            needs_review = True
            _event(run_id, "info", "match", f"{rf['file_name']} -> {key}: draft v{draft['version']} is already "
                                            f"waiting for review ({enc_info})")
        else:
            proposed, mapped_by = _propose(prof, mapper, run_id)
            used.add(mapped_by)
            if approved:
                mapping, changes = merge_drift(FileMapping.model_validate(approved["mapping"]), proposed, cols)
                intake = "drift"
                added = [c["column"] for c in changes if c["change"] == "added"]
                removed = [c["column"] for c in changes if c["change"] == "removed"]
                _event(run_id, "warn", "match",
                       f"{rf['file_name']} -> {key}: schema drift against v{approved['version']}"
                       + (f"; added {added}" if added else "") + (f"; removed {removed}" if removed else ""))
            else:
                mapping, changes, intake = proposed, [], "new"
                _event(run_id, "info", "match", f"{rf['file_name']}: new source '{key}' ({enc_info})")
            version = _create_draft(src["id"], mapping, prof, cols, changes, mapped_by,
                                    approved["version"] if approved else None)
            needs_review = True
            _event(run_id, "info", "map", f"{key} v{version['version']} drafted by the {'rule baseline' if mapped_by == 'rules' else 'model API'}, waiting for review")
        if not src["target_table"]:
            db().run("UPDATE sources SET target_table = ? WHERE id = ?",
                     FileMapping.model_validate(version["mapping"]).target_table, src["id"])
        db().run("UPDATE run_files SET source_id = ?, mapping_version_id = ?, intake = ?, rows = ?, columns = ?, "
                 "profile = ? WHERE id = ?", src["id"], version["id"], intake, prof.rows, enc(cols), enc(prof), rf["id"])
    status = "needs_review" if needs_review else "queued"
    db().run("UPDATE runs SET status = ?, mapper = ? WHERE id = ?", status, ", ".join(sorted(used)) or None, run_id)
    _event(run_id, "info", "intake", "waiting for mapping review" if needs_review
           else "all files matched approved mappings; queued")


# ---------- mappings ----------

def _version_row(vid: int) -> dict:
    v = db().one("""SELECT v.*, s.slug AS source, s.account_id, a.slug AS account, a.name AS account_name
                    FROM mapping_versions v JOIN sources s ON s.id = v.source_id
                    JOIN accounts a ON a.id = s.account_id WHERE v.id = ?""", vid)
    if not v:
        raise NotFound(f"mapping version {vid} not found")
    return v


def get_version(vid: int) -> dict:
    v = _version_row(vid)
    v["previous"] = None
    if v["based_on"]:
        p = db().one("SELECT version, mapping, columns FROM mapping_versions WHERE source_id = ? AND version = ?",
                     v["source_id"], v["based_on"])
        v["previous"] = p
    v["versions"] = db().all("SELECT id, version, status, mapped_by, edited_by, created_at, approved_by, approved_at, "
                             "changes FROM mapping_versions WHERE source_id = ? ORDER BY version DESC", v["source_id"])
    v["waiting_runs"] = [r["run_id"] for r in db().all(
        "SELECT DISTINCT rf.run_id FROM run_files rf JOIN runs r ON r.id = rf.run_id "
        "WHERE rf.source_id = ? AND r.status = 'needs_review'", v["source_id"])]
    return v


def source_detail(account_slug: str, source_slug: str) -> dict:
    a = get_account(account_slug)
    s = db().one("SELECT * FROM sources WHERE account_id = ? AND slug = ?", a["id"], source_slug)
    if not s:
        raise NotFound(f"source {source_slug!r} not found")
    s.update(_source_state(s["id"]))
    s["versions_list"] = db().all("SELECT id, version, status, mapped_by, edited_by, created_at, approved_by, "
                                  "approved_at FROM mapping_versions WHERE source_id = ? ORDER BY version DESC", s["id"])
    s["files"] = db().all("SELECT rf.run_id, rf.file_name, rf.rows, rf.intake, r.status, r.created_at, "
                          "v.version FROM run_files rf JOIN runs r ON r.id = rf.run_id "
                          "LEFT JOIN mapping_versions v ON v.id = rf.mapping_version_id "
                          "WHERE rf.source_id = ? ORDER BY rf.id DESC LIMIT 20", s["id"])
    return s


def update_version(vid: int, mapping: FileMapping, actor: str) -> dict:
    v = _version_row(vid)
    if v["status"] == "draft":
        problems = validate_mapping(mapping, v["columns"])
        db().run("UPDATE mapping_versions SET mapping = ?, problems = ?, edited_by = ? WHERE id = ?",
                 enc(mapping), enc(problems), actor, vid)
        _audit(v["account_id"], actor, "mapping.edited", f"{v['source']} v{v['version']}")
        return get_version(vid)
    if v["status"] in ("approved", "superseded"):
        prof = FileProfile.model_validate(v["profile"])
        new = _create_draft(v["source_id"], mapping, prof, v["columns"], [], v["mapped_by"], v["version"])
        db().run("UPDATE mapping_versions SET edited_by = ? WHERE id = ?", actor, new["id"])
        _audit(v["account_id"], actor, "mapping.draft_created", f"{v['source']} v{new['version']}",
               f"edited from v{v['version']}")
        return get_version(new["id"])
    raise Conflict(f"v{v['version']} is {v['status']} and cannot be edited")


def approve_version(vid: int, actor: str) -> dict:
    v = _version_row(vid)
    if v["status"] != "draft":
        raise Conflict(f"v{v['version']} is {v['status']}, only drafts can be approved")
    if v["problems"]:
        raise Conflict("Fix these before approving: " + "; ".join(v["problems"]))
    ts = now()
    db().run("UPDATE mapping_versions SET status = 'superseded' WHERE source_id = ? AND status = 'approved'",
             v["source_id"])
    db().run("UPDATE mapping_versions SET status = 'approved', approved_by = ?, approved_at = ? WHERE id = ?",
             actor, ts, vid)
    db().run("UPDATE sources SET target_table = ? WHERE id = ?", v["mapping"]["target_table"], v["source_id"])
    n = len(v["changes"])
    _audit(v["account_id"], actor, "mapping.approved", f"{v['source']} v{v['version']}",
           f"{n} column change{'s' if n != 1 else ''}" if v["based_on"] else "first version")
    _release_waiting_runs(v["account_id"], actor)
    return get_version(vid)


def discard_version(vid: int, actor: str) -> dict:
    v = _version_row(vid)
    if v["status"] != "draft":
        raise Conflict("Only drafts can be discarded")
    db().run("UPDATE mapping_versions SET status = 'discarded' WHERE id = ?", vid)
    _audit(v["account_id"], actor, "mapping.discarded", f"{v['source']} v{v['version']}")
    return get_version(vid)


def _release_waiting_runs(account_id: int, actor: str) -> None:
    for run in db().all("SELECT id FROM runs WHERE account_id = ? AND status = 'needs_review'", account_id):
        ready = True
        for rf in db().all("SELECT * FROM run_files WHERE run_id = ?", run["id"]):
            ap = db().one("SELECT id, columns FROM mapping_versions WHERE source_id = ? AND status = 'approved'",
                          rf["source_id"])
            if ap and set(ap["columns"]) == set(rf["columns"] or []):
                db().run("UPDATE run_files SET mapping_version_id = ? WHERE id = ?", ap["id"], rf["id"])
            else:
                ready = False
        if ready:
            db().run("UPDATE runs SET status = 'queued' WHERE id = ?", run["id"])
            _event(run["id"], "info", "review", f"mappings approved by {actor}; queued")


# ---------- runs ----------

def _run_summary(run_id: int | None) -> dict | None:
    if run_id is None:
        return None
    r = db().one("SELECT r.id, r.status, r.trigger, r.created_by, r.mapper, r.created_at, r.started_at, "
                 "r.finished_at, r.attempts, r.rows_in, r.rows_loaded, r.rows_rejected, r.error, "
                 "a.slug AS account, a.name AS account_name FROM runs r JOIN accounts a ON a.id = r.account_id "
                 "WHERE r.id = ?", run_id)
    if r:
        r["files"] = [f["file_name"] for f in db().all("SELECT file_name FROM run_files WHERE run_id = ? ORDER BY id",
                                                       run_id)]
    return r


def list_runs(account_slug: str | None = None, limit: int = 100) -> list[dict]:
    if account_slug:
        a = get_account(account_slug)
        ids = db().all("SELECT id FROM runs WHERE account_id = ? ORDER BY id DESC LIMIT ?", a["id"], limit)
    else:
        ids = db().all("SELECT id FROM runs ORDER BY id DESC LIMIT ?", limit)
    return [_run_summary(r["id"]) for r in ids]


def get_run(run_id: int) -> dict:
    r = _run_summary(run_id)
    if not r:
        raise NotFound(f"run {run_id} not found")
    full = db().one("SELECT report FROM runs WHERE id = ?", run_id)
    r["report"] = full["report"]
    r["file_list"] = db().all(
        "SELECT rf.id, rf.file_name, rf.size_bytes, rf.rows, rf.intake, rf.columns, s.slug AS source, "
        "v.id AS version_id, v.version, v.status AS version_status FROM run_files rf "
        "LEFT JOIN sources s ON s.id = rf.source_id LEFT JOIN mapping_versions v ON v.id = rf.mapping_version_id "
        "WHERE rf.run_id = ? ORDER BY rf.id", run_id)
    r["events"] = db().all("SELECT ts, level, step, message FROM run_events WHERE run_id = ? ORDER BY id", run_id)
    return r


def retry_run(run_id: int, actor: str) -> dict:
    r = db().one("SELECT * FROM runs WHERE id = ?", run_id)
    if not r:
        raise NotFound(f"run {run_id} not found")
    if r["status"] != "failed":
        raise Conflict("Only failed runs can be retried")
    missing = db().one("SELECT count(*) AS n FROM run_files WHERE run_id = ? AND mapping_version_id IS NULL",
                       run_id)["n"]
    status = "received" if missing else "queued"
    db().run("UPDATE runs SET status = ?, error = NULL, report = NULL, started_at = NULL, finished_at = NULL "
             "WHERE id = ?", status, run_id)
    if status == "queued":
        _release_waiting_runs(r["account_id"], actor)
    _event(run_id, "info", "retry", f"retried by {actor}")
    _audit(r["account_id"], actor, "run.retried", f"run #{run_id}")
    return get_run(run_id)


def _claim(from_status: str, to_status: str) -> int | None:
    row = db().one("SELECT id FROM runs WHERE status = ? ORDER BY id LIMIT 1", from_status)
    if not row:
        return None
    extra = ", started_at = ?" if to_status == "running" else ""
    args = [to_status] + ([now()] if extra else []) + [row["id"], from_status]
    changed = db().run(f"UPDATE runs SET status = ?{extra} WHERE id = ? AND status = ?", *args)
    return row["id"] if changed else None


def work_once() -> bool:
    """Process one job. Returns False when there was nothing to do."""
    rid = _claim("received", "mapping")
    if rid is not None:
        try:
            _intake(rid)
        except Exception as e:
            _fail(rid, "intake", e)
        return True
    rid = _claim("queued", "running")
    if rid is not None:
        try:
            execute_run(rid)
        except Exception as e:
            _fail(rid, "run", e)
        return True
    return False


def drain(max_jobs: int = 100) -> None:
    for _ in range(max_jobs):
        if not work_once():
            return


def recover_interrupted() -> None:
    """Jobs that were in progress when the server stopped go back to the queue."""
    for rid in [r["id"] for r in db().all("SELECT id FROM runs WHERE status = 'mapping'")]:
        db().run("UPDATE runs SET status = 'received' WHERE id = ?", rid)
        _event(rid, "warn", "worker", "intake interrupted by a restart; requeued")
    for rid in [r["id"] for r in db().all("SELECT id FROM runs WHERE status = 'running'")]:
        db().run("UPDATE runs SET status = 'queued', started_at = NULL WHERE id = ?", rid)
        _event(rid, "warn", "worker", "run interrupted by a restart; requeued")


def _fail(run_id: int, step: str, e: Exception) -> None:
    msg = f"{type(e).__name__}: {str(e).splitlines()[0][:300] if str(e) else ''}"
    db().run("UPDATE runs SET status = 'failed', error = ?, finished_at = ? WHERE id = ?", msg, now(), run_id)
    _event(run_id, "error", step, msg)
    frames = traceback.extract_tb(e.__traceback__)[-4:]
    _event(run_id, "error", "trace", "\n".join(f"{Path(f.filename).name}:{f.lineno} in {f.name}: {f.line}" for f in frames))


def execute_run(run_id: int) -> None:
    run = db().one("SELECT * FROM runs WHERE id = ?", run_id)
    a = db().one("SELECT * FROM accounts WHERE id = ?", run["account_id"])
    mode = effective_mapper(a)
    files = db().all("""SELECT rf.*, s.slug AS source, v.mapping, v.plan, v.version, v.id AS vid
                        FROM run_files rf JOIN sources s ON s.id = rf.source_id
                        JOIN mapping_versions v ON v.id = rf.mapping_version_id WHERE rf.run_id = ?""", run_id)
    inputs = [SourceInput(source=f["source"], path=DATA / f["path"],
                          profile=FileProfile.model_validate(f["profile"]),
                          mapping=FileMapping.model_validate(f["mapping"]),
                          plan=TransformPlan.model_validate(f["plan"]) if f["plan"] else None) for f in files]
    _event(run_id, "info", "run", f"started: {len(inputs)} sources, cleaning rules by "
                                  f"{'AI' if mode == 'ai' else 'rule baseline'}")
    t0 = time.perf_counter()
    workdir = account_dir(a["slug"]) / "runs" / str(run_id)
    report = build(workdir, inputs, mode, log=lambda level, step, msg: _event(run_id, level, step, msg))

    if report.status in ("succeeded", "warning"):
        t1 = time.perf_counter()
        published = _publish(a, run_id, workdir / "build.duckdb", [s.source for s in inputs])
        report.steps.append(Step(name="publish", seconds=round(time.perf_counter() - t1, 2),
                                                  detail=published))
        _event(run_id, "info", "publish", published)
        for f in files:
            if f["source"] in report.plans_changed:
                db().run("UPDATE mapping_versions SET plan = ? WHERE id = ?", enc(report.plans[f["source"]]), f["vid"])
                _event(run_id, "info", "publish", f"saved cleaning rules to {f['source']} v{f['version']}; "
                                                  f"next file with these columns needs no AI call")
    else:
        _event(run_id, "error", "run", f"not published: {report.reason}")

    srcs = report.stats.get("sources", {})
    models = sorted(set(filter(None, (run["mapper"] or "").split(", "))) | set(report.models_used)
                    | ({"rules"} if mode == "rules" else set()))
    db().run("UPDATE runs SET mapper = ? WHERE id = ?", ", ".join(models) or None, run_id)
    db().run("UPDATE runs SET status = ?, finished_at = ?, attempts = ?, rows_in = ?, rows_loaded = ?, "
             "rows_rejected = ?, error = ?, report = ? WHERE id = ?",
             report.status, now(), len(report.attempts),
             sum(s["raw_rows"] for s in srcs.values()) if srcs else None,
             sum(s["loaded_rows"] for s in srcs.values()) if srcs else None,
             sum(s["rejected_rows"] for s in srcs.values()) if srcs else None,
             report.reason if report.status == "failed" else None, enc(report), run_id)
    _event(run_id, "error" if report.status == "failed" else "warn" if report.status == "warning" else "info",
           "run", f"{report.status} in {time.perf_counter() - t0:.1f}s"
                  + (f" ({report.reason})" if report.reason else ""))
    db().run("UPDATE accounts SET updated_at = ? WHERE id = ?", now(), a["id"])


# ---------- publish + data access ----------

def warehouse_path(slug: str) -> Path:
    return account_dir(slug) / "warehouse.duckdb"


def _publish(a: dict, run_id: int, build_db: Path, sources: list[str]) -> str:
    """Merge the run's clean tables into the account warehouse (upsert by key) and quarantine rejects."""
    wh = warehouse_path(a["slug"])
    wh.parent.mkdir(parents=True, exist_ok=True)
    with _wh_lock(wh):
        con = duckdb.connect(str(wh))
        try:
            con.execute("ATTACH '" + build_db.as_posix().replace("'", "''") + "' AS b (READ_ONLY)")
            built = {r[0] for r in con.execute(
                "SELECT table_name FROM duckdb_tables() WHERE database_name = 'b' AND schema_name = 'main'").fetchall()}
            parts = []
            for table in TABLES:
                if table not in built:
                    continue
                key = KEY_COLUMN[table]
                con.execute(f"CREATE TABLE IF NOT EXISTS {table} AS SELECT *, CAST(NULL AS BIGINT) AS _run_id, "
                            f"CAST(NULL AS TIMESTAMP) AS _loaded_at FROM b.main.{table} LIMIT 0")
                replaced = con.execute(f"SELECT count(*) FROM {table} WHERE {key} IN "
                                       f"(SELECT {key} FROM b.main.{table})").fetchone()[0]
                con.execute(f"DELETE FROM {table} WHERE {key} IN (SELECT {key} FROM b.main.{table})")
                n = con.execute(f"INSERT INTO {table} BY NAME SELECT *, {int(run_id)} AS _run_id, "
                                f"now()::TIMESTAMP AS _loaded_at FROM b.main.{table}").fetchone()[0]
                parts.append(f"{table}: {n:,} rows ({n - replaced:,} new, {replaced:,} updated)")
            con.execute("""CREATE TABLE IF NOT EXISTS quarantine (
                run_id BIGINT, target_table VARCHAR, source_system VARCHAR, source_row BIGINT,
                record_key VARCHAR, reason VARCHAR, record JSON, quarantined_at TIMESTAMP)""")
            q = 0
            for s in sources:
                q += con.execute(f"""
                    INSERT INTO quarantine
                    SELECT {int(run_id)}, q.target_table, q.source_system, q.source_row, q.record_key, q.reason,
                           to_json(r), now()::TIMESTAMP
                    FROM b.main.rejected_rows q JOIN b.raw.{s} r ON r.__row_id = q.source_row
                    WHERE q.source_system = ?""", [s]).fetchone()[0]
            parts.append(f"quarantine: {q:,} rows")
            stats = {t: con.execute(f"SELECT count(*) FROM {t}").fetchone()[0]
                     for t in TABLES if t in built or _has_table(con, t)}
            stats["quarantined"] = con.execute("SELECT count(*) FROM quarantine").fetchone()[0]
            stats["last_published_run"] = run_id
        finally:
            con.close()
    db().run("UPDATE accounts SET stats = ? WHERE id = ?", enc(stats), a["id"])
    return "; ".join(parts)


def _has_table(con, name: str) -> bool:
    return bool(con.execute("SELECT 1 FROM duckdb_tables() WHERE database_name = current_database() "
                            "AND table_name = ?", [name]).fetchone())


def _rows(con, sql: str, args: list | None = None) -> dict:
    cur = con.execute(sql, args or [])
    cols = [c[0] for c in cur.description]
    return {"columns": cols, "rows": [[None if v is None else str(v) for v in r] for r in cur.fetchall()]}


def table_preview(slug: str, table: str, limit: int = 100, offset: int = 0, source: str | None = None) -> dict:
    get_account(slug)
    if table not in TABLES:
        raise NotFound(f"unknown table {table!r}")
    wh = warehouse_path(slug)
    if not wh.exists():
        return {"columns": [], "rows": [], "total": 0}
    with _wh_lock(wh):
        con = duckdb.connect(str(wh))
        try:
            if not _has_table(con, table):
                return {"columns": [], "rows": [], "total": 0}
            where, args = ("WHERE source_system = ?", [source]) if source else ("", [])
            total = con.execute(f"SELECT count(*) FROM {table} {where}", args).fetchone()[0]
            out = _rows(con, f"SELECT * FROM {table} {where} ORDER BY {KEY_COLUMN[table]} "
                             f"LIMIT {int(limit)} OFFSET {int(offset)}", args)
        finally:
            con.close()
    out["total"] = total
    return out


def run_output(run_id: int, table: str, limit: int = 100) -> dict:
    r = db().one("SELECT r.id, a.slug FROM runs r JOIN accounts a ON a.id = r.account_id WHERE r.id = ?", run_id)
    if not r:
        raise NotFound(f"run {run_id} not found")
    if table not in (*TABLES, "rejected_rows"):
        raise NotFound(f"unknown table {table!r}")
    path = account_dir(r["slug"]) / "runs" / str(run_id) / "build.duckdb"
    if not path.exists():
        return {"columns": [], "rows": []}
    con = duckdb.connect(str(path), read_only=True)
    try:
        if not _has_table(con, table):
            return {"columns": [], "rows": []}
        return _rows(con, f"SELECT * FROM {table} LIMIT {int(limit)}")
    finally:
        con.close()


def quarantine(slug: str, limit: int = 200, run_id: int | None = None) -> dict:
    get_account(slug)
    wh = warehouse_path(slug)
    empty = {"columns": [], "rows": [], "total": 0, "by_reason": []}
    if not wh.exists():
        return empty
    with _wh_lock(wh):
        con = duckdb.connect(str(wh))
        try:
            if not _has_table(con, "quarantine"):
                return empty
            where, args = ("WHERE run_id = ?", [run_id]) if run_id else ("", [])
            total = con.execute(f"SELECT count(*) FROM quarantine {where}", args).fetchone()[0]
            out = _rows(con, f"SELECT run_id, quarantined_at, source_system, target_table, source_row, record_key, "
                             f"reason, record FROM quarantine {where} ORDER BY run_id DESC, source_system, source_row "
                             f"LIMIT {int(limit)}", args)
            out["by_reason"] = [list(r) for r in con.execute(
                f"SELECT source_system, split_part(reason, ':', 1) AS field, count(*) FROM quarantine {where} "
                f"GROUP BY 1, 2 ORDER BY 3 DESC", args).fetchall()]
        finally:
            con.close()
    out["total"] = total
    return out


def audit(slug: str, limit: int = 200) -> list[dict]:
    a = get_account(slug)
    return db().all("SELECT ts, actor, action, target, detail FROM audit_log WHERE account_id = ? "
                    "ORDER BY id DESC LIMIT ?", a["id"], limit)


def reject_limit() -> float:
    return REJECT_LIMIT
