"""HTTP API.

Run (dev):  uv run uvicorn api.main:app --app-dir backend --reload --port 8765

The acting user is taken from the X-Actor header (set in the web app's settings).
There is no authentication: this is a single-tenant demo, run it on localhost only.
"""

from __future__ import annotations

import json
import os
from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import FastAPI, File, Header, HTTPException, Request, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel

from onboard import service as S
from onboard.engine import MAX_ATTEMPTS, REJECT_LIMIT, REPAIR_MIN_SHARE
from onboard.mapper_ai import DEFAULT_MODEL, FALLBACK_MODELS, ai_available
from onboard.models import FileMapping
from onboard.schema import CONTRACT, CONTRACT_PATH
from onboard.worker import Worker

ROOT = Path(__file__).resolve().parents[2]
SAMPLE_SETS = {"initial": ROOT / "data" / "samples", "next_month": ROOT / "data" / "samples_next"}
RESULTS = ROOT / "evals" / "results"
FRONTEND = ROOT / "frontend" / "dist"


@asynccontextmanager
async def lifespan(app: FastAPI):
    S.init()
    worker = None
    if os.getenv("ONBOARD_WORKER", "1") != "0":
        worker = Worker()
        worker.start()
    yield
    if worker:
        worker.stop()


app = FastAPI(title="Data Onboarding", version="0.2.0", lifespan=lifespan)
app.add_middleware(CORSMiddleware, allow_origins=["http://localhost:5173"], allow_methods=["*"],
                   allow_headers=["*"])


@app.exception_handler(S.NotFound)
async def _not_found(_: Request, e: S.NotFound):
    return JSONResponse({"detail": str(e)}, status_code=404)


@app.exception_handler(S.Conflict)
async def _conflict(_: Request, e: S.Conflict):
    return JSONResponse({"detail": str(e)}, status_code=409)


def actor_of(x_actor: str | None) -> str:
    a = (x_actor or "").strip()
    return a[:60] if a else "ops"


# ---------- system ----------

@app.get("/api/health")
def health():
    return {"ok": True, "ai_available": ai_available(), "model": DEFAULT_MODEL,
            "fallbacks": FALLBACK_MODELS, "reject_limit": REJECT_LIMIT, "repair_min_share": REPAIR_MIN_SHARE,
            "max_attempts": MAX_ATTEMPTS}


@app.get("/api/contract")
def contract():
    return {"path": CONTRACT_PATH.relative_to(ROOT).as_posix() if CONTRACT_PATH.is_relative_to(ROOT)
            else str(CONTRACT_PATH), "contract": CONTRACT,
            "text": CONTRACT_PATH.read_text(encoding="utf-8")}


@app.get("/api/evals")
def evals():
    """Latest saved result of each eval type."""
    out = {}
    for kind, key in (("mapping", "mapper"), ("pipeline", "mode")):
        latest: dict[str, dict] = {}
        for f in sorted(RESULTS.glob(f"{kind}_*.json")):
            for r in json.loads(f.read_text(encoding="utf-8")):
                if kind == "pipeline" and "status" not in r:
                    continue  # results from before the account/versioning rebuild
                latest[r[key]] = {**r, "file": f.name, "measured": f.stem.split("_", 1)[1]}
        if latest:
            out[kind] = {"results": list(latest.values())}
    return out


# ---------- accounts ----------

class NewAccount(BaseModel):
    name: str
    owner: str | None = None
    mapper: str = "ai"


class AccountPatch(BaseModel):
    name: str | None = None
    status: str | None = None
    mapper: str | None = None
    owner: str | None = None


@app.get("/api/accounts")
def accounts():
    return S.list_accounts()


@app.post("/api/accounts", status_code=201)
def create_account(body: NewAccount, x_actor: str | None = Header(None)):
    return S.create_account(body.name, body.owner, body.mapper, actor_of(x_actor))


@app.get("/api/accounts/{slug}")
def account(slug: str):
    return S.account_detail(slug)


@app.patch("/api/accounts/{slug}")
def patch_account(slug: str, body: AccountPatch, x_actor: str | None = Header(None)):
    return S.update_account(slug, body.model_dump(), actor_of(x_actor))


@app.post("/api/accounts/{slug}/uploads", status_code=201)
async def upload(slug: str, files: list[UploadFile] = File(...), x_actor: str | None = Header(None)):
    payload = []
    for f in files:
        data = await f.read(S.MAX_BYTES + 1)
        payload.append((Path(f.filename or "upload").name, data))
    return S.ingest(slug, payload, actor_of(x_actor))


@app.post("/api/accounts/{slug}/uploads/sample", status_code=201)
def upload_sample(slug: str, set: str = "initial", x_actor: str | None = Header(None)):
    folder = SAMPLE_SETS.get(set)
    if not folder or not folder.exists():
        raise HTTPException(404, f"unknown sample set {set!r}")
    files = [(p.name, p.read_bytes()) for p in sorted(folder.iterdir()) if p.suffix.lower() in S.ALLOWED_EXT]
    return S.ingest(slug, files, actor_of(x_actor), trigger="sample")


@app.get("/api/accounts/{slug}/sources/{source}")
def source(slug: str, source: str):
    return S.source_detail(slug, source)


@app.get("/api/accounts/{slug}/tables/{table}")
def account_table(slug: str, table: str, limit: int = 100, offset: int = 0, source: str | None = None):
    return S.table_preview(slug, table, min(limit, 500), max(offset, 0), source)


@app.get("/api/accounts/{slug}/quarantine")
def account_quarantine(slug: str, run: int | None = None, limit: int = 200):
    return S.quarantine(slug, min(limit, 1000), run)


@app.get("/api/accounts/{slug}/audit")
def account_audit(slug: str):
    return S.audit(slug)


# ---------- mappings ----------

class MappingBody(BaseModel):
    mapping: FileMapping


@app.get("/api/mappings/{vid}")
def mapping(vid: int):
    return S.get_version(vid)


@app.put("/api/mappings/{vid}")
def put_mapping(vid: int, body: MappingBody, x_actor: str | None = Header(None)):
    return S.update_version(vid, body.mapping, actor_of(x_actor))


@app.post("/api/mappings/{vid}/approve")
def approve_mapping(vid: int, x_actor: str | None = Header(None)):
    return S.approve_version(vid, actor_of(x_actor))


@app.post("/api/mappings/{vid}/discard")
def discard_mapping(vid: int, x_actor: str | None = Header(None)):
    return S.discard_version(vid, actor_of(x_actor))


# ---------- runs ----------

@app.get("/api/runs")
def runs(account: str | None = None, limit: int = 100):
    return S.list_runs(account, min(limit, 500))


@app.get("/api/runs/{run_id}")
def run(run_id: int):
    return S.get_run(run_id)


@app.post("/api/runs/{run_id}/retry")
def retry(run_id: int, x_actor: str | None = Header(None)):
    return S.retry_run(run_id, actor_of(x_actor))


@app.get("/api/runs/{run_id}/tables/{table}")
def run_table(run_id: int, table: str, limit: int = 100):
    return S.run_output(run_id, table, min(limit, 500))


# Serve the built React app (production / Docker). In dev, Vite serves it on :5173.
if FRONTEND.exists():
    app.mount("/assets", StaticFiles(directory=FRONTEND / "assets"), name="assets")

    @app.get("/{path:path}")
    def spa(path: str):
        f = (FRONTEND / path).resolve()
        if path and f.is_file() and f.is_relative_to(FRONTEND.resolve()):
            return FileResponse(f)
        return FileResponse(FRONTEND / "index.html")
