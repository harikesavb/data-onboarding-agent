import { useState } from 'react'
import { Button, KV, Loading, Notice, PageHeader, Section } from '../components/ui'
import { actor, api } from '../lib/api'
import { useData } from '../lib/useData'

export function SettingsPage() {
  const [name, setName] = useState(actor())
  const [saved, setSaved] = useState(false)
  const { data: h } = useData(api.health, [])
  return (
    <>
      <PageHeader title="Settings" />
      <div className="max-w-[760px] px-6 py-5">
        <Section title="Your name">
          <p className="mb-2 text-muted">Recorded on uploads, edits and approvals in the audit log. There is no login in this demo.</p>
          <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); localStorage.setItem('actor', name.trim() || 'ops'); setSaved(true); setTimeout(() => location.reload(), 400) }}>
            <input className="field w-[260px]" value={name} onChange={(e) => { setName(e.target.value); setSaved(false) }} />
            <Button type="submit">Save</Button>
          </form>
          {saved && <div className="mt-2 text-[#1a7f37]">Saved.</div>}
        </Section>
        <Section title="Pipeline">
          {!h ? <Loading /> : <>
            {!h.ai_available && <Notice tone="warn">No model API key is set in .env. Accounts set to the AI mapper use the rule baseline.</Notice>}
            <KV items={[
              ['Model API', h.ai_available ? 'connected' : 'not configured'],
              ['Fallbacks', h.fallbacks.length ? `${h.fallbacks.length} more model${h.fallbacks.length > 1 ? 's' : ''}, tried in order when one is overloaded, then the rule baseline` : 'rule baseline'],
              ['Quarantine limit', `run fails if more than ${(h.reject_limit * 100).toFixed(0)}% of a source's rows are rejected`],
              ['AI repair threshold', `fields failing on ${(h.repair_min_share * 100).toFixed(0)}% of rows or more are sent back to the model`],
              ['Build attempts', `up to ${h.max_attempts}`],
              ['Data note', 'Free tiers of some model APIs may use prompts to improve their products. Use made-up data only.'],
            ]} />
          </>}
        </Section>
      </div>
    </>
  )
}
