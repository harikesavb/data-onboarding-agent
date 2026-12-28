import { Img, interpolate, spring, staticFile, useCurrentFrame, useVideoConfig } from 'remotion'
import { CHAPTERS, SHOTS, VIEW, shotsFor, type Box, type Call, type SceneT, type Shot } from '../data'
import { RUN_DONE, SPOTLIGHTS, eventFor, type EventInfo, type NodeId } from '../events'
import { FPS, c, mono, sans } from '../theme'
import { ArchGraph, GH, GW, edgesBetween } from '../components/ArchGraph'
import { BrowserWindow, CHROME_H } from '../components/BrowserWindow'
import { Chapter } from '../components/Chapter'
import { Cursor, Ripple } from '../components/Cursor'
import { EventCard } from '../components/EventCard'

export const WX = 56
export const WY = 168
export const WW = 1268
export const S = WW / VIEW.w
export const CH = VIEW.h * S
const PX = 1356
const PW = 508
const MINI = PW / GW

type Item = { shot: Shot; start: number; end: number; clickAt?: number; typeFrom?: number; typeTo?: number }

const sum = (a: number[]) => a.reduce((x, y) => x + y, 0)
const ease = (x: number) => (x < 0 ? 0 : x > 1 ? 1 : x * x * (3 - 2 * x))
const clamp01 = (x: number) => Math.max(0, Math.min(1, x))

export function schedule(shots: Shot[], D: number): Item[] {
  let fixed: number[] = shots.map((s) => (s.kind === "click" ? 1.3 : s.kind === "type" ? 1.7 : 0))
  const weights = shots.map((s) => (s.kind === 'frame' ? 1 : s.kind === 'view' ? (SPOTLIGHTS[s.label]?.length ? 7 : 3) : 0))
  const W = sum(weights)
  const minRest = W > 0 ? D * 0.35 : 0
  let F = sum(fixed)
  if (F > D - minRest) {
    const k = (D - minRest) / F
    fixed = fixed.map((x) => (x ? Math.max(0.75, x * k) : 0))
    F = sum(fixed)
  }
  if (W === 0 && F < D) fixed = fixed.map((x) => (x * D) / F)
  const rest = Math.max(0, D - sum(fixed))
  let at = 0
  return shots.map((shot, i) => {
    const dur = fixed[i] + (W ? (weights[i] / W) * rest : 0)
    const it: Item = { shot, start: at, end: at + dur }
    if (shot.kind === 'click') it.clickAt = Math.max(at + 0.45, at + dur - 0.3)
    if (shot.kind === 'type') { it.typeFrom = at + 0.6; it.typeTo = at + dur - 0.25 }
    at += dur
    return it
  })
}

const center = (b: Box) => ({ x: b.x + b.width * 0.5, y: b.y + b.height * 0.56 })

/** Where the pointer was left at the end of the previous scenes. */
function startPoint(sceneId: string) {
  let p = { x: VIEW.w * 0.62, y: VIEW.h * 0.55 }
  for (const s of SHOTS) {
    if (s.scene === sceneId) break
    if (s.click) p = center(s.click)
  }
  return p
}

const approveShots = SHOTS.filter((s) => s.label.startsWith('Approve ') && s.label !== 'Approve v2')

type Ev = { start: number; info: EventInfo; calls: Call[] }

export function AppScene({ scene }: { scene: SceneT }) {
  const frame = useCurrentFrame()
  const { fps } = useVideoConfig()
  const t = frame / FPS
  const D = scene.dur / FPS
  const items = schedule(shotsFor(scene.id), D)
  if (!items.length) return null
  const idx = Math.max(0, items.findIndex((it) => t >= it.start && t < it.end) === -1 ? items.length - 1 : items.findIndex((it) => t >= it.start && t < it.end))
  const cur = items[idx]
  const prev = idx > 0 ? items[idx - 1] : null

  // --- pointer moves
  const moves: { ta: number; tb: number; to: { x: number; y: number } }[] = []
  for (const it of items) {
    if (!it.shot.click) continue
    const tb = it.clickAt !== undefined ? it.clickAt - 0.1 : (it.typeFrom ?? it.start) - 0.05
    moves.push({ ta: Math.max(it.start + 0.05, tb - 0.72), tb, to: center(it.shot.click) })
  }
  const posAt = (time: number) => {
    let p = startPoint(scene.id)
    for (const m of moves) {
      if (time >= m.tb) { p = m.to; continue }
      if (time > m.ta) {
        const k = ease((time - m.ta) / (m.tb - m.ta))
        const dx = m.to.x - p.x, dy = m.to.y - p.y
        const arc = Math.sin(k * Math.PI) * Math.min(60, Math.hypot(dx, dy) * 0.12)
        const len = Math.hypot(dx, dy) || 1
        return { x: p.x + dx * k - (dy / len) * arc, y: p.y + dy * k + (dx / len) * arc }
      }
      break
    }
    return p
  }
  const pos = posAt(t)
  const ppos = posAt(t - 1 / FPS)
  const clickTimes = items.flatMap((it) => (it.clickAt !== undefined ? [it.clickAt] : it.typeFrom !== undefined ? [it.typeFrom - 0.05] : []))
  const lastClick = clickTimes.filter((x) => x <= t + 0.05).pop()
  const pressed = lastClick !== undefined ? clamp01(1 - Math.abs(t - lastClick) / 0.09) : 0
  const ripple = lastClick !== undefined ? (t - lastClick) / 0.5 : 0
  const clickPoint = lastClick !== undefined ? posAt(lastClick + 0.2) : pos

  // --- camera
  const desired = (time: number) => {
    const it = items.find((x) => time >= x.start && time < x.end) ?? items[items.length - 1]
    const p = (time - it.start) / (it.end - it.start)
    const def = { z: 1, x: VIEW.w / 2, y: VIEW.h / 2 }
    if (it.shot.kind === 'type' && it.shot.click) return { z: 1.32, ...center(it.shot.click) }
    if (it.shot.kind === 'click' && it.shot.click && it.clickAt !== undefined && time > it.clickAt - 0.8 && it.end - it.start > 1.05)
      return { z: 1.1, ...center(it.shot.click) }
    const spots = SPOTLIGHTS[it.shot.label] ?? []
    const sp = spots.filter((s) => p >= s.at && p <= (s.until ?? 1)).pop()
    if (sp) return { z: 1.16, x: sp.box.x + sp.box.width / 2, y: sp.box.y + sp.box.height / 2 }
    return def
  }
  let z = 0, fx = 0, fy = 0
  const N = 16
  for (let k = 0; k < N; k++) {
    const d = desired(Math.max(0, t - k / FPS))
    z += d.z / N; fx += d.x / N; fy += d.y / N
  }
  const hw = VIEW.w / (2 * z), hh = VIEW.h / (2 * z)
  fx = Math.min(Math.max(fx, hw), VIEW.w - hw)
  fy = Math.min(Math.max(fy, hh), VIEW.h - hh)
  const layer = `translate(${WW / 2 - fx * z * S}px, ${CH / 2 - fy * z * S}px) scale(${z})`

  // --- events
  const evs: Ev[] = []
  for (const it of items) {
    if (it.clickAt === undefined) continue
    const ai = approveShots.indexOf(it.shot)
    const info = eventFor(it.shot, ai, approveShots.length)
    if (info) evs.push({ start: it.clickAt, info, calls: it.shot.api })
  }
  const done = RUN_DONE[scene.id]
  if (done) {
    const it = items.find((x) => x.shot.kind === 'frame' && /warning|succeeded/.test(x.shot.label))
    if (it) evs.push({ start: it.start, info: done, calls: [] })
  }
  evs.sort((a, b) => a.start - b.start)
  const ei = evs.map((e, i) => (t >= e.start ? i : -1)).filter((i) => i >= 0).pop()
  const curEv = ei !== undefined ? evs[ei] : null
  const prevEv = ei !== undefined && ei > 0 ? evs[ei - 1] : null
  const curLife = curEv ? ((evs[ei! + 1]?.start ?? D) - curEv.start) * FPS : 0

  // --- elapsed badge for live frames
  let badge: string | null = null
  if (cur.shot.kind === 'frame') {
    let first = idx
    while (first > 0 && items[first - 1].shot.kind === 'frame') first--
    const startT = items[first > 0 ? first - 1 : first].shot.t
    const k = clamp01((t - cur.start) / (cur.end - cur.start))
    const next = items[idx + 1]?.shot.t ?? cur.shot.t
    const el = cur.shot.t - startT + (next - cur.shot.t) * k
    badge = `${Math.floor(el / 60)}:${String(Math.floor(el % 60)).padStart(2, '0')}`
  }

  const enter = spring({ frame, fps, config: { damping: 200 }, durationInFrames: 22 })
  const ch = CHAPTERS[scene.id]
  const curIn = clamp01((t - cur.start) * FPS / 5)
  const typed = cur.shot.kind === 'type' && cur.typeFrom !== undefined
    ? (cur.shot.text ?? '').slice(0, Math.round((cur.shot.text ?? '').length * clamp01((t - cur.typeFrom) / ((cur.typeTo ?? cur.end) - cur.typeFrom))))
    : null
  const spots = (SPOTLIGHTS[cur.shot.label] ?? []).map((s) => {
    const p = (t - cur.start) / (cur.end - cur.start)
    const o = Math.min(clamp01((p - s.at) * 12), clamp01(((s.until ?? 1.2) - p) * 12))
    return { ...s, o }
  }).filter((s) => s.o > 0)

  const activeNodes: NodeId[] = curEv?.info.nodes ?? []
  const allVisible = Object.fromEntries((['browser', 'api', 'sqlite', 'worker', 'duckdb', 'llm', 'dbt', 'warehouse', 'quarantine'] as NodeId[]).map((n) => [n, enter]))

  return (
    <>
      {ch && <Chapter n={ch.n} title={ch.title} />}
      <div style={{ position: 'absolute', left: WX, top: WY, perspective: 2200 }}>
        <div style={{
          position: 'relative', transform: `rotateY(${(1 - enter) * -5}deg) translateZ(${(1 - enter) * -60}px)`, transformOrigin: '30% 50%',
          opacity: 0.4 + 0.6 * enter,
        }}>
          <BrowserWindow width={WW} height={CH} url={cur.shot.url}>
            <div style={{ position: 'absolute', left: 0, top: 0, width: VIEW.w * S, height: CH, transform: layer, transformOrigin: '0 0' }}>
              {prev && <Img src={staticFile(prev.shot.file)} style={{ position: 'absolute', width: VIEW.w * S, height: CH }} />}
              <Img src={staticFile(cur.shot.file)} style={{ position: 'absolute', width: VIEW.w * S, height: CH, opacity: prev ? curIn : 1 }} />
              {typed !== null && cur.shot.click && (
                <div style={{
                  position: 'absolute', left: cur.shot.click.x * S + 1.5, top: cur.shot.click.y * S + 1.5,
                  width: cur.shot.click.width * S - 3, height: cur.shot.click.height * S - 3, background: '#fff',
                  display: 'flex', alignItems: 'center', paddingLeft: 7 * S, fontFamily: '"Segoe UI", sans-serif', fontSize: 13 * S, color: '#1b1f24',
                  boxShadow: `0 0 0 ${1.5 * S}px #2c5bd4`, borderRadius: 2,
                }}>
                  {typed}<span style={{ width: 1, height: 15 * S, background: '#1b1f24', marginLeft: 1, opacity: Math.floor(frame / 8) % 2 ? 0 : 1 }} />
                </div>
              )}
              {spots.map((s, i) => (
                <div key={i}>
                  <div style={{
                    position: 'absolute', left: s.box.x * S - 4, top: s.box.y * S - 4, width: s.box.width * S + 8, height: s.box.height * S + 8,
                    borderRadius: 8, border: `2px solid rgba(91,140,255,${s.o})`, boxShadow: `0 0 0 3000px rgba(10,12,18,${0.38 * s.o}), 0 0 30px rgba(91,140,255,${0.35 * s.o})`,
                  }} />
                  <div style={{
                    position: 'absolute', left: s.box.x * S, top: s.box.y * S + s.box.height * S + 10, opacity: s.o,
                    transform: `translateY(${(1 - s.o) * 8}px)`, background: '#141821', color: '#f1f3f6', fontFamily: sans, fontSize: 15,
                    padding: '6px 11px', borderRadius: 7, boxShadow: '0 8px 20px rgba(0,0,0,0.35)', whiteSpace: 'nowrap',
                  }}>{s.tag}</div>
                </div>
              ))}
              <Ripple x={clickPoint.x * S} y={clickPoint.y * S} p={ripple} />
              <Cursor x={pos.x * S} y={pos.y * S} px={ppos.x * S} py={ppos.y * S} pressed={pressed} />
            </div>
          </BrowserWindow>
          {badge && (
            <div style={{ position: 'absolute', right: 16, top: 9, display: 'flex', alignItems: 'center', gap: 8, padding: '3px 10px',
              borderRadius: 6, background: 'rgba(0,0,0,0.55)', fontFamily: mono, fontSize: 13, color: '#e8ebf0' }}>
              <span style={{ width: 7, height: 7, borderRadius: 4, background: c.bad, opacity: Math.floor(frame / 15) % 2 ? 0.4 : 1 }} />
              LIVE {badge} <span style={{ color: c.muted }}>sped up</span>
            </div>
          )}
        </div>
      </div>

      {/* right panel */}
      <div style={{ position: 'absolute', left: PX, top: WY, width: PW, height: CH + CHROME_H - GH * MINI - 26, opacity: enter }}>
        {prevEv && curEv && (t - curEv.start) * FPS < 12 && (
          <EventCard info={prevEv.info} calls={prevEv.calls} age={999} life={999} leaving={clamp01((t - curEv.start) * FPS / 10)} />
        )}
        {curEv && <EventCard info={curEv.info} calls={curEv.calls} age={(t - curEv.start) * FPS} life={curLife} leaving={0} />}
        {!curEv && (
          <div style={{ position: 'absolute', inset: 0, borderRadius: 16, border: '1px dashed rgba(255,255,255,0.08)', display: 'flex',
            alignItems: 'center', justifyContent: 'center', fontFamily: mono, fontSize: 14, color: c.faint, letterSpacing: 1 }}>
            WAITING FOR A CLICK
          </div>
        )}
      </div>
      <div style={{ position: 'absolute', left: PX, top: WY + CH + CHROME_H - GH * MINI, width: PW, height: GH * MINI, opacity: enter }}>
        <div style={{ transform: `scale(${MINI})`, transformOrigin: '0 0' }}>
          <ArchGraph visible={allVisible} active={activeNodes} activeEdges={edgesBetween(activeNodes)} compact />
        </div>
      </div>
    </>
  )
}

export const fade = (frame: number, dur: number) =>
  interpolate(frame, [0, 8, dur - 4, dur], [0, 1, 1, 1], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' })
