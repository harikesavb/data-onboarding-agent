import { interpolate, spring, useCurrentFrame, useVideoConfig } from 'remotion'
import { c, mono, sans } from '../theme'

export function Chapter({ n, title, x = 64, y = 62 }: { n: string; title: string; x?: number; y?: number }) {
  const f = useCurrentFrame()
  const { fps } = useVideoConfig()
  const p = spring({ frame: f - 4, fps, config: { damping: 200 } })
  const line = interpolate(p, [0, 1], [0, 56])
  return (
    <div style={{ position: 'absolute', left: x, top: y, display: 'flex', alignItems: 'center', gap: 16, opacity: p }}>
      <span style={{ fontFamily: mono, fontSize: 18, color: c.accent, letterSpacing: 1 }}>{n}</span>
      <span style={{ width: line, height: 1, background: c.lineStrong }} />
      <span style={{ fontFamily: sans, fontSize: 30, fontWeight: 600, color: c.ink, letterSpacing: -0.4,
        transform: `translateY(${(1 - p) * 10}px)` }}>{title}</span>
    </div>
  )
}
