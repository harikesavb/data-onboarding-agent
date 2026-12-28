import { Fragment, useRef, useState } from 'react'
import {
  A, AccountState, Button, DataGrid, Empty, ErrorText, Loading, Notice, PageHeader, RunState, Section, Tabs, cx,
} from '../components/ui'
import { ACTIVE, api, type AccountDetail, type RunSummary } from '../lib/api'
import { ago, duration, modelLabel, num, stamp } from '../lib/format'
import { navigate } from '../lib/router'
import { useData } from '../lib/useData'

type Tab = 'overview' | 'runs' | 'data' | 'quarantine' | 'audit'

export function AccountPage({ slug, tab = 'overview' }: { slug: string; tab?: string }) {
  const t = (['overview', 'runs', 'data', 'quarantine', 'audit'].includes(tab) ? tab : 'overview') as Tab
  const { data: a, error, reload, setData } = useData(
    () => api.account(slug), [slug],
    (d) => d.runs.some((r) => ACTIVE.includes(r.status)), 2000)
  const fileRef = useRef<HTMLInputElement>(null)
  const [busy, setBusy] = useState(false)
  const [actionErr, setActionErr] = useState<string | null>(null)
  const [menu, setMenu] = useState(false)

  if (!a) return <><PageHeader crumbs={[{ label: 'Accounts', to: '/accounts' }]} title={slug} />{error ? <div className="p-6"><ErrorText error={error} /></div> : <Loading />}</>

  async function act(fn: () => Promise<{ id: number }>) {
    setBusy(true); setActionErr(null); setMenu(false)
    try {
      const run = await fn()
      navigate(`/runs/${run.id}`)
    } catch (e) {
      setActionErr((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  async function setStatus(status: AccountDetail['status']) {
    try {
      const updated = await api.patchAccount(slug, { status })
      setData({ ...a!, ...updated })
    } catch (e) { setActionErr((e as Error).message) }
  }

  const drafts = a.sources.filter((s) => s.draft)
  const openRuns = a.runs.filter((r) => ACTIVE.includes(r.status)).length

  return (
    <>
      <PageHeader
        crumbs={[{ label: 'Accounts', to: '/accounts' }]}
        title={a.name}
        meta={<>
          <AccountState status={a.status} />
          <span>Owner {a.owner}</span>
          <span>Mapper {a.mapper === 'ai' ? (a.effective_mapper === 'ai' ? 'AI' : 'AI (no key, using rules)') : 'rule baseline'}</span>
          <span title={stamp(a.created_at)}>Created {ago(a.created_at)}</span>
        </>}
        actions={<>
          <select className="field" value={a.status} onChange={(e) => setStatus(e.target.value as AccountDetail['status'])} aria-label="Account status">
            <option value="onboarding">Onboarding</option>
            <option value="live">Live</option>
            <option value="paused">Paused</option>
          </select>
          <div className="relative">
            <Button onClick={() => setMenu((m) => !m)} disabled={busy}>Sample files ▾</Button>
            {menu && (
              <div className="absolute right-0 z-10 mt-1 w-[260px] border border-line-strong bg-white py-1 shadow-[0_4px_12px_rgba(0,0,0,0.08)]">
                <button className="block w-full px-3 py-1.5 text-left hover:bg-panel" onClick={() => act(() => api.uploadSample(slug, 'initial'))}>
                  First export <span className="block text-[12px] text-muted">4 files: CRM, POS, webshop, SAP legacy</span>
                </button>
                <button className="block w-full px-3 py-1.5 text-left hover:bg-panel" onClick={() => act(() => api.uploadSample(slug, 'next_month'))}>
                  Next month's POS export <span className="block text-[12px] text-muted">renamed column, new column, 3 bad rows</span>
                </button>
              </div>
            )}
          </div>
          <input ref={fileRef} type="file" multiple accept=".csv,.tsv,.txt,.xlsx,.xlsm,.xls" className="hidden"
            onChange={(e) => { const f = Array.from(e.target.files || []); e.target.value = ''; if (f.length) act(() => api.upload(slug, f)) }} />
          <Button kind="primary" onClick={() => fileRef.current?.click()} disabled={busy}>{busy ? 'Uploading…' : 'Upload files'}</Button>
        </>}
      />
      <Tabs<Tab>
        value={t}
        hrefFor={(id) => id === 'overview' ? `/accounts/${slug}` : `/accounts/${slug}/${id}`}
        tabs={[
          { id: 'overview', label: 'Overview' },
          { id: 'runs', label: 'Runs', count: openRuns || null },
          { id: 'data', label: 'Data' },
          { id: 'quarantine', label: 'Quarantine', count: a.stats.quarantined ?? null },
          { id: 'audit', label: 'Audit log' },
        ]}
      />
      <div className="px-6 py-5">
        <ErrorText error={actionErr} />
        {t === 'overview' && <Overview a={a} drafts={drafts} />}
        {t === 'runs' && <RunsTable runs={a.runs} slug={slug} reload={reload} />}
        {t === 'data' && <DataTab slug={slug} a={a} />}
        {t === 'quarantine' && <QuarantineTab slug={slug} />}
        {t === 'audit' && <AuditTab slug={slug} />}
      </div>
    </>
  )
}

function Overview({ a, drafts }: { a: AccountDetail; drafts: AccountDetail['sources'] }) {
  const s = a.stats
  return (
    <>
      <div className="mb-6 flex gap-10 border-b border-line pb-5">
        {[
          ['Customers', num(s.customers ?? 0)],
          ['Orders', num(s.orders ?? 0)],
          ['Quarantined rows', num(s.quarantined ?? 0)],
          ['Sources', String(a.sources.length)],
          ['Last published', s.last_published_run ? `run #${s.last_published_run}` : '—'],
        ].map(([k, v]) => (
          <div key={k}>
            <div className="text-[12px] text-muted">{k}</div>
            <div className="text-[18px] font-semibold tabular-nums">{v}</div>
          </div>
        ))}
      </div>

      {drafts.length > 0 && (
        <Section title="Waiting for review">
          <table className="grid-t">
            <tbody>
              {drafts.map((src) => {
                const added = src.draft!.changes.filter((c) => c.change === 'added').length
                const removed = src.draft!.changes.filter((c) => c.change === 'removed').length
                return (
                  <tr key={src.id}>
                    <td className="w-[220px]"><span className="mono">{src.slug}</span> <span className="text-muted">v{src.draft!.version}</span></td>
                    <td className="text-muted">
                      {src.approved
                        ? `Schema changed since v${src.approved.version}: ${added} column${added === 1 ? '' : 's'} added, ${removed} removed`
                        : 'New source, first mapping'}
                      {' · proposed by '}{modelLabel(src.draft!.mapped_by)}{' · '}{ago(src.draft!.created_at)}
                    </td>
                    <td className="w-[90px] text-right"><A to={`/accounts/${a.slug}/sources/${src.slug}`}>Review</A></td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </Section>
      )}

      <Section title="Sources" aside="A source is one recurring export. Files are matched to a source by name; dates in the name are ignored.">
        {a.sources.length === 0 ? <Empty>No files received yet. Upload this account's export files to start.</Empty> : (
          <table className="grid-t">
            <thead>
              <tr><th>Source</th><th>Target table</th><th>Mapping</th><th>Cleaning rules</th><th>Last file</th><th className="num">Rows</th><th>Received</th></tr>
            </thead>
            <tbody>
              {a.sources.map((src) => (
                <tr key={src.id}>
                  <td><A to={`/accounts/${a.slug}/sources/${src.slug}`} className="mono">{src.slug}</A></td>
                  <td className="mono">{src.target_table ?? '—'}</td>
                  <td>
                    {src.approved ? <span>v{src.approved.version} <span className="text-muted">approved by {src.approved.approved_by}</span></span> : <span className="text-faint">none approved</span>}
                    {src.draft && <span className="ml-2 text-[#b54708]">v{src.draft.version} draft</span>}
                  </td>
                  <td className="text-muted">{src.approved?.has_plan ? 'saved' : '—'}</td>
                  <td className="mono">{src.last_file?.file_name ?? '—'}</td>
                  <td className="num">{num(src.last_file?.rows)}</td>
                  <td className="text-muted" title={stamp(src.last_file?.created_at)}>{ago(src.last_file?.created_at)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Section>

      <Section title="Recent runs" aside={<A to={`/accounts/${a.slug}/runs`}>All runs</A>}>
        <RunsTable runs={a.runs.slice(0, 5)} slug={a.slug} />
      </Section>
    </>
  )
}

export function RunsTable({ runs, showAccount = false }: { runs: RunSummary[]; slug?: string; showAccount?: boolean; reload?: () => void }) {
  if (!runs.length) return <Empty>No runs yet.</Empty>
  return (
    <table className="grid-t">
      <thead>
        <tr>
          <th>Run</th>{showAccount && <th>Account</th>}<th>Status</th><th>Files</th>
          <th className="num">Rows in</th><th className="num">Loaded</th><th className="num">Quarantined</th>
          <th>Started</th><th>Duration</th><th>Triggered by</th>
        </tr>
      </thead>
      <tbody>
        {runs.map((r) => (
          <tr key={r.id} className="cursor-pointer" onClick={() => navigate(`/runs/${r.id}`)}>
            <td><A to={`/runs/${r.id}`} className="tabular-nums">#{r.id}</A></td>
            {showAccount && <td>{r.account_name}</td>}
            <td><RunState status={r.status} /></td>
            <td className="max-w-[280px] truncate mono" title={r.files.join(', ')}>
              {r.files.length === 1 ? r.files[0] : `${r.files.length} files`}
            </td>
            <td className="num">{num(r.rows_in)}</td>
            <td className="num">{num(r.rows_loaded)}</td>
            <td className={cx('num', r.rows_rejected ? 'text-[#b54708]' : '')}>{num(r.rows_rejected)}</td>
            <td className="text-muted" title={stamp(r.created_at)}>{ago(r.created_at)}</td>
            <td className="text-muted tabular-nums">{r.started_at ? duration(r.started_at, r.finished_at) : '—'}</td>
            <td className="text-muted">{r.created_by}{r.trigger === 'sample' ? ' (sample)' : ''}</td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}

function DataTab({ slug, a }: { slug: string; a: AccountDetail }) {
  const tables = ['customers', 'orders']
  const [table, setTable] = useState('customers')
  const [source, setSource] = useState('')
  const [page, setPage] = useState(0)
  const size = 100
  const { data, error } = useData(() => api.table(slug, table, size, page * size, source || undefined), [slug, table, source, page])
  const sources = a.sources.filter((s) => s.target_table === table)
  const total = data?.total ?? 0
  return (
    <>
      <div className="mb-3 flex items-center gap-3">
        <select className="field" value={table} onChange={(e) => { setTable(e.target.value); setSource(''); setPage(0) }} aria-label="Table">
          {tables.map((t) => <option key={t}>{t}</option>)}
        </select>
        <select className="field" value={source} onChange={(e) => { setSource(e.target.value); setPage(0) }} aria-label="Source">
          <option value="">All sources</option>
          {sources.map((s) => <option key={s.id} value={s.slug}>{s.slug}</option>)}
        </select>
        <span className="text-muted">{num(total)} rows · warehouse.duckdb</span>
        <div className="ml-auto flex items-center gap-2">
          <span className="text-muted tabular-nums">{total ? `${page * size + 1}–${Math.min((page + 1) * size, total)}` : '0'} of {num(total)}</span>
          <Button disabled={page === 0} onClick={() => setPage(page - 1)}>Previous</Button>
          <Button disabled={(page + 1) * size >= total} onClick={() => setPage(page + 1)}>Next</Button>
        </div>
      </div>
      <ErrorText error={error} />
      {!data ? <Loading /> : data.columns.length === 0 ? <Empty>Nothing published to {table} yet.</Empty> : <DataGrid data={data} maxHeight={640} />}
    </>
  )
}

function QuarantineTab({ slug }: { slug: string }) {
  const { data, error } = useData(() => api.quarantine(slug), [slug])
  const [open, setOpen] = useState<number | null>(null)
  if (error) return <ErrorText error={error} />
  if (!data) return <Loading />
  if (!data.total) return <Empty>No quarantined rows. Rows that break the data contract are kept here with the reason instead of being loaded.</Empty>
  const cols = data.columns
  const ix = (c: string) => cols.indexOf(c)
  return (
    <>
      <Section title="By field">
        <table className="grid-t max-w-[560px]">
          <thead><tr><th>Source</th><th>Field</th><th className="num">Rows</th></tr></thead>
          <tbody>{data.by_reason.map(([s, f, n]) => <tr key={s + f}><td className="mono">{s}</td><td className="mono">{f}</td><td className="num">{n}</td></tr>)}</tbody>
        </table>
      </Section>
      <Section title={`Rows (${num(data.total)})`} aside="Original values as received. Fix at the source or adjust the mapping, then upload again.">
        <table className="grid-t">
          <thead><tr><th>Run</th><th>Source</th><th className="num">Row</th><th>Key</th><th>Reason</th><th>Quarantined</th><th></th></tr></thead>
          <tbody>
            {data.rows.map((r, i) => {
              let rec: Record<string, unknown> = {}
              try { rec = JSON.parse(r[ix('record')] || '{}') } catch { /* keep empty */ }
              delete rec.__row_id
              return (
                <Fragment key={i}>
                  <tr>
                    <td><A to={`/runs/${r[ix('run_id')]}`}>#{r[ix('run_id')]}</A></td>
                    <td className="mono">{r[ix('source_system')]}</td>
                    <td className="num">{r[ix('source_row')]}</td>
                    <td className="mono">{r[ix('record_key')] ?? <span className="text-faint">null</span>}</td>
                    <td className="mono text-[#b42318]">{r[ix('reason')]}</td>
                    <td className="text-muted">{ago(r[ix('quarantined_at')])}</td>
                    <td className="text-right"><button className="text-accent hover:underline" onClick={() => setOpen(open === i ? null : i)}>{open === i ? 'Hide' : 'Record'}</button></td>
                  </tr>
                  {open === i && (
                    <tr>
                      <td colSpan={7} className="bg-panel">
                        <div className="grid grid-cols-[max-content_1fr] gap-x-6 gap-y-0.5 mono">
                          {Object.entries(rec).map(([k, v]) => <div key={k} className="contents"><span className="text-muted">{k}</span><span>{v === null || v === '' ? <span className="text-faint">empty</span> : String(v)}</span></div>)}
                        </div>
                      </td>
                    </tr>
                  )}
                </Fragment>
              )
            })}
          </tbody>
        </table>
      </Section>
    </>
  )
}

function AuditTab({ slug }: { slug: string }) {
  const { data, error } = useData(() => api.audit(slug), [slug])
  if (error) return <ErrorText error={error} />
  if (!data) return <Loading />
  if (!data.length) return <Empty>No activity yet.</Empty>
  return (
    <>
      <Notice>Every mapping approval, edit and upload is recorded with who did it.</Notice>
      <table className="grid-t">
        <thead><tr><th>Time</th><th>Actor</th><th>Action</th><th>Target</th><th>Detail</th></tr></thead>
        <tbody>
          {data.map((e, i) => (
            <tr key={i}>
              <td className="whitespace-nowrap text-muted tabular-nums">{stamp(e.ts)}</td>
              <td>{e.actor}</td>
              <td className="mono">{e.action}</td>
              <td className="mono">{e.target}</td>
              <td className="text-muted">{e.detail}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </>
  )
}
