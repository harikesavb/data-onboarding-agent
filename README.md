# Data Onboarding

A tool for loading a new customer's data exports into a fixed schema, and keeping that working month after month when the exports change.

New customers send data out of whatever systems they run: a CRM export in Excel, a till system's CSV with amounts like `₹1,234.50`, an SAP extract in Latin-1 with headers like `KUNNR` and `ERDAT`. Someone has to work out which column is which, write the cleaning logic, check the result, and fix it again when the vendor renames a column next quarter. This project does that work with an LLM proposing the mappings and cleaning rules, dbt building the tables, and a person approving every mapping before it is used.

## Demo video

[![Demo video: the problem, how the tool solves it, and every click end to end (4 min)](docs/demo.png)](docs/demo.mp4)

4 minutes, with voice-over: the problem, how the tool solves it, the architecture, and every click from a new account to clean tables, including next month's schema change and quarantine. Click the picture to play.

![Mapping review](docs/mapping.png)

## How it works

```mermaid
flowchart LR
    U[Upload files] --> I[Intake: profile + match to source]
    I -->|columns match approved mapping| Q[Queue run]
    I -->|new source or schema drift| D[Draft mapping version]
    D --> R[Human review + approve]
    R --> Q
    Q --> W[Worker: cleaning rules -> dbt models -> safety check -> dbt build]
    W --> C[Checks: reconcile rows, find unreadable values]
    C -->|AI mode, failures >= 2%| W
    C --> P[Publish: upsert clean rows, quarantine rejects]
```

**Accounts and sources.** Each customer is an account. Each recurring export is a source, matched by file name with dates ignored (`pos_export_2027_01.csv` is source `pos_export`).

**Versioned mappings.** A source's column mapping is versioned: draft, approved, superseded. Every edit and approval is recorded in the account's audit log. When next month's file arrives with the same columns, the approved mapping and its saved cleaning rules are reused, with no model call and no review. When the columns change, a new draft is created. Known columns keep their approved mapping, only the new columns are proposed, and the run waits until someone approves it.

**Cleaning rules, not free-form SQL.** The model picks a rule for each field from a fixed menu (`parse_date` with a format, `parse_number` with separators and a divisor, `split_name`, `map_values`, `phone` with a country code, `constant`), and code compiles that into SQL. Proposed rules are validated before use. For example, a constant must be non-empty and on the contract's allowed list. If validation fails, the model is asked again with the reason.

**Quarantine instead of failure.** Every staged row carries a `_reject_reason`. Rows with a missing required value, a value outside the allowed list, an unreadable value or a duplicate key go to `rejected_rows` with that reason; the rest load. A run publishes if no more than 5% of any source's rows are rejected. Above that the run fails and nothing is written. The data contract (`config/contract.yml`) defines required fields, allowed values and keys, and the dbt tests are generated from it.

**Repair loop.** After each build, every source is reconciled: rows in = rows loaded + rows quarantined. Values that were present in the file but empty after cleaning are counted per field. In AI mode, fields failing on 2% or more of rows go back to the model with examples, up to 3 attempts. Smaller failures are treated as bad data and quarantined.

**Background worker.** Uploads return immediately. A worker thread does intake and builds. Run state, step timings and a log are stored per run, and interrupted jobs are requeued on restart.

## Results

Test set: four made-up source systems (CRM, till, webshop, SAP legacy), 34 columns, 900 rows, with a hand-written answer key. The expected order totals per currency are computed from the raw files independently of the pipeline.

Column mapping, measured 2026-12-29:

| Mapper | Columns correct |
|---|---|
| Rule baseline | 26 / 34 (76.5%) |
| Model API (default model) | 34 / 34 (100%) |

The rule baseline misses the German SAP headers, the `"Last, First"` name column, the currency that only appears in the header `Amt (INR)`, and maps the 10-digit customer number `KUNNR` as a phone number.

End to end, from a new account to clean tables:

- **Rule baseline, approved as proposed:** the run fails and nothing is published. All 80 SAP customers have no customer ID, and all 400 till orders have no currency, which is over the 5% limit.
- **Rule baseline after review** (mappings corrected from the answer key): 900 of 900 rows loaded, 12/12 contract tests pass, and order totals match the answer key to the cent.
- **AI, approved as proposed** (no human edits): 900 of 900 rows loaded, 12/12 tests pass, totals match to the cent. The drift replay is also correct: the draft lists exactly `Status` and `Disc %` added and `Sts` removed, and after approval 197 rows load and 3 are quarantined.
- **Next month's till export** (a renamed column, a new column, 3 broken rows): drift is detected and only the changed columns are re-proposed. After approval, 197 rows load and the 3 bad rows are quarantined with reasons.

The AI results use the default model, with one fallback model. Results for other models have not been measured yet. Two problems were caught on the way. The model once wrote a `constant` rule for currency with no value, which put all 400 till orders in quarantine. The validator now rejects that and the repair feedback includes contract rejections. In the demo run, its first date rules blanked 200 signup dates (`Apr 01 2022`, `20150226`); the row check caught it and one repair fixed the formats. When the model is overloaded (HTTP 503), that source falls back to the rule baseline and the run log says so.

Free tiers of some model APIs may use prompts to improve their products. Only the made-up sample data has been sent.

## Screens

| | |
|---|---|
| ![Account](docs/account.png) | ![Run](docs/run.png) |

## Running it

```bash
uv sync
uv run python scripts/make_samples.py        # sample exports + answer key
uv run python scripts/seed_demo.py           # optional: two demo accounts
uv run uvicorn api.main:app --app-dir backend --port 8765
cd frontend && npm install && npm run build  # then open http://localhost:8765
```

For frontend work, run `npm run dev` in `frontend/` and open http://localhost:5173. It proxies `/api` to port 8765.

To use the AI mapper, copy `.env.example` to `.env` and add a key for at least one model API. Without a key, accounts use the rule baseline.

```bash
AI_MODEL=anthropic:claude-opus-5-6          # provider:model, provider = google, openai or anthropic
AI_FALLBACKS=openai:<model>,google:<model>  # tried in order when the one before is overloaded
ANTHROPIC_API_KEY=...                       # only the providers you list need a key
OPENAI_API_KEY=...
GOOGLE_API_KEY=...
```

Models whose provider has no key are skipped. Each run records which model answered. With Anthropic models, server-side refusal fallback (beta) is turned on.

Docker: `docker compose up --build`, then open http://localhost:8765.

```bash
uv run pytest -q                             # 36 tests, including full runs through dbt
uv run python evals/run_mapping_eval.py      # mapping accuracy per mapper
uv run python evals/run_pipeline_eval.py     # end to end, plus the next-month drift replay
uv run python evals/gate.py                  # CI gate
```

## Layout

```
backend/onboard/
  service.py       accounts, intake, versioned mappings, runs, publish
  engine.py        build: cleaning rules, dbt, safety check, checks, repair loop
  store.py         SQLite metadata (accounts, sources, mapping_versions, runs, events, audit_log)
  worker.py        background job loop
  codegen.py       dbt models: staging with reject reasons, clean tables, rejected_rows, tests
  checks.py        reconciliation and unreadable-value counts
  safety.py        sqlglot gate: one SELECT, known tables, no file/network/system functions
  llm.py           model API: provider:model list from .env, fallback across providers
  mapper_ai.py     AI column mapper (PydanticAI, typed output, self-correction)
  transforms*.py   cleaning-rule menu, SQL compiler, rule baseline, AI planner
  loader.py / profile.py   encoding and delimiter detection, DuckDB column profiling
backend/api/       FastAPI
frontend/          React + TypeScript
config/contract.yml  target tables
evals/             mapping eval, end-to-end eval, CI gate
```

Stack: Python 3.13, FastAPI, PydanticAI (OpenAI, Anthropic or Google models), DuckDB, dbt-duckdb, sqlglot, SQLite, React 19, TypeScript, Tailwind, uv, Docker, GitHub Actions.

## Not done yet

- Login and roles. The acting user's name is a plain header; run it on localhost only.
- Connectors other than file upload (SFTP drop, S3 bucket, scheduled pulls).
- A local model through Ollama, and a model comparison on a larger generated test set.
- PII masking before anything is sent to a model.
