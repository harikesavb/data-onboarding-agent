import type { ReactNode } from 'react'
import { useEffect, useState } from 'react'
import { actor, api, type Health } from '../lib/api'
import { modelLabel } from '../lib/format'
import { href } from '../lib/router'
import { cx } from './ui'

const NAV = [
  { id: 'accounts', label: 'Accounts', to: '/accounts' },
  { id: 'runs', label: 'Runs', to: '/runs' },
  { id: 'contract', label: 'Data contract', to: '/contract' },
  { id: 'evals', label: 'Evals', to: '/evals' },
  { id: 'settings', label: 'Settings', to: '/settings' },
]

export function Layout({ section, children }: { section: string; children: ReactNode }) {
  const [health, setHealth] = useState<Health | null>(null)
  useEffect(() => { api.health().then(setHealth).catch(() => setHealth(null)) }, [])
  return (
    <div className="flex h-full">
      <aside className="flex w-[208px] shrink-0 flex-col border-r border-line bg-panel">
        <div className="flex h-12 items-center gap-2 px-4">
          <img src="/favicon.svg" alt="" className="size-5" />
          <span className="font-semibold">Onboarding</span>
        </div>
        <nav className="flex flex-col gap-px px-2 pt-1">
          {NAV.map((n) => (
            <a
              key={n.id}
              href={href(n.to)}
              className={cx('rounded-[3px] px-2.5 py-[5px]',
                section === n.id ? 'bg-[#e8e9ed] text-ink font-medium' : 'text-[#41454e] hover:bg-[#eeeff2]')}
            >
              {n.label}
            </a>
          ))}
        </nav>
        <div className="mt-auto border-t border-line px-4 py-3 text-[12px] leading-5 text-muted">
          <div className="flex items-center gap-1.5">
            <span className="inline-block size-[7px] rounded-full" style={{ background: health?.ai_available ? '#1a7f37' : '#8b8f99' }} />
            {health ? (health.ai_available ? modelLabel(health.model) : 'AI not configured') : 'API offline'}
          </div>
          <div className="truncate">Signed in as <span className="text-ink">{actor()}</span></div>
        </div>
      </aside>
      <main className="min-w-0 flex-1 overflow-auto">{children}</main>
    </div>
  )
}
