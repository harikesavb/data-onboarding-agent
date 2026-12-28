import { useState } from 'react'
import { AccountState, A, Button, Empty, ErrorText, Loading, PageHeader, RunState } from '../components/ui'
import { api, type AccountRow } from '../lib/api'
import { ago, num, stamp } from '../lib/format'
import { navigate } from '../lib/router'
import { useData } from '../lib/useData'

export function AccountsPage() {
  const { data, error } = useData(api.accounts, [])
  const [creating, setCreating] = useState(false)

  return (
    <>
      <PageHeader
        title="Accounts"
        meta={data ? <span>{data.length} account{data.length === 1 ? '' : 's'}</span> : null}
        actions={<Button kind="primary" onClick={() => setCreating(true)}>New account</Button>}
      />
      <div className="px-6 py-4">
        <ErrorText error={error} />
        {creating && <NewAccount onClose={() => setCreating(false)} />}
        {!data ? <Loading /> : data.length === 0 ? (
          <Empty>No accounts yet. Create one, then upload its export files.</Empty>
        ) : (
          <table className="grid-t">
            <thead>
              <tr>
                <th>Account</th><th>Status</th><th>Owner</th><th className="num">Sources</th>
                <th className="num">Customers</th><th className="num">Orders</th><th className="num">Quarantined</th>
                <th>Last run</th><th>Reviews</th><th>Updated</th>
              </tr>
            </thead>
            <tbody>{data.map((a) => <Row key={a.id} a={a} />)}</tbody>
          </table>
        )}
      </div>
    </>
  )
}

function Row({ a }: { a: AccountRow }) {
  return (
    <tr className="cursor-pointer" onClick={() => navigate(`/accounts/${a.slug}`)}>
      <td><A to={`/accounts/${a.slug}`} className="font-medium text-ink">{a.name}</A></td>
      <td><AccountState status={a.status} /></td>
      <td className="text-muted">{a.owner}</td>
      <td className="num">{a.sources}</td>
      <td className="num">{num(a.stats.customers)}</td>
      <td className="num">{num(a.stats.orders)}</td>
      <td className="num">{a.stats.quarantined ? num(a.stats.quarantined) : <span className="text-faint">0</span>}</td>
      <td>
        {a.last_run ? (
          <span className="flex items-center gap-2">
            <RunState status={a.last_run.status} />
            <span className="text-faint">#{a.last_run.id}</span>
          </span>
        ) : <span className="text-faint">—</span>}
      </td>
      <td>{a.pending_reviews > 0 ? <span className="text-[#b54708]">{a.pending_reviews} pending</span> : <span className="text-faint">—</span>}</td>
      <td className="text-muted" title={stamp(a.updated_at)}>{ago(a.updated_at)}</td>
    </tr>
  )
}

function NewAccount({ onClose }: { onClose: () => void }) {
  const [name, setName] = useState('')
  const [owner, setOwner] = useState('')
  const [mapper, setMapper] = useState('ai')
  const [err, setErr] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    setBusy(true)
    try {
      const a = await api.createAccount({ name, owner: owner || undefined, mapper })
      navigate(`/accounts/${a.slug}`)
    } catch (e) {
      setErr((e as Error).message)
      setBusy(false)
    }
  }

  return (
    <form onSubmit={submit} className="mb-5 max-w-[640px] border border-line bg-panel p-4">
      <div className="mb-3 font-semibold">New account</div>
      <ErrorText error={err} />
      <div className="grid grid-cols-[110px_1fr] items-center gap-x-3 gap-y-2.5">
        <label className="text-muted" htmlFor="n">Name</label>
        <input id="n" className="field w-full" autoFocus value={name} onChange={(e) => setName(e.target.value)} placeholder="Company name" />
        <label className="text-muted" htmlFor="o">Owner</label>
        <input id="o" className="field w-full" value={owner} onChange={(e) => setOwner(e.target.value)} placeholder="Defaults to you" />
        <label className="text-muted" htmlFor="m">Column mapper</label>
        <div className="flex items-center gap-3">
          <select id="m" className="field" value={mapper} onChange={(e) => setMapper(e.target.value)}>
            <option value="ai">AI (model API)</option>
            <option value="rules">Rule baseline</option>
          </select>
          <span className="text-[12px] text-muted">Proposes mappings for new sources and new columns. A person approves every version.</span>
        </div>
      </div>
      <div className="mt-4 flex gap-2">
        <Button kind="primary" type="submit" disabled={!name.trim() || busy}>Create account</Button>
        <Button type="button" onClick={onClose}>Cancel</Button>
      </div>
    </form>
  )
}
