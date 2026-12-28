import { interpolate, spring, useCurrentFrame, useVideoConfig } from 'remotion'
import type { SceneT } from '../data'
import { FPS, c, mono, sans } from '../theme'
import { Chapter } from '../components/Chapter'
import { Icon } from '../components/Icons'

const clamp01 = (x: number) => Math.max(0, Math.min(1, x))

// Each problem from the opening, paired with what the tool does about it.
const ROWS: { problem: string; fix: string; detail: string; icon: 'check' | 'code' | 'shield' | 'repair' }[] = [
  { problem: 'Every column mapped by hand', fix: 'The model proposes, a person approves',
    detail: 'nothing loads until a reviewer approves the mapping', icon: 'check' },
  { problem: 'Cleaning code rewritten per customer', fix: 'Rules from a fixed menu',
    detail: 'the model picks a rule, tested code writes the SQL', icon: 'code' },
  { problem: 'Bad rows break the load, or vanish', fix: 'Every row accounted for',
    detail: 'rows in = rows loaded + rows quarantined, with a reason', icon: 'shield' },
  { problem: 'Breaks when a vendor renames a column', fix: 'Drift detected automatically',
    detail: 'only the changed columns go back for review', icon: 'repair' },
]

export function SolveScene({ scene }: { scene: SceneT }) {
  const frame = useCurrentFrame()
  const { fps } = useVideoConfig()
  const t = frame / FPS
  const st = scene.voice!.sentences
  const start = (i: number) => st[Math.min(i, st.length - 1)].start

  const head = spring({ frame: frame - 6, fps, config: { damping: 200 } })
  const TOP = 236, ROW_H = 146, GAP = 26

  return (
    <>
      <Chapter n="01" title="How it solves it" />
      <div style={{ position: 'absolute', left: 150, top: 176, width: 1620, display: 'flex', fontFamily: sans, fontSize: 17,
        letterSpacing: 2.4, color: c.muted, opacity: head }}>
        <span style={{ width: 690 }}>THE PROBLEM TODAY</span>
        <span style={{ width: 150 }} />
        <span>WHAT THE TOOL DOES</span>
      </div>
      {ROWS.map((r, i) => {
        const y = TOP + i * (ROW_H + GAP)
        const appear = spring({ frame: frame - (0.25 + i * 0.18) * FPS, fps, config: { damping: 200 } })
        const fixAt = start(i + 1)
        const fix = spring({ frame: frame - fixAt * FPS, fps, config: { damping: 22, stiffness: 120 } })
        const active = t >= fixAt && (i === ROWS.length - 1 || t < start(i + 2))
        const strike = interpolate(fix, [0, 1], [0, 1])
        const arrow = clamp01((t - fixAt) / 0.45)
        return (
          <div key={i} style={{ position: 'absolute', left: 150, top: y, width: 1620, height: ROW_H }}>
            {/* problem */}
            <div style={{ position: 'absolute', left: 0, top: 0, width: 690, height: ROW_H, borderRadius: 16, opacity: appear * (1 - 0.45 * strike),
              transform: `translateX(${(1 - appear) * -24}px)`, display: 'flex', alignItems: 'center', gap: 22, padding: '0 30px', boxSizing: 'border-box',
              background: 'linear-gradient(180deg, rgba(255,255,255,0.035), rgba(255,255,255,0.01)), #14171d', border: '1px solid rgba(255,255,255,0.07)' }}>
              <div style={{ width: 46, height: 46, borderRadius: 12, flex: 'none', display: 'grid', placeItems: 'center',
                background: 'rgba(240,106,106,0.10)', border: '1px solid rgba(240,106,106,0.28)' }}>
                <svg width="22" height="22" viewBox="0 0 22 22"><path d="M6 6l10 10M16 6L6 16" stroke={c.bad} strokeWidth="1.8" strokeLinecap="round" /></svg>
              </div>
              <div style={{ position: 'relative', fontFamily: sans, fontSize: 29, color: c.ink, letterSpacing: -0.3 }}>
                {r.problem}
                <span style={{ position: 'absolute', left: 0, top: '54%', height: 2, width: `${strike * 100}%`, background: 'rgba(240,106,106,0.7)' }} />
              </div>
            </div>
            {/* arrow */}
            <svg style={{ position: 'absolute', left: 706, top: ROW_H / 2 - 14, opacity: appear }} width="118" height="28" viewBox="0 0 118 28">
              <path d="M4 14H104" stroke={c.lineStrong} strokeWidth="2" strokeDasharray="4 6" />
              <path d={`M4 14H${4 + 100 * arrow}`} stroke={c.accent} strokeWidth="2.4" style={{ filter: `drop-shadow(0 0 6px ${c.accent})` }} />
              <path d="M98 7l9 7-9 7" fill="none" stroke={arrow > 0.9 ? c.accent : c.lineStrong} strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
            {/* fix */}
            <div style={{ position: 'absolute', left: 840, top: 0, width: 780, height: ROW_H, borderRadius: 16, opacity: fix,
              transform: `translateX(${(1 - fix) * 40}px) scale(${active ? 1.015 : 1})`, transformOrigin: 'left center',
              display: 'flex', alignItems: 'center', gap: 24, padding: '0 32px', boxSizing: 'border-box',
              background: active ? 'linear-gradient(180deg, rgba(91,140,255,0.13), rgba(91,140,255,0.04)), #161b26'
                : 'linear-gradient(180deg, rgba(255,255,255,0.06), rgba(255,255,255,0.02)), #161a21',
              border: `1px solid ${active ? 'rgba(91,140,255,0.55)' : 'rgba(255,255,255,0.10)'}`,
              boxShadow: active ? '0 0 0 1px rgba(91,140,255,0.15), 0 26px 60px rgba(0,0,0,0.5), 0 0 50px rgba(91,140,255,0.16)' : '0 20px 44px rgba(0,0,0,0.42)' }}>
              <div style={{ width: 56, height: 56, borderRadius: 14, flex: 'none', display: 'grid', placeItems: 'center',
                background: 'rgba(62,207,142,0.10)', border: '1px solid rgba(62,207,142,0.32)' }}>
                <Icon id={r.icon} size={30} color={c.ok} />
              </div>
              <div>
                <div style={{ fontFamily: sans, fontSize: 31, fontWeight: 600, color: c.ink, letterSpacing: -0.5 }}>{r.fix}</div>
                <div style={{ fontFamily: mono, fontSize: 18, color: c.muted, marginTop: 8 }}>{r.detail}</div>
              </div>
            </div>
          </div>
        )
      })}
    </>
  )
}
