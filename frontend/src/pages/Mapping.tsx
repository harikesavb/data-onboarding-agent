import { useEffect, useMemo, useState } from 'react'
import { A, Button, Empty, ErrorText, Loading, Notice, PageHeader, Section, cx } from '../components/ui'
import { api, type ColumnMapping, type ColumnProfile, type Contract, type FileMapping, type MappingVersion, type Transform } from '../lib/api'
import { ago, modelLabel, num, stamp } from '../lib/format'
import { navigate } from '../lib/router'
import { useData } from '../lib/useData'

const STATUS_LABEL: Record<string, [string, string]> = {
  draft: ['Draft', '#b54708'], approved: ['Approved', '#1a7f37'], superseded: ['Superseded', '#8b8f99'], discarded: ['Discarded', '#8b8f99'],
}

export function MappingPage({ slug, source, versionId }: { slug: string; source: string; versionId?: number }) {
  const src = useData(() => api.source(slug, source), [slug, source])
  const contract = useData(api.contract, [])
  const vid = versionId ?? src.data?.draft?.id ?? src.data?.approved?.id ?? src.data?.versions_list[0]?.id
  const ver = useData(() => (vid ? api.mapping(vid) : Promise.resolve(null)), [vid])

  const crumbs = [
    { label: 'Accounts', to: '/accounts' },
    { label: ver.data?.account_name ?? slug, to: `/accounts/${slug}` },
    { label: 'Sources' },
  ]
  if (src.error) return <><PageHeader crumbs={crumbs} title={source} /><div className="p-6"><ErrorText error={src.error} /></div></>
  if (!src.data || !contract.data || (vid && !ver.data)) return <><PageHeader crumbs={crumbs} title={<span className="mono text-[16px]">{source}</span>} /><Loading /></>
  if (!ver.data) return <><PageHeader crumbs={crumbs} title={source} /><div className="p-6"><Empty>No mapping versions yet.</Empty></div></>

  return <Editor key={ver.data.id} v={ver.data} contract={contract.data} crumbs={crumbs}
    files={src.data.files} onChanged={(nv) => { src.reload(); if (nv.id !== ver.data!.id) navigate(`/accounts/${slug}/sources/${source}/${nv.id}`); else ver.setData(nv) }} />
}

function Editor({ v, contract, crumbs, files, onChanged }: {
  v: MappingVersion; contract: Contract; crumbs: { label: string; to?: string }[]
  files: { run_id: number; file_name: string; rows: number; intake: string; created_at: string; version: number }[]
  onChanged: (v: MappingVersion) => void
}) {
  const [mapping, setMapping] = useState<FileMapping>(v.mapping)
  const [editing, setEditing] = useState(v.status === 'draft')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  const [done, setDone] = useState<string | null>(null)
  useEffect(() => { setMapping(v.mapping); setEditing(v.status === 'draft') }, [v])

  const tables = contract.contract.tables
  const spec = tables[mapping.target_table]
  const fields = Object.keys(spec.fields)
  const dirty = JSON.stringify(mapping) !== JSON.stringify(v.mapping)
  const profile = useMemo(() => Object.fromEntries(v.profile.columns.map((c) => [c.name, c])), [v.profile])
  const prev = useMemo(() => Object.fromEntries((v.previous?.mapping.columns ?? []).map((c) => [c.source_column, c.target_fields])), [v.previous])
  const added = new Set(v.changes.filter((c) => c.change === 'added').map((c) => c.column))
  const removed = v.changes.filter((c) => c.change === 'removed')

  const usage: Record<string, number> = {}
  mapping.columns.forEach((c) => c.target_fields.forEach((f) => { usage[f] = (usage[f] ?? 0) + 1 }))
  const required = fields.filter((f) => spec.fields[f].required)
  const missingRequired = required.filter((f) => !usage[f])
  const clashes = Object.keys(usage).filter((f) => usage[f] > 1)
  const unmappedOptional = fields.filter((f) => !usage[f] && !spec.fields[f].required)

  function setFields(col: string, target_fields: string[]) {
    setMapping((m) => ({ ...m, columns: m.columns.map((c) => c.source_column === col ? { ...c, target_fields, confidence: 1, reason: 'set by reviewer' } : c) }))
  }

  async function run(label: string, fn: () => Promise<MappingVersion>) {
    setBusy(true); setErr(null); setDone(null)
    try {
      const nv = await fn()
      setDone(label)
      onChanged(nv)
    } catch (e) {
      setErr((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  const save = () => run('Saved.', () => api.saveMapping(v.id, mapping))
  const approveMsg = v.waiting_runs.length
    ? `v${v.version} approved. Run ${v.waiting_runs.map((r) => `#${r}`).join(', ')} queued.` : `v${v.version} approved.`
  const approve = () => run(approveMsg, async () => {
    if (dirty) await api.saveMapping(v.id, mapping)
    return api.approve(v.id)
  })
  const discard = () => run(`v${v.version} discarded.`, () => api.discard(v.id))
  const [label, color] = STATUS_LABEL[v.status]

  return (
    <>
      <PageHeader
        crumbs={crumbs}
        title={<span className="mono text-[16px]">{v.source}</span>}
        meta={<>
          <span className="inline-flex items-center gap-1.5"><span className="inline-block size-[7px] rounded-full" style={{ background: color }} />{label} v{v.version}</span>
          <span>Proposed by {modelLabel(v.mapped_by)}{v.edited_by ? `, edited by ${v.edited_by}` : ''}</span>
          {v.approved_by && <span title={stamp(v.approved_at)}>Approved by {v.approved_by} {ago(v.approved_at)}</span>}
          <span>{num(v.profile.rows)} rows · {v.columns.length} columns · {v.profile.encoding ?? 'xlsx'}</span>
        </>}
        actions={v.status === 'draft' ? <>
          <Button kind="danger" onClick={discard} disabled={busy}>Discard draft</Button>
          <Button onClick={save} disabled={busy || !dirty}>Save draft</Button>
          <Button kind="primary" onClick={approve} disabled={busy || clashes.length > 0}>Approve v{v.version}</Button>
        </> : v.status === 'approved' && !editing ? (
          <Button onClick={() => setEditing(true)}>Edit as new version</Button>
        ) : v.status === 'approved' && editing ? <>
          <Button onClick={() => { setMapping(v.mapping); setEditing(false) }}>Cancel</Button>
          <Button kind="primary" onClick={save} disabled={busy || !dirty}>Save as draft v{Math.max(...v.versions.map((x) => x.version)) + 1}</Button>
        </> : null}
      />

      <div className="flex min-h-0">
        <div className="min-w-0 flex-1 px-6 py-5">
          <ErrorText error={err} />
          {done && <Notice tone="ok">{done}</Notice>}
          {v.status === 'draft' && v.waiting_runs.length > 0 && (
            <Notice tone="warn">
              {v.waiting_runs.length === 1 ? <>Run <A to={`/runs/${v.waiting_runs[0]}`}>#{v.waiting_runs[0]}</A> is</> : <>{v.waiting_runs.length} runs are</>} waiting for this mapping. Approving it queues the run.
            </Notice>
          )}
          {v.status === 'superseded' && <Notice>This version was replaced by a newer approved version. It is kept for the audit trail.</Notice>}
          {v.previous && (v.changes.length > 0) && (
            <Notice tone="warn">
              <span className="font-medium">Schema changed since v{v.previous.version}.</span>{' '}
              {v.changes.map((c, i) => (
                <span key={c.column}>{i > 0 && ', '}{c.change === 'added' ? 'added' : 'removed'} <span className="mono">{c.column}</span>{c.change === 'removed' && c.fields.length > 0 && <> (was {c.fields.join(', ')})</>}</span>
              ))}.
              {' '}Known columns keep their approved mapping; only new columns were proposed.
            </Notice>
          )}
          {v.problems.length > 0 && !dirty && (
            <Notice tone="error"><div className="font-medium">Cannot approve yet</div><ul className="ml-4 list-disc">{v.problems.map((p) => <li key={p}>{p}</li>)}</ul></Notice>
          )}

          <div className="mb-3 flex items-center gap-3">
            <label className="text-muted" htmlFor="tt">Target table</label>
            <select id="tt" className="field" disabled={!editing} value={mapping.target_table}
              onChange={(e) => setMapping({ target_table: e.target.value, columns: mapping.columns.map((c) => ({ ...c, target_fields: [] })) })}>
              {Object.keys(tables).map((t) => <option key={t}>{t}</option>)}
            </select>
            {missingRequired.length > 0 && (
              <span className="text-[#b54708]">Required but not mapped: <span className="mono">{missingRequired.join(', ')}</span>. Every row would be quarantined.</span>
            )}
            {clashes.length > 0 && <span className="text-[#b42318]">Mapped twice: <span className="mono">{clashes.join(', ')}</span></span>}
          </div>

          <table className="grid-t">
            <thead>
              <tr>
                <th className="w-[190px]">Source column</th>
                <th className="w-[230px]">Sample values</th>
                <th>Detected</th>
                <th className="w-[270px]">Maps to</th>
                <th className="num w-[60px]">Conf.</th>
                <th>Note</th>
              </tr>
            </thead>
            <tbody>
              {mapping.columns.map((c) => (
                <MappingRow key={c.source_column} c={c} p={profile[c.source_column]} fields={fields} editing={editing}
                  isNew={added.has(c.source_column)} before={v.previous ? prev[c.source_column] : undefined}
                  clash={c.target_fields.some((f) => usage[f] > 1)} onChange={(fs) => setFields(c.source_column, fs)} />
              ))}
              {removed.map((r) => (
                <tr key={`rm-${r.column}`} className="text-faint">
                  <td><span className="mono line-through">{r.column}</span> <span className="text-[11px]">removed</span></td>
                  <td colSpan={2}>Not in this file</td>
                  <td className="mono">{r.fields.length ? `was ${r.fields.join(', ')}` : 'was ignored'}</td>
                  <td></td><td></td>
                </tr>
              ))}
            </tbody>
          </table>
          {unmappedOptional.length > 0 && (
            <div className="mt-2 text-[12px] text-muted">Optional fields left empty: <span className="mono">{unmappedOptional.join(', ')}</span></div>
          )}

          {v.plan && <CleaningRules transforms={v.plan.transforms} />}
        </div>

        <aside className="w-[280px] shrink-0 border-l border-line px-4 py-5">
          <Section title="Versions">
            <ul className="-mx-2">
              {v.versions.map((x) => {
                const [l, col] = STATUS_LABEL[x.status]
                return (
                  <li key={x.id}>
                    <a href={`#/accounts/${v.account}/sources/${v.source}/${x.id}`}
                      className={cx('block rounded-[3px] px-2 py-1.5', x.id === v.id ? 'bg-panel' : 'hover:bg-panel')}>
                      <div className="flex items-center justify-between">
                        <span className="font-medium">v{x.version}</span>
                        <span className="inline-flex items-center gap-1.5 text-[12px]"><span className="inline-block size-[6px] rounded-full" style={{ background: col }} />{l}</span>
                      </div>
                      <div className="text-[12px] text-muted">
                        {x.approved_by ? `${x.approved_by}, ${ago(x.approved_at)}` : `${modelLabel(x.mapped_by)}, ${ago(x.created_at)}`}
                      </div>
                    </a>
                  </li>
                )
              })}
            </ul>
          </Section>
          <Section title="Files received">
            {files.length === 0 ? <div className="text-muted">None</div> : (
              <ul className="space-y-2">
                {files.map((f) => (
                  <li key={f.run_id + f.file_name}>
                    <div className="mono truncate" title={f.file_name}>{f.file_name}</div>
                    <div className="text-[12px] text-muted">
                      <A to={`/runs/${f.run_id}`}>#{f.run_id}</A> · {num(f.rows)} rows · {f.intake === 'matched' ? `matched v${f.version}` : f.intake === 'drift' ? 'schema drift' : 'new source'} · {ago(f.created_at)}
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </Section>
        </aside>
      </div>
    </>
  )
}

function MappingRow({ c, p, fields, editing, isNew, before, clash, onChange }: {
  c: ColumnMapping; p?: ColumnProfile; fields: string[]; editing: boolean; isNew: boolean
  before?: string[]; clash: boolean; onChange: (f: string[]) => void
}) {
  const changed = before !== undefined && !isNew && before.join() !== c.target_fields.join()
  const detected = p ? Object.entries(p.patterns).filter(([, v]) => v >= 0.5).sort((a, b) => b[1] - a[1]).slice(0, 2)
    .map(([k, v]) => `${k} ${Math.round(v * 100)}%`) : []
  const lowConf = c.confidence < 0.7

  const select = (value: string, i: number) => (
    <select key={i} className={cx('field w-[124px]', clash && value && 'border-[#d92d20] text-[#b42318]')} disabled={!editing} value={value}
      onChange={(e) => {
        const next = [...c.target_fields]
        if (e.target.value) next[i] = e.target.value; else next.splice(i, 1)
        onChange(next.filter(Boolean))
      }}>
      <option value="">{i === 0 ? '— ignore —' : '— none —'}</option>
      {fields.map((f) => <option key={f} value={f}>{f}</option>)}
    </select>
  )

  return (
    <tr className={cx('group', isNew && 'bg-[#fffaf1]')}>
      <td className={cx(isNew && 'shadow-[inset_2px_0_0_#e8a13a]')}>
        <span className="mono">{c.source_column}</span>
        {isNew && <span className="ml-1.5 text-[11px] text-[#b54708]">new</span>}
      </td>
      <td className="mono text-[#41454e]">
        {p ? p.samples.slice(0, 3).map((s, i) => <div key={i} className="max-w-[220px] truncate" title={s}>{s}</div>) : '—'}
      </td>
      <td className="text-[12px] text-muted">
        {detected.join(' · ') || (p?.top_values ? `${p.distinct} distinct` : '')}
        {p && p.empty_pct > 0 && <div>{p.empty_pct}% empty</div>}
      </td>
      <td>
        <div className="flex flex-wrap items-center gap-1.5">
          {select(c.target_fields[0] ?? '', 0)}
          {c.target_fields.length > 1 && select(c.target_fields[1], 1)}
          {editing && c.target_fields.length === 1 && (
            <button className="invisible text-[12px] text-accent hover:underline group-hover:visible" title="This column holds two fields (e.g. 'Last, First')"
              onClick={() => onChange([...c.target_fields, fields.find((f) => !c.target_fields.includes(f))!])}>+ split</button>
          )}
        </div>
        {changed && <div className="mt-1 text-[12px] text-muted">was {before!.length ? before!.join(', ') : 'ignored'}</div>}
      </td>
      <td className={cx('num text-[12px]', lowConf ? 'text-[#b54708]' : 'text-muted')}>{c.confidence.toFixed(2)}</td>
      <td className="max-w-[260px] text-[12px] text-muted"><div className="line-clamp-2" title={c.reason}>{c.reason}</div></td>
    </tr>
  )
}

function describe(t: Transform): string {
  switch (t.kind) {
    case 'parse_date': case 'parse_timestamp': return t.date_format ? `format ${t.date_format}` : 'ISO 8601'
    case 'parse_number': return [t.strip_chars && `strip "${t.strip_chars}"`, t.thousands_sep && `thousands "${t.thousands_sep}"`,
      t.decimal_sep && t.decimal_sep !== '.' && `decimal "${t.decimal_sep}"`, t.divide_by && t.divide_by !== 1 && `÷ ${t.divide_by}`].filter(Boolean).join(', ')
    case 'split_name': return `split on "${t.separator}", part ${(t.part ?? 0) + 1}`
    case 'map_values': return (t.value_map ?? []).map((p) => `${p.source}→${p.target}`).join(', ')
    case 'constant': return `"${t.constant}"`
    case 'phone': return t.country_code ? `default +${t.country_code}` : 'digits only'
    case 'sql_expression': return t.expression ?? ''
    default: return ''
  }
}

function CleaningRules({ transforms }: { transforms: Transform[] }) {
  return (
    <Section title="Cleaning rules" aside="Saved from the last successful run. Reused for the next file with the same columns." className="mt-8">
      <table className="grid-t">
        <thead><tr><th className="w-[160px]">Field</th><th className="w-[190px]">From</th><th className="w-[140px]">Rule</th><th>Parameters</th></tr></thead>
        <tbody>
          {transforms.map((t) => (
            <tr key={t.field}>
              <td className="mono">{t.field}</td>
              <td className="mono text-muted">{t.source_column ?? '—'}</td>
              <td className="mono">{t.kind}</td>
              <td className="mono text-[#41454e]">{describe(t)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </Section>
  )
}
