import { interpolate, useCurrentFrame } from 'remotion'
import type { VoiceScene } from '../data'
import { FPS, c, sans } from '../theme'

export function Captions({ voice, y = 990 }: { voice: VoiceScene; y?: number }) {
  const t = useCurrentFrame() / FPS
  const s = voice.sentences.find((x) => t >= x.start - 0.08 && t <= x.end + 0.2)
  if (!s) return null
  const o = Math.min(
    interpolate(t, [s.start - 0.08, s.start + 0.12], [0, 1], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' }),
    interpolate(t, [s.end, s.end + 0.2], [1, 0], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' }),
  )
  return (
    <div style={{ position: 'absolute', left: 0, right: 0, top: y, display: 'flex', justifyContent: 'center', opacity: o }}>
      <div style={{
        maxWidth: 1400, padding: '8px 18px', borderRadius: 8, background: 'rgba(8,10,14,0.62)',
        color: c.ink, fontFamily: sans, fontSize: 27, lineHeight: 1.35, textAlign: 'center', letterSpacing: -0.1,
      }}>{s.text}</div>
    </div>
  )
}
