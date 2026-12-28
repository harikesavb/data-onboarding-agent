import { interpolate, spring, useCurrentFrame, useVideoConfig } from 'remotion'
import type { SceneT } from '../data'
import { FPS, c, mono, sans } from '../theme'
import { Chapter } from '../components/Chapter'

const clamp01 = (x: number) => Math.max(0, Math.min(1, x))

export function CloseScene({ scene }: { scene: SceneT }) {
  const frame = useCurrentFrame()
  const { fps } = useVideoConfig()
  const t = frame / FPS
  const st = scene.voice!.sentences
  const at = (i: number, k = 0) => st[i].start + (st[i].end - st[i].start) * k
  const tag = clamp01((t - at(2, 0)) / 0.6)
  const outro = clamp01((t - (st[st.length - 1].end + 0.6)) / 0.8)
  const statsOut = 1 - tag

  const bar = (label: string, pct: number, num: string, start: number, color: string, y: number) => {
    const p = spring({ frame: frame - start * FPS, fps, config: { damping: 200 }, durationInFrames: 40 })
    return (
      <div style={{ position: 'absolute', left: 200, top: y, width: 1520, opacity: clamp01(p * 3) }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', fontFamily: sans, fontSize: 26, color: c.ink, marginBottom: 14 }}>
          <span>{label}</span>
          <span style={{ fontFamily: mono, color }}>{num} · {(pct * p).toFixed(1)}%</span>
        </div>
        <div style={{ height: 22, borderRadius: 11, background: 'rgba(255,255,255,0.06)', overflow: 'hidden' }}>
          <div style={{ width: `${pct * p}%`, height: '100%', borderRadius: 11, background: `linear-gradient(90deg, ${color}88, ${color})`, boxShadow: `0 0 24px ${color}66` }} />
        </div>
      </div>
    )
  }
  const tiles = [['900 / 900', 'rows loaded'], ['12 / 12', 'contract tests'], ['to the cent', 'order totals'], ['0', 'human edits']]
  return (
    <>
      <div style={{ opacity: statsOut * (1 - outro) }}>
        <Chapter n="11" title="Results" />
        <div style={{ position: 'absolute', left: 200, top: 170, fontFamily: mono, fontSize: 18, color: c.muted }}>
          made-up test set · 4 source systems · 34 columns · 900 rows · hand-written answer key
        </div>
        <div style={{ position: 'absolute', left: 200, top: 240, fontFamily: sans, fontSize: 20, color: c.muted, letterSpacing: 2 }}>COLUMN MAPPING</div>
        {bar('Rule baseline', 76.5, '26 / 34', at(0, 0.3), '#8b93a1', 290)}
        {bar('Model API', 100, '34 / 34', at(1, 0.02), c.accent, 410)}
        <div style={{ position: 'absolute', left: 200, top: 580, display: 'flex', gap: 24 }}>
          {tiles.map(([n, l], i) => {
            const p = spring({ frame: frame - (at(1, 0.4) + i * 0.25) * FPS, fps, config: { damping: 20, stiffness: 110 } })
            return (
              <div key={l} style={{ width: 362, padding: '28px 28px', borderRadius: 16, opacity: p, transform: `translateY(${(1 - p) * 20}px)`,
                background: 'linear-gradient(180deg, rgba(255,255,255,0.06), rgba(255,255,255,0.02)), #161a21', border: '1px solid rgba(255,255,255,0.09)',
                boxShadow: '0 24px 50px rgba(0,0,0,0.45)' }}>
                <div style={{ fontFamily: sans, fontSize: 46, fontWeight: 600, color: c.ink, letterSpacing: -1 }}>{n}</div>
                <div style={{ fontFamily: sans, fontSize: 20, color: c.muted, marginTop: 6 }}>{l}</div>
              </div>
            )
          })}
        </div>
      </div>
      <div style={{ position: 'absolute', inset: 0, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', opacity: tag * (1 - outro) }}>
        {[st[2], st[3]].map((s, i) => {
          const p = clamp01((t - s.start + 0.1) / 0.5)
          return <div key={i} style={{ fontFamily: sans, fontSize: 76, fontWeight: 600, letterSpacing: -2, color: c.ink, opacity: p,
            transform: `translateY(${(1 - p) * 16}px)`, filter: `blur(${(1 - p) * 6}px)`, marginBottom: 12 }}>{s.text}</div>
        })}
      </div>
      <div style={{ position: 'absolute', inset: 0, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', opacity: outro }}>
        <div style={{ fontFamily: sans, fontSize: 112, fontWeight: 700, letterSpacing: -4, color: c.ink }}>Data Onboarding</div>
        <div style={{ marginTop: 28, fontFamily: mono, fontSize: 21, color: c.muted, letterSpacing: 1.5 }}>
          FastAPI · DuckDB · dbt · PydanticAI · SQLite · React
        </div>
      </div>
    </>
  )
}
