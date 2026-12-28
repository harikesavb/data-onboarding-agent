import { useState } from 'react'
import { A, Button, Code, DataGrid, Empty, ErrorText, Loading, Notice, PageHeader, RunState, Section, Tabs, cx } from '../components/ui'
import { ACTIVE, api, type BuildReport, type RunDetail } from '../lib/api'
import { ago, bytes, clock, duration, modelLabel, num, seconds, stamp } from '../lib/format'
import { useData } from '../lib/useData'

type Tab = 'overview' | 'tests' | 'attempts' | 'sql' | 'output' | 'log'

export function RunPage({ id }: { id: number }) {
  const { data: r, error, setData } = useData(() => api.run(id), [id], (d) => ACTIVE.includes(d.status), 1500)
  const [tab, setTab] = useState<Tab>('overview')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)

  if (!r) return <><PageHeader crumbs={[{ label: 'Runs', to: '/runs' }]} title={`Run #${id}`} />{error ? <div className="p-6"><ErrorText error={error} /></div> : <Loading />}</>
  const rep = r.report

  async function retry() {
    setBusy(true); setErr(null)
    try { setData(await api.retry(id)) } catch (e) { setErr((e as Error).message) } finally { setBusy(false) }
  }

  const last = rep?.attempts[rep.attempts.length - 1]
  const tests = last?.tests ?? []
  const passed = tests.filter((t) => t.status === 'pass').length

  return (
    <>
      <PageHeader
        crumbs={[{ label: 'Accounts', to: '/accounts' }, { label: r.account_name, to: `/accounts/${r.account}` }, { label: 'Runs', to: `/accounts/${r.account}/runs` }]}
        title={<span className="flex items-center gap-3">Run #{r.id} <span className="text-[13px] font-normal"><RunState status={r.status} /></span></span>}
        meta={<>
          <span title={stamp(r.created_at)}>Created {ago(r.created_at)} by {r.created_by}{r.trigger === 'sample' ? ' (sample files)' : ''}</span>
          {r.started_at && <span>Duration {duration(r.started_at, r.finished_at)}</span>}
          {r.mapper && <span>Mapped by {modelLabel(r.mapper)}</span>}
          {r.attempts != null && <span>{r.attempts} build attempt{r.attempts === 1 ? '' : 's'}</span>}
        </>}
        actions={r.status === 'failed' ? <Button onClick={retry} disabled={busy}>Retry run</Button> : null}
      />
      <Tabs<Tab> value={tab} onChange={setTab} tabs={[
        { id: 'overview', label: 'Overview' },
        { id: 'tests', label: 'Tests', count: tests.length || null },
        { id: 'attempts', label: 'Attempts', count: rep && rep.attempts.length > 1 ? rep.attempts.length : null },
        { id: 'sql', label: 'Models' },
        { id: 'output', label: 'Output' },
        { id: 'log', label: 'Log', count: r.events.length },
      ]} />
      <div className="px-6 py-5">
        <ErrorText error={err} />
        {tab === 'overview' && <Overview r={r} rep={rep} passed={passed} total={tests.length} />}
        {tab === 'tests' && (tests.length ? (
          <table className="grid-t">
            <thead><tr><th>Test</th><th>Status</th><th className="num">Failing rows</th><th>Message</th></tr></thead>
            <tbody>{tests.map((t) => (
              <tr key={t.name}>
                <td className="mono">{t.name}</td>
                <td className={t.status === 'pass' ? 'text-[#1a7f37]' : 'text-[#b42318]'}>{t.status}</td>
                <td className="num">{t.failures ?? '—'}</td>
                <td className="text-muted">{t.message ?? ''}</td>
              </tr>))}
            </tbody>
          </table>) : <Empty>No tests ran yet.</Empty>)}
        {tab === 'attempts' && <Attempts rep={rep} />}
        {tab === 'sql' && <Models rep={rep} />}
        {tab === 'output' && <Output id={r.id} ready={!!rep} />}
        {tab === 'log' && <Log r={r} />}
      </div>
    </>
  )
}

function Overview({ r, rep, passed, total }: { r: RunDetail; rep: BuildReport | null; passed: number; total: number }) {
  const drafts = r.file_list.filter((f) => f.version_status === 'draft')
  const srcStats = rep?.stats.sources ?? {}
  const totalSecs = rep?.steps.reduce((a, s) => a + s.seconds, 0) ?? 0
  const steps = rep?.steps ?? []
  return (
    <>
      {r.status === 'needs_review' && (
        <Notice tone="warn">
          <div className="font-medium">Waiting for mapping review</div>
          {drafts.map((f) => (
            <div key={f.id}>
              <span className="mono">{f.source}</span> v{f.version} ({f.intake === 'drift' ? 'schema changed' : 'new source'}){' '}
              <A to={`/accounts/${r.account}/sources/${f.source}/${f.version_id}`}>Review mapping</A>
            </div>
          ))}
        </Notice>
      )}
      {(r.status === 'received' || r.status === 'mapping') && <Notice>Profiling files and matching them to sources…</Notice>}
      {r.status === 'queued' && <Notice>Queued. The worker picks it up in a moment.</Notice>}
      {r.status === 'running' && <Notice>Building. Steps appear below as they finish; the log shows live progress.</Notice>}
      {r.status === 'failed' && (
        <Notice tone="error">
          <div className="font-medium">Not published</div>
          <div>{r.error || rep?.reason}</div>
          <div className="mt-1 text-[12px] text-muted">Nothing from this run was written to the account's tables.</div>
        </Notice>
      )}
      {r.status === 'warning' && (
        <Notice tone="warn" action={<A to={`/accounts/${r.account}/quarantine`}>Open quarantine</A>}>
          Published {num(r.rows_loaded)} rows. {num(r.rows_rejected)} rows broke the data contract and were quarantined.
        </Notice>
      )}
      {r.status === 'succeeded' && <Notice tone="ok">Published {num(r.rows_loaded)} rows. All {total} contract tests passed; every source row is accounted for.</Notice>}

      <Section title="Files">
        <table className="grid-t">
          <thead>
            <tr><th>File</th><th>Source</th><th>Intake</th><th>Mapping</th><th className="num">Size</th>
              <th className="num">Rows in</th><th className="num">Loaded</th><th className="num">Quarantined</th></tr>
          </thead>
          <tbody>
            {r.file_list.map((f) => {
              const s = f.source ? srcStats[f.source] : undefined
              return (
                <tr key={f.id}>
                  <td className="mono">{f.file_name}</td>
                  <td>{f.source ? <A to={`/accounts/${r.account}/sources/${f.source}`} className="mono">{f.source}</A> : <span className="text-faint">—</span>}</td>
                  <td className={cx(f.intake === 'drift' && 'text-[#b54708]')}>
                    {f.intake === 'matched' ? 'Matched' : f.intake === 'drift' ? 'Schema drift' : f.intake === 'new' ? 'New source' : '—'}
                  </td>
                  <td>{f.version ? <A to={`/accounts/${r.account}/sources/${f.source}/${f.version_id}`}>v{f.version}</A> : '—'} <span className="text-muted">{f.version_status ?? ''}</span></td>
                  <td className="num text-muted">{bytes(f.size_bytes)}</td>
                  <td className="num">{num(s?.raw_rows ?? f.rows)}</td>
                  <td className="num">{num(s?.loaded_rows)}</td>
                  <td className={cx('num', s?.rejected_rows ? 'text-[#b54708]' : '')}>{num(s?.rejected_rows)}</td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </Section>

      {steps.length > 0 && (
        <div className="grid grid-cols-1 gap-8 xl:grid-cols-[1fr_340px]">
          <Section title="Steps" aside={`${seconds(totalSecs)} total`}>
            <table className="grid-t">
              <thead><tr><th className="w-[110px]">Step</th><th>Detail</th><th className="w-[220px]"></th><th className="num w-[80px]">Time</th></tr></thead>
              <tbody>
                {steps.map((s, i) => (
                  <tr key={i}>
                    <td>{s.name}</td>
                    <td className="text-muted">{s.detail}</td>
                    <td><div className="h-[6px] bg-panel"><div className="h-full bg-[#9db3ea]" style={{ width: `${Math.max(1, (s.seconds / Math.max(totalSecs, 0.01)) * 100)}%` }} /></div></td>
                    <td className="num text-muted">{seconds(s.seconds)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Section>
          <Section title="Checks">
            <table className="grid-t">
              <tbody>
                <tr><td className="text-muted">Contract tests</td><td className="num">{passed} / {total}</td></tr>
                <tr><td className="text-muted">Rows in</td><td className="num">{num(r.rows_in)}</td></tr>
                <tr><td className="text-muted">Loaded + quarantined</td><td className="num">{num((r.rows_loaded ?? 0) + (r.rows_rejected ?? 0))}</td></tr>
                {rep?.stats.orders_total_by_currency && Object.entries(rep.stats.orders_total_by_currency).map(([c, v]) => (
                  <tr key={c}><td className="text-muted">Order total {c}</td><td className="num">{v.toLocaleString('en-US', { minimumFractionDigits: 2 })}</td></tr>
                ))}
              </tbody>
            </table>
          </Section>
        </div>
      )}
    </>
  )
}

function Attempts({ rep }: { rep: BuildReport | null }) {
  if (!rep) return <Empty>The build has not run yet.</Empty>
  return (
    <>
      <Notice>
        After each build, values that went empty during cleaning are counted per field. With the AI mapper, fields failing on 2% of rows or more
        are sent back to the model with examples and it revises only those rules (up to 3 attempts). Smaller failures are treated as bad data and quarantined.
      </Notice>
      {rep.attempts.map((a) => (
        <Section key={a.number} title={`Attempt ${a.number}`}
          aside={`safety ${a.safety_ok ? 'passed' : 'blocked'} · dbt ${a.dbt_ok ? 'ok' : 'failed'} · ${a.tests.filter((t) => t.status === 'pass').length}/${a.tests.length} tests`}>
          {a.issues.length === 0 ? <div className="text-muted">No issues.</div> : (
            <table className="grid-t">
              <thead><tr><th>Source</th><th>Field</th><th className="num">Rows</th><th className="num">Share</th><th>Issue</th><th>Examples</th></tr></thead>
              <tbody>
                {a.issues.map((i, k) => (
                  <tr key={k}>
                    <td className="mono">{i.source}</td>
                    <td className="mono">{i.field ?? '—'}</td>
                    <td className="num">{num(i.count)}</td>
                    <td className="num">{(i.share * 100).toFixed(1)}%</td>
                    <td className={i.fatal ? 'text-[#b42318]' : ''}>{i.message}</td>
                    <td className="mono text-muted">{i.examples.join(' · ')}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          {a.repaired.length > 0 && <div className="mt-2 text-muted">AI revised cleaning rules for <span className="mono">{a.repaired.join(', ')}</span>.</div>}
          {a.dbt_error && <Code className="mt-2 max-h-[240px]">{a.dbt_error}</Code>}
        </Section>
      ))}
    </>
  )
}

function Models({ rep }: { rep: BuildReport | null }) {
  const [sel, setSel] = useState(0)
  if (!rep?.models.length) return <Empty>No models generated yet.</Empty>
  const m = rep.models[Math.min(sel, rep.models.length - 1)]
  return (
    <div className="grid grid-cols-[220px_1fr] gap-5">
      <ul className="border-r border-line pr-3">
        {rep.models.map((x, i) => (
          <li key={x.name}>
            <button onClick={() => setSel(i)} className={cx('mono block w-full truncate rounded-[3px] px-2 py-1 text-left', i === sel ? 'bg-panel text-ink' : 'text-muted hover:text-ink')}>
              {x.name}{x.safety_problems.length > 0 && <span className="text-[#b42318]"> !</span>}
            </button>
          </li>
        ))}
      </ul>
      <div className="min-w-0">
        <div className="mb-2 text-[12px] text-muted">
          Generated from the approved mapping and cleaning rules. Checked by sqlglot before dbt runs: one SELECT, known tables only, no file or system functions.
        </div>
        {m.safety_problems.length > 0 && <Notice tone="error">{m.safety_problems.join('; ')}</Notice>}
        <Code className="max-h-[620px]">{m.sql}</Code>
      </div>
    </div>
  )
}

function Output({ id, ready }: { id: number; ready: boolean }) {
  const [table, setTable] = useState('customers')
  const { data, error } = useData(() => (ready ? api.runTable(id, table) : Promise.resolve({ columns: [], rows: [] })), [id, table, ready])
  return (
    <>
      <div className="mb-3 flex items-center gap-3">
        <select className="field" value={table} onChange={(e) => setTable(e.target.value)} aria-label="Table">
          <option>customers</option><option>orders</option><option>rejected_rows</option>
        </select>
        <span className="text-muted">This run's build output (first 100 rows), before it was merged into the account tables.</span>
      </div>
      <ErrorText error={error} />
      {!data ? <Loading /> : <DataGrid data={data} maxHeight={620} />}
    </>
  )
}

function Log({ r }: { r: RunDetail }) {
  return (
    <div className="mono overflow-auto border border-line bg-[#fbfbfc] py-2 leading-[1.7]">
      {r.events.map((e, i) => (
        <div key={i} className="grid grid-cols-[78px_48px_86px_1fr] gap-2 px-3 hover:bg-panel">
          <span className="text-faint">{clock(e.ts)}</span>
          <span className={e.level === 'error' ? 'text-[#b42318]' : e.level === 'warn' ? 'text-[#b54708]' : 'text-faint'}>{e.level}</span>
          <span className="text-muted">{e.step}</span>
          <span className="whitespace-pre-wrap break-words">{e.message}</span>
        </div>
      ))}
      {ACTIVE.includes(r.status) && <div className="px-3 text-faint">…</div>}
    </div>
  )
}
