import { interpolate, spring, useCurrentFrame, useVideoConfig } from 'remotion'
import type { Call } from '../data'
import type { EventInfo } from '../events'
import { c, methodColor, mono, sans } from '../theme'

/** Right-hand card: what the click sent and what the backend did. `age` = frames since it appeared. */
export function EventCard({ info, calls, age, life, leaving }: { info: EventInfo; calls: Call[]; age: number; life: number; leaving: number }) {
  const { fps } = useVideoConfig()
  useCurrentFrame()
  const enter = spring({ frame: age, fps, config: { damping: 22, stiffness: 140 } })
  const tone = info.tone === 'warn' ? c.warn : info.tone === 'ok' ? c.ok : c.accent
  const shown = calls.filter((x) => x.method !== 'GET').slice(0, 2)
  const rank = (p: string) => (p.includes('/mappings/') ? 0 : p.includes('/quarantine') || p.includes('/audit') || p.includes('/tables/') ? 0 : p.includes('/runs/') ? 1 : p.includes('/accounts/') ? 2 : 9)
  const gets = calls.filter((x) => x.method === 'GET' && rank(x.path) < 9).sort((a, b) => rank(a.path) - rank(b.path))
  const list = shown.length ? shown : gets.slice(0, 1)
  const span = Math.max(life * 0.72, info.notes.length * 8)
  return (
    <div style={{
      position: 'absolute', inset: 0, opacity: enter * (1 - leaving),
      transform: `translateX(${(1 - enter) * 40}px) translateY(${-leaving * 30}px)`,
      borderRadius: 16, padding: '22px 24px',
      background: 'linear-gradient(180deg, rgba(255,255,255,0.06), rgba(255,255,255,0.02)), rgba(20,23,30,0.92)',
      border: '1px solid rgba(255,255,255,0.09)', boxShadow: '0 30px 60px rgba(0,0,0,0.45), inset 0 1px 0 rgba(255,255,255,0.06)',
    }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, fontFamily: mono, fontSize: 13, letterSpacing: 1.4, color: c.muted }}>
        <span style={{ width: 8, height: 8, borderRadius: 4, background: tone, boxShadow: `0 0 12px ${tone}` }} />CLICK EVENT
      </div>
      <div style={{ fontFamily: sans, fontSize: 30, fontWeight: 600, color: c.ink, marginTop: 10, letterSpacing: -0.5 }}>{info.title}</div>
      {list.map((call, i) => {
        const p = interpolate(age, [6 + i * 4, 16 + i * 4], [0, 1], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' })
        return (
          <div key={i} style={{ marginTop: 14, opacity: p, transform: `translateY(${(1 - p) * 8}px)`, display: 'flex', alignItems: 'flex-start', gap: 10,
            fontFamily: mono, fontSize: 15, color: '#d6dbe3', background: 'rgba(0,0,0,0.28)', border: '1px solid rgba(255,255,255,0.06)', borderRadius: 9, padding: '9px 11px' }}>
            <span style={{ color: methodColor[call.method] ?? c.muted, fontWeight: 500 }}>{call.method}</span>
            <span style={{ flex: 1, wordBreak: 'break-all', lineHeight: 1.35 }}>{call.path}</span>
            <span style={{ color: call.status < 300 ? c.ok : c.bad }}>{call.status}</span>
          </div>
        )
      })}
      {!list.length && (
        <div style={{ marginTop: 14, fontFamily: mono, fontSize: 15, color: c.faint }}>no request · page only</div>
      )}
      <div style={{ marginTop: 18, borderTop: '1px solid rgba(255,255,255,0.07)', paddingTop: 14 }}>
        {info.notes.map((n, i) => {
          const at = 14 + (i * span) / Math.max(1, info.notes.length)
          const p = interpolate(age, [at, at + 9], [0, 1], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' })
          return (
            <div key={i} style={{ display: 'flex', gap: 12, alignItems: 'baseline', opacity: p, transform: `translateX(${(1 - p) * 14}px)`,
              fontFamily: sans, fontSize: 19.5, lineHeight: 1.3, color: '#dde2ea', marginBottom: 10 }}>
              <span style={{ fontFamily: mono, fontSize: 13, color: tone, minWidth: 18 }}>{String(i + 1).padStart(2, '0')}</span>{n}
            </div>
          )
        })}
      </div>
    </div>
  )
}
