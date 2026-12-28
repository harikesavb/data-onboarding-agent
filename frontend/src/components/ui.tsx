import type { ReactNode } from 'react'
import type { RunStatus } from '../lib/api'
import { href } from '../lib/router'

export function cx(...c: (string | false | null | undefined)[]) {
  return c.filter(Boolean).join(' ')
}

type BtnKind = 'primary' | 'default' | 'danger' | 'ghost'
export function Button({ kind = 'default', className, ...p }: React.ButtonHTMLAttributes<HTMLButtonElement> & { kind?: BtnKind }) {
  const styles: Record<BtnKind, string> = {
    primary: 'bg-accent text-white border-accent hover:bg-accent-hover disabled:bg-[#9db3ea] disabled:border-[#9db3ea]',
    default: 'bg-white text-ink border-line-strong hover:bg-panel disabled:text-faint',
    danger: 'bg-white text-[#b42318] border-line-strong hover:bg-[#fdf3f2] disabled:text-faint',
    ghost: 'bg-transparent text-muted border-transparent hover:text-ink hover:bg-panel',
  }
  return (
    <button
      {...p}
      className={cx('inline-flex h-7 items-center gap-1.5 rounded-[3px] border px-2.5 text-[13px] whitespace-nowrap disabled:cursor-not-allowed', styles[kind], className)}
    />
  )
}

export function A({ to, children, className }: { to: string; children: ReactNode; className?: string }) {
  return <a href={href(to)} className={cx('text-accent hover:underline', className)}>{children}</a>
}

const RUN: Record<RunStatus, [string, string]> = {
  received: ['Received', '#8b8f99'],
  mapping: ['Mapping', '#2c5bd4'],
  needs_review: ['Needs review', '#b54708'],
  queued: ['Queued', '#8b8f99'],
  running: ['Running', '#2c5bd4'],
  succeeded: ['Succeeded', '#1a7f37'],
  warning: ['Loaded with warnings', '#b54708'],
  failed: ['Failed', '#b42318'],
}
export function RunState({ status }: { status: RunStatus }) {
  const [label, color] = RUN[status] ?? [status, '#8b8f99']
  const pulsing = status === 'running' || status === 'mapping'
  return (
    <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
      <span className={cx('inline-block size-[7px] rounded-full', pulsing && 'animate-pulse')} style={{ background: color }} />
      <span>{label}</span>
    </span>
  )
}

export function Dot({ color, children }: { color: string; children: ReactNode }) {
  return (
    <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
      <span className="inline-block size-[7px] rounded-full" style={{ background: color }} />
      {children}
    </span>
  )
}

const ACCOUNT: Record<string, [string, string]> = {
  onboarding: ['Onboarding', '#2c5bd4'], live: ['Live', '#1a7f37'], paused: ['Paused', '#8b8f99'],
}
export function AccountState({ status }: { status: string }) {
  const [label, color] = ACCOUNT[status] ?? [status, '#8b8f99']
  return <Dot color={color}>{label}</Dot>
}

export function PageHeader({ crumbs, title, meta, actions }: {
  crumbs?: { label: string; to?: string }[]; title: ReactNode; meta?: ReactNode; actions?: ReactNode
}) {
  return (
    <div className="border-b border-line px-6 pt-4 pb-3">
      {crumbs && crumbs.length > 0 && (
        <div className="mb-1 flex items-center gap-1 text-[12px] text-muted">
          {crumbs.map((c, i) => (
            <span key={i} className="flex items-center gap-1">
              {i > 0 && <span className="text-faint">/</span>}
              {c.to ? <a className="hover:text-ink" href={href(c.to)}>{c.label}</a> : <span>{c.label}</span>}
            </span>
          ))}
        </div>
      )}
      <div className="flex items-start justify-between gap-4">
        <div className="min-w-0">
          <h1 className="text-[17px] font-semibold leading-6 text-ink">{title}</h1>
          {meta && <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-[12px] text-muted">{meta}</div>}
        </div>
        {actions && <div className="flex shrink-0 items-center gap-2">{actions}</div>}
      </div>
    </div>
  )
}

export function Tabs<T extends string>({ tabs, value, onChange, hrefFor }: {
  tabs: { id: T; label: string; count?: number | null }[]; value: T; onChange?: (t: T) => void; hrefFor?: (t: T) => string
}) {
  return (
    <div className="flex gap-5 border-b border-line px-6">
      {tabs.map((t) => {
        const active = t.id === value
        const cls = cx('-mb-px flex h-9 items-center gap-1.5 border-b-2 text-[13px]',
          active ? 'border-ink text-ink' : 'border-transparent text-muted hover:text-ink')
        const inner = <>{t.label}{t.count != null && t.count > 0 && <span className="text-faint">{t.count}</span>}</>
        return hrefFor
          ? <a key={t.id} href={href(hrefFor(t.id))} className={cls}>{inner}</a>
          : <button key={t.id} onClick={() => onChange?.(t.id)} className={cls}>{inner}</button>
      })}
    </div>
  )
}

export function Section({ title, aside, children, className }: { title?: ReactNode; aside?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={cx('mb-7', className)}>
      {(title || aside) && (
        <div className="mb-2 flex items-end justify-between gap-3">
          <h2 className="text-[13px] font-semibold text-ink">{title}</h2>
          {aside && <div className="text-[12px] text-muted">{aside}</div>}
        </div>
      )}
      {children}
    </section>
  )
}

export function Notice({ tone = 'info', children, action }: { tone?: 'info' | 'warn' | 'error' | 'ok'; children: ReactNode; action?: ReactNode }) {
  const t = {
    info: 'border-[#c9d6f5] bg-[#f4f7fe]',
    warn: 'border-[#f1d3a6] bg-[#fffaf1]',
    error: 'border-[#f3c4bf] bg-[#fef5f4]',
    ok: 'border-[#bfe0c8] bg-[#f3faf5]',
  }[tone]
  return (
    <div className={cx('mb-4 flex items-start justify-between gap-4 rounded-[3px] border px-3 py-2 text-[13px]', t)}>
      <div className="min-w-0">{children}</div>
      {action && <div className="shrink-0">{action}</div>}
    </div>
  )
}

export function Empty({ children }: { children: ReactNode }) {
  return <div className="border border-dashed border-line px-4 py-8 text-center text-muted">{children}</div>
}

export function Loading() {
  return <div className="px-6 py-8 text-muted">Loading…</div>
}

export function ErrorText({ error }: { error: string | null }) {
  if (!error) return null
  return <Notice tone="error">{error}</Notice>
}

export function KV({ items }: { items: [string, ReactNode][] }) {
  return (
    <dl className="grid grid-cols-[max-content_1fr] gap-x-6 gap-y-1.5 text-[13px]">
      {items.map(([k, v]) => (
        <div key={k} className="contents">
          <dt className="text-muted">{k}</dt>
          <dd className="min-w-0">{v}</dd>
        </div>
      ))}
    </dl>
  )
}

export function Code({ children, className }: { children: string; className?: string }) {
  return (
    <pre className={cx('mono overflow-auto rounded-[3px] border border-line bg-panel p-3 leading-[1.55] text-ink', className)}>
      {children}
    </pre>
  )
}

export function DataGrid({ data, maxHeight = 520, highlight }: {
  data: { columns: string[]; rows: (string | null)[][] }; maxHeight?: number; highlight?: (col: string) => boolean
}) {
  if (!data.columns.length) return <Empty>No rows.</Empty>
  return (
    <div className="overflow-auto border border-line" style={{ maxHeight }}>
      <table className="grid-t sticky-head">
        <thead>
          <tr>{data.columns.map((c) => <th key={c} className={cx('mono', highlight?.(c) && 'text-ink')}>{c}</th>)}</tr>
        </thead>
        <tbody>
          {data.rows.map((r, i) => (
            <tr key={i}>
              {r.map((v, j) => (
                <td key={j} className="mono whitespace-nowrap">
                  {v == null ? <span className="text-faint">null</span> : v}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
