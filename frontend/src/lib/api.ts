// Typed client for the backend API. The acting user is sent as X-Actor.

export type RunStatus =
  | 'received' | 'mapping' | 'needs_review' | 'queued' | 'running' | 'succeeded' | 'warning' | 'failed'

export interface ColumnMapping { source_column: string; target_fields: string[]; confidence: number; reason: string }
export interface FileMapping { target_table: string; columns: ColumnMapping[] }
export interface ColumnProfile {
  name: string; non_empty: number; empty_pct: number; distinct: number; samples: string[]
  patterns: Record<string, number>; top_values: string[] | null
}
export interface FileProfile { file: string; rows: number; encoding: string | null; columns: ColumnProfile[] }
export interface Change { column: string; change: 'added' | 'removed'; fields: string[] }

export interface RunSummary {
  id: number; status: RunStatus; trigger: string; created_by: string; mapper: string | null
  created_at: string; started_at: string | null; finished_at: string | null; attempts: number | null
  rows_in: number | null; rows_loaded: number | null; rows_rejected: number | null; error: string | null
  account: string; account_name: string; files: string[]
}
export interface Account {
  id: number; slug: string; name: string; status: 'onboarding' | 'live' | 'paused'; mapper: 'ai' | 'rules'
  owner: string | null; created_at: string; updated_at: string
  stats: { customers?: number; orders?: number; quarantined?: number; last_published_run?: number }
}
export interface AccountRow extends Account { sources: number; pending_reviews: number; last_run: RunSummary | null }
export interface SourceState {
  id: number; slug: string; target_table: string | null; created_at: string; versions: number
  approved: { id: number; version: number; approved_at: string; approved_by: string; has_plan: number } | null
  draft: { id: number; version: number; changes: Change[]; created_at: string; mapped_by: string } | null
  last_file: { file_name: string; rows: number; run_id: number; created_at: string } | null
}
export interface AccountDetail extends Account { sources: SourceState[]; runs: RunSummary[]; effective_mapper: string }
export interface VersionListItem {
  id: number; version: number; status: string; mapped_by: string; edited_by: string | null
  created_at: string; approved_by: string | null; approved_at: string | null; changes?: Change[]
}
export interface MappingVersion {
  id: number; source_id: number; version: number; status: 'draft' | 'approved' | 'superseded' | 'discarded'
  based_on: number | null; mapping: FileMapping; plan: { table: string; transforms: Transform[] } | null
  profile: FileProfile; columns: string[]; changes: Change[]; problems: string[]; mapped_by: string
  edited_by: string | null; created_at: string; approved_by: string | null; approved_at: string | null
  source: string; account: string; account_name: string
  previous: { version: number; mapping: FileMapping; columns: string[] } | null
  versions: VersionListItem[]; waiting_runs: number[]
}
export interface Transform {
  field: string; source_column: string | null; kind: string; date_format?: string | null
  strip_chars?: string | null; thousands_sep?: string | null; decimal_sep?: string | null; divide_by?: number | null
  separator?: string | null; part?: number | null; value_map?: { source: string; target: string }[] | null
  constant?: string | null; country_code?: string | null; expression?: string | null
}
export interface SourceDetail extends SourceState {
  versions_list: VersionListItem[]
  files: { run_id: number; file_name: string; rows: number; intake: string; status: RunStatus; created_at: string; version: number }[]
}
export interface Issue { source: string; field: string | null; kind: string; count: number; share: number; examples: string[]; message: string; fatal: boolean }
export interface TestResult { name: string; status: string; failures: number | null; message: string | null }
export interface Attempt { number: number; safety_ok: boolean; dbt_ok: boolean; issues: Issue[]; tests: TestResult[]; dbt_error: string | null; repaired: string[] }
export interface BuildReport {
  status: string; reason: string; attempts: Attempt[]
  models: { name: string; sql: string; safety_problems: string[] }[]
  plans: Record<string, { table: string; transforms: Transform[] }>; plans_changed: string[]
  stats: { sources?: Record<string, { table: string; raw_rows: number; loaded_rows: number; rejected_rows: number; rejected_by_field: Record<string, number> }>; orders_total_by_currency?: Record<string, number> }
  steps: { name: string; seconds: number; status: string; detail: string }[]
}
export interface RunFile {
  id: number; file_name: string; size_bytes: number; rows: number | null; intake: 'new' | 'matched' | 'drift' | null
  columns: string[] | null; source: string | null; version_id: number | null; version: number | null; version_status: string | null
}
export interface RunDetail extends RunSummary {
  report: BuildReport | null; file_list: RunFile[]
  events: { ts: string; level: 'info' | 'warn' | 'error'; step: string; message: string }[]
}
export interface Rows { columns: string[]; rows: (string | null)[][]; total?: number }
export interface Quarantine extends Rows { total: number; by_reason: [string, string, number][] }
export interface AuditEntry { ts: string; actor: string; action: string; target: string | null; detail: string | null }
export interface Health { ok: boolean; ai_available: boolean; model: string; fallbacks: string[]; reject_limit: number; repair_min_share: number; max_attempts: number }
export interface ContractField { type: string; required?: boolean; accepted_values?: string[]; description?: string }
export interface Contract {
  path: string; text: string
  contract: { version: number; tables: Record<string, { key: string; key_column: string; fields: Record<string, ContractField> }> }
}

export function actor(): string {
  return localStorage.getItem('actor') || 'ops'
}

async function req<T>(method: string, url: string, body?: unknown): Promise<T> {
  const init: RequestInit = { method, headers: { 'X-Actor': actor() } }
  if (body instanceof FormData) init.body = body
  else if (body !== undefined) {
    init.body = JSON.stringify(body)
    init.headers = { ...init.headers, 'Content-Type': 'application/json' }
  }
  const r = await fetch(url, init)
  if (!r.ok) {
    let msg = `${r.status} ${r.statusText}`
    try {
      const j = await r.json()
      msg = typeof j.detail === 'string' ? j.detail : JSON.stringify(j.detail)
    } catch { /* not json */ }
    throw new Error(msg)
  }
  return r.json() as Promise<T>
}

export const api = {
  health: () => req<Health>('GET', '/api/health'),
  contract: () => req<Contract>('GET', '/api/contract'),
  evals: () => req<Record<string, { results: any[] }>>('GET', '/api/evals'),
  accounts: () => req<AccountRow[]>('GET', '/api/accounts'),
  createAccount: (b: { name: string; owner?: string; mapper: string }) => req<Account>('POST', '/api/accounts', b),
  account: (slug: string) => req<AccountDetail>('GET', `/api/accounts/${slug}`),
  patchAccount: (slug: string, b: Partial<Pick<Account, 'status' | 'mapper' | 'owner' | 'name'>>) =>
    req<Account>('PATCH', `/api/accounts/${slug}`, b),
  upload: (slug: string, files: File[]) => {
    const fd = new FormData()
    files.forEach((f) => fd.append('files', f))
    return req<RunDetail>('POST', `/api/accounts/${slug}/uploads`, fd)
  },
  uploadSample: (slug: string, set: 'initial' | 'next_month') =>
    req<RunDetail>('POST', `/api/accounts/${slug}/uploads/sample?set=${set}`),
  source: (slug: string, source: string) => req<SourceDetail>('GET', `/api/accounts/${slug}/sources/${source}`),
  table: (slug: string, table: string, limit = 100, offset = 0, source?: string) =>
    req<Rows>('GET', `/api/accounts/${slug}/tables/${table}?limit=${limit}&offset=${offset}${source ? `&source=${source}` : ''}`),
  quarantine: (slug: string, run?: number) =>
    req<Quarantine>('GET', `/api/accounts/${slug}/quarantine${run ? `?run=${run}` : ''}`),
  audit: (slug: string) => req<AuditEntry[]>('GET', `/api/accounts/${slug}/audit`),
  mapping: (id: number) => req<MappingVersion>('GET', `/api/mappings/${id}`),
  saveMapping: (id: number, mapping: FileMapping) => req<MappingVersion>('PUT', `/api/mappings/${id}`, { mapping }),
  approve: (id: number) => req<MappingVersion>('POST', `/api/mappings/${id}/approve`),
  discard: (id: number) => req<MappingVersion>('POST', `/api/mappings/${id}/discard`),
  runs: (account?: string) => req<RunSummary[]>('GET', `/api/runs${account ? `?account=${account}` : ''}`),
  run: (id: number) => req<RunDetail>('GET', `/api/runs/${id}`),
  retry: (id: number) => req<RunDetail>('POST', `/api/runs/${id}/retry`),
  runTable: (id: number, table: string) => req<Rows>('GET', `/api/runs/${id}/tables/${table}`),
}

export const ACTIVE: RunStatus[] = ['received', 'mapping', 'queued', 'running']
