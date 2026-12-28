import { RUN_FIRST, RUN_NEXT } from './data'
import type { Box, Shot } from './data'

export type NodeId = 'browser' | 'api' | 'sqlite' | 'worker' | 'duckdb' | 'llm' | 'dbt' | 'warehouse' | 'quarantine'

export type EventInfo = { title: string; notes: string[]; nodes: NodeId[]; tone?: 'ok' | 'warn' }

const UI: NodeId[] = ['browser']
const READ: NodeId[] = ['browser', 'api', 'sqlite']

/** What a click does in the backend. Written from service.py / engine.py. */
export function eventFor(shot: Shot, approveIndex: number, approveTotal: number): EventInfo | null {
  const l = shot.label
  if (l === 'New account') return { title: 'New account', notes: ['Opens the form in the page', 'Nothing is sent yet'], nodes: UI }
  if (l === 'Create account') return {
    title: 'Create account',
    notes: ['Inserts a row into accounts', 'Slug: harbor-foods, mapper: AI', 'Audit log: account created by meera'],
    nodes: READ,
  }
  if (l === 'Sample files') return { title: 'Sample files', notes: ['Opens the upload menu'], nodes: UI }
  if (l === 'First export') return {
    title: 'Upload first export',
    notes: [
      '4 files saved to the account inbox',
      `New run #${RUN_FIRST.id}, status: received`,
      'Worker claims the run from SQLite',
      'DuckDB profiles every column',
      'Files matched to sources by name',
      'New sources: the model API proposes mappings',
      'Saved as draft v1. Run waits for review',
    ],
    nodes: ['browser', 'api', 'sqlite', 'worker', 'duckdb', 'llm'],
  }
  if (l.startsWith('Review pos_export v2')) return {
    title: 'Open draft v2',
    notes: ['Loads the draft with the schema change marked', 'Known columns already carry the v1 mapping'],
    nodes: READ,
  }
  if (l.startsWith('Review ')) return {
    title: `Review ${l.slice(7)}`,
    notes: ['Loads draft v1 and the column profile', 'Sample values, detected type, confidence'],
    nodes: READ,
  }
  if (l === 'Approve v2') return {
    title: 'Approve v2',
    notes: ['v2 approved, v1 superseded', 'Audit log: approved by meera', `Run #${RUN_NEXT.id} queued for the worker`],
    nodes: ['browser', 'api', 'sqlite', 'worker'],
  }
  if (l.startsWith('Approve ')) {
    const left = approveTotal - approveIndex - 1
    return {
      title: `Approve ${l.slice(8)}`,
      notes: ['Version marked approved', 'Audit log: approved by meera',
        left > 0 ? `${left} more ${left === 1 ? 'source' : 'sources'} to review` : `All sources approved: run #${RUN_FIRST.id} queued`],
      nodes: left > 0 ? READ : ['browser', 'api', 'sqlite', 'worker'],
      tone: left > 0 ? undefined : 'ok',
    }
  }
  if (l.startsWith('Back to run') || l === `Run #${RUN_NEXT.id}`) return null
  if (l === 'Tests tab') return {
    title: 'Contract tests',
    notes: ['12 dbt tests generated from contract.yml', 'Unique keys, required fields, allowed values'],
    nodes: ['browser', 'api', 'dbt'],
  }
  if (l === 'Output tab') return {
    title: 'Output',
    notes: ['Reads the published tables', 'From the account warehouse in DuckDB'],
    nodes: ['browser', 'api', 'warehouse'],
  }
  if (l === "Next month's POS export") return {
    title: 'Upload next month',
    notes: [
      'pos_export_2027_01.csv → source pos_export',
      'Columns differ from approved v1',
      'Added Status, Disc %. Removed Sts',
      'Draft v2: known columns keep their mapping',
      'Only the new columns go to the model API',
    ],
    nodes: ['browser', 'api', 'sqlite', 'worker', 'duckdb', 'llm'],
    tone: 'warn',
  }
  if (l === 'Account') return null
  if (l === 'Quarantine tab') return {
    title: 'Quarantine',
    notes: ['Rows that broke the contract', 'Each with its reason and the raw record'],
    nodes: ['browser', 'api', 'quarantine'],
    tone: 'warn',
  }
  if (l === 'Open record') return { title: 'Raw record', notes: ['The original row, exactly as it arrived'], nodes: ['browser', 'quarantine'] }
  if (l === 'Audit log tab') return {
    title: 'Audit log',
    notes: ['Every create, edit and approval', 'Who did it, and when'],
    nodes: READ,
  }
  return null
}

/** Extra notes shown while a run finishes, attached to frame shots. */
export const RUN_DONE: Record<string, EventInfo> = {
  s09_drift: {
    title: `Run #${RUN_NEXT.id} finished`,
    notes: ['197 rows loaded', '3 rows quarantined, 1.5% (limit 5%)', 'Status: loaded with warnings'],
    nodes: ['worker', 'dbt', 'warehouse', 'quarantine'],
    tone: 'warn',
  },
}

/** Highlights on screens, in viewport CSS pixels. at = fraction of the shot's time. */
export const SPOTLIGHTS: Record<string, { box: Box; at: number; until?: number; tag: string }[]> = {
  'Mapping grid': [
    { box: { x: 232, y: 240, width: 1000, height: 68 }, at: 0.1, until: 0.38, tag: 'Bill No → order_id, Cust Ref → customer_id' },
    { box: { x: 232, y: 446, width: 1000, height: 76 }, at: 0.45, tag: 'One column, two fields: amount + currency from the header' },
  ],
  'Drift draft': [
    { box: { x: 232, y: 172, width: 1000, height: 38 }, at: 0.08, until: 0.4, tag: 'Schema change found' },
    { box: { x: 232, y: 575, width: 1000, height: 68 }, at: 0.42, until: 0.7, tag: 'Renamed column, proposed by the model' },
    { box: { x: 232, y: 777, width: 1000, height: 68 }, at: 0.7, tag: 'New column' },
  ],
  'Run #5 warning': [],
}
