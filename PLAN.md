# Plan

Loads a new customer's data exports into a fixed schema, and keeps that working when the exports change.
An LLM proposes column mappings and cleaning rules, dbt builds the tables, and a person approves every mapping.

## Done

v1 (2026-12-28, morning): single-run pipeline with upload, review and results screens. Replaced the same day.

v2 rebuild (2026-12-28):
- Accounts and sources in SQLite (accounts, sources, mapping_versions, runs, run_files, run_events, audit_log)
- Versioned mappings (draft / approved / superseded / discarded), reused when columns match
- Schema drift: new draft that keeps known columns and proposes only the new ones; runs wait for approval
- Background worker; uploads return at once; interrupted runs requeued on restart
- Data contract in `config/contract.yml`; dbt tests generated from it
- Quarantine: rows with a reject reason go to `rejected_rows`; run fails above 5% rejected per source
- Upsert into the account warehouse by key, quarantine rows kept with the raw record
- Validator for AI cleaning rules (empty constant, values outside the allowed list)
- Model API: provider:model list in .env (OpenAI, Anthropic, Google), fallback in order, then rule baseline; the model used is stored per run
- UI: sidebar, accounts, account tabs, mapping grid editor with versions, run detail, runs, contract, evals, settings
- Demo seed: Northwind Retail (live, one drift waiting for review), Bluefin Pharmacy (failed run)
- 36 tests; AI end to end correct with no human edits (via the default model), drift replay correct

## Needs the owner
- [ ] Deploy and add the live link
- [ ] Record a 2-3 minute demo video

## Next
- [ ] Login and roles (the acting user is a plain header today)
- [ ] SFTP / S3 drop folders as sources
- [ ] Ollama local model and a model comparison on a larger generated test set
- [ ] PII masking before anything goes to a model
