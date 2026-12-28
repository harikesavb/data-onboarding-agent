import manifest from '../public/voice/manifest.json'
import capture from '../public/capture/capture.json'
import runFirst from '../public/capture/run_first.json'
import runNext from '../public/capture/run_next.json'
import { FPS } from './theme'

export type Box = { x: number; y: number; width: number; height: number }
export type Call = { method: string; path: string; status: number; t: number }
export type Kind = 'click' | 'type' | 'view' | 'frame'
export type Shot = {
  file: string; scene: string; label: string; kind: Kind; click: Box | null; api: Call[]
  text?: string; t: number; url: string
}
export type Sentence = { text: string; start: number; end: number }
export type VoiceScene = { id: string; file: string; seconds: number; sentences: Sentence[] }

export const VIEW = { w: capture.viewport[0] as number, h: capture.viewport[1] as number }
export const ACCOUNT = capture.account as string
export const RUN_FIRST = runFirst as any
export const RUN_NEXT = runNext as any

// Screens that belong to a different scene than the click that produced them.
const MOVE: Record<string, { scene?: string; kind?: Kind; drop?: boolean }> = {
  '034_': { scene: 's08_result', kind: 'view' },    // Output tab result
  '050_': { scene: 's10_quarantine', kind: 'view' }, // audit log page
  '051_': { drop: true },                            // evals page: the close scene is animated
}

export const SHOTS: Shot[] = (capture.shots as any[]).flatMap((s) => {
  const key = Object.keys(MOVE).find((k) => s.file.includes(k))
  const m = key ? MOVE[key] : undefined
  if (m?.drop) return []
  const shot: Shot = { ...s, scene: m?.scene ?? s.scene, kind: (m?.kind ?? s.kind) as Kind }
  if (m?.kind === 'view') { shot.click = null; shot.api = [] }
  return [shot]
})

export const shotsFor = (scene: string) => SHOTS.filter((s) => s.scene === scene)

export const VOICE: VoiceScene[] = (manifest as any).scenes
export const voice = (id: string) => VOICE.find((v) => v.id === id)!

export const INTRO_S = 3.2
export const OUTRO_S = 5.0
const PAD_S = 0.7

export type SceneT = { id: string; from: number; dur: number; voice?: VoiceScene }

export const TIMELINE: SceneT[] = (() => {
  const out: SceneT[] = []
  let at = 0
  out.push({ id: 'intro', from: 0, dur: Math.round(INTRO_S * FPS) })
  at += out[0].dur
  for (const v of VOICE) {
    const extra = v.id === 's11_close' ? OUTRO_S : PAD_S
    const dur = Math.round((v.seconds + extra) * FPS)
    out.push({ id: v.id, from: at, dur, voice: v })
    at += dur
  }
  return out
})()

export const TOTAL = TIMELINE.reduce((n, s) => n + s.dur, 0)

export const CHAPTERS: Record<string, { n: string; title: string }> = {
  s01b_solve: { n: '01', title: 'How it solves it' },
  s02_arch: { n: '02', title: 'How it is built' },
  s03_account: { n: '03', title: 'New account' },
  s04_upload: { n: '04', title: 'First export' },
  s05_review: { n: '05', title: 'Review' },
  s06_approve: { n: '06', title: 'Approve' },
  s07_build: { n: '07', title: 'Build' },
  s08_result: { n: '08', title: 'Result' },
  s09_drift: { n: '09', title: 'Next month' },
  s10_quarantine: { n: '10', title: 'Quarantine' },
  s11_close: { n: '11', title: 'Results' },
}

/** Sentence index active at time t (seconds into the scene), or -1. */
export function sentenceAt(v: VoiceScene, t: number): number {
  let idx = -1
  v.sentences.forEach((s, i) => { if (t >= s.start - 0.05) idx = i })
  return idx
}
