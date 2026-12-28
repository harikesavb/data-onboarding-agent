export function parseTs(ts: string | null | undefined): Date | null {
  if (!ts) return null
  const d = new Date(ts.endsWith('Z') || ts.includes('+') ? ts : `${ts}Z`)
  return isNaN(d.getTime()) ? null : d
}

export function ago(ts: string | null | undefined): string {
  const d = parseTs(ts)
  if (!d) return '—'
  const s = Math.round((Date.now() - d.getTime()) / 1000)
  if (s < 45) return 'just now'
  if (s < 3600) return `${Math.round(s / 60)}m ago`
  if (s < 86400) return `${Math.round(s / 3600)}h ago`
  if (s < 86400 * 7) return `${Math.round(s / 86400)}d ago`
  return d.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })
}

export function stamp(ts: string | null | undefined): string {
  const d = parseTs(ts)
  if (!d) return ''
  return d.toLocaleString(undefined, { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', second: '2-digit' })
}

export function clock(ts: string | null | undefined): string {
  const d = parseTs(ts)
  if (!d) return ''
  return d.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false })
}

export function duration(a: string | null | undefined, b?: string | null): string {
  const s = parseTs(a), e = b ? parseTs(b) : null
  if (!s) return '—'
  const secs = ((e ?? new Date()).getTime() - s.getTime()) / 1000
  return secs < 0 ? '—' : seconds(secs)
}

export function seconds(secs: number): string {
  if (secs < 1) return `${Math.round(secs * 1000)}ms`
  if (secs < 60) return `${secs.toFixed(1)}s`
  const m = Math.floor(secs / 60)
  return `${m}m ${Math.round(secs - m * 60)}s`
}

export function num(n: number | null | undefined): string {
  return n == null ? '—' : n.toLocaleString('en-US')
}

export function bytes(n: number | null | undefined): string {
  if (n == null) return '—'
  if (n < 1024) return `${n} B`
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`
  return `${(n / 1024 / 1024).toFixed(1)} MB`
}

export function modelLabel(m: string | null | undefined): string {
  if (!m) return '—'
  if (m.includes(', ')) return [...new Set(m.split(', ').map(modelLabel))].join(', ')
  if (m === 'rules') return 'Rule baseline'
  return 'Model API'
}
