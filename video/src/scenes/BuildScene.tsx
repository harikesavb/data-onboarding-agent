import { Img, interpolate, spring, staticFile, useCurrentFrame, useVideoConfig } from 'remotion'
import { RUN_FIRST, shotsFor, type SceneT } from '../data'
import { FPS, c, mono, sans } from '../theme'
import { BrowserWindow } from '../components/BrowserWindow'
import { Chapter } from '../components/Chapter'
import { Icon } from '../components/Icons'
import { CH, S, WW, WX, WY } from './AppScene'

const clamp01 = (x: number) => Math.max(0, Math.min(1, x))
const sec = (name: string, n = 0) => (RUN_FIRST.report.steps as any[]).filter((s) => s.name === name)[n]?.seconds ?? 0
const fmt = (s: number) => (s >= 1 ? `${s.toFixed(1)}s` : `${Math.round(s * 1000)}ms`)

type Stage = { id: string; title: string; icon: any; detail: string; time?: string }
const STAGES: Stage[] = [
  { id: 'load', title: 'Load', icon: 'duckdb', detail: '4 files → raw schema', time: fmt(sec('load')) },
  { id: 'plan', title: 'Cleaning rules', icon: 'llm', detail: 'written by the model API', time: fmt(sec('plan')) },
  { id: 'models', title: 'dbt models', icon: 'code', detail: 'generated from rules' },
  { id: 'safety', title: 'Safety check', icon: 'shield', detail: 'sqlglot', time: fmt(sec('safety')) },
  { id: 'build', title: 'dbt build', icon: 'dbt', detail: '12 tests', time: fmt(sec('dbt build')) },
  { id: 'checks', title: 'Row checks', icon: 'check', detail: 'every row accounted for', time: fmt(sec('checks')) },
  { id: 'publish', title: 'Publish', icon: 'warehouse', detail: 'upsert by key' },
]
// Values the first attempt could not read, and the rules the repair produced (from the real run).
const ISSUES0 = (RUN_FIRST.report.attempts[0]?.issues ?? []) as any[]
const UNREADABLE = ISSUES0.filter((i) => i.kind === 'parse_failure').reduce((n, i) => n + i.count, 0)
const REPAIRED: string[][] = ISSUES0.filter((i) => i.kind === 'parse_failure').map((i) => {
  const tr = (RUN_FIRST.report.plans[i.source]?.transforms ?? []).find((x: any) => x.field === i.field) ?? {}
  return [`${i.source}.${i.field}`, tr.source_column ?? '', `"${i.examples[0]}"`, `${tr.kind ?? 'parse_date'}`, tr.date_format ?? '']
})
const SX = 92
const GAP = 248
const SW = 218
const SY = 300

const SQL = [
  `CAST(try_strptime(nullif(trim("Txn Date"), ''), '%d/%m/%Y') AS TIMESTAMP) AS order_date,`,
  `try_cast(try_cast(replace(replace(replace(nullif(trim("Amt (INR)"), ''),`,
  `    '₹', ''), ' ', ''), ',', '') AS DOUBLE) AS DECIMAL(18,2)) AS amount,`,
  `try_cast('INR' AS VARCHAR) AS currency,`,
  `CASE lower(nullif(trim("Sts"), '')) WHEN 'paid' THEN 'paid'`,
  `  WHEN 'rfnd' THEN 'refunded' WHEN 'pend' THEN 'pending' ... END AS status,`,
  `nullif(concat_ws('; ', CASE WHEN amount IS NULL ... THEN 'amount: missing' END,`,
  `  ...), '') AS _reject_reason`,
]

export function BuildScene({ scene }: { scene: SceneT }) {
  const frame = useCurrentFrame()
  const { fps } = useVideoConfig()
  const t = frame / FPS
  const v = scene.voice!
  const st = v.sentences
  const sAt = (i: number, k = 0) => st[i].start + (st[i].end - st[i].start) * k
  const D = scene.dur / FPS

  // When each stage lights up (first pass), then the repair pass.
  const on1: Record<string, number> = {
    load: sAt(1, 0.05), plan: sAt(1, 0.3), models: sAt(2, 0.0), safety: sAt(2, 0.45), build: sAt(2, 0.78), checks: sAt(3, 0.1),
  }
  const repairAt = sAt(5, 0.2)
  const pass2 = sAt(5, 0.55)
  const on2: Record<string, number> = { plan: repairAt + 0.5, models: pass2, safety: pass2 + 0.35, build: pass2 + 0.7, checks: pass2 + 1.15 }
  const publishAt = Math.min(D - 1.6, sAt(5, 1) + 0.2)

  const state = (id: string): 'idle' | 'active' | 'done' | 'warn' => {
    if (id === 'publish') return t >= publishAt + 0.6 ? 'done' : t >= publishAt ? 'active' : 'idle'
    const a2 = on2[id]
    if (a2 !== undefined && t >= a2) return t < a2 + 0.45 ? 'active' : 'done'
    const a1 = on1[id]
    if (a1 === undefined || t < a1) return 'idle'
    if (id === 'checks' && t >= sAt(4, 0.6) && t < (on2.checks ?? 1e9)) return 'warn'
    const order = ['load', 'plan', 'models', 'safety', 'build', 'checks']
    const next = order[order.indexOf(id) + 1]
    const nextT = next ? on1[next] : sAt(3, 0.9)
    return t < nextT ? 'active' : 'done'
  }

  const enter = spring({ frame, fps, config: { damping: 200 }, durationInFrames: 24 })
  const bg = shotsFor('s07_build')
  const bgShot = bg[Math.min(bg.length - 1, Math.floor(clamp01(t / D) * bg.length))]
  const attempt = t >= repairAt ? 2 : 1

  // Detail panel below the track.
  const panel = t < sAt(2, 0) ? 'menu' : t < sAt(3, 0) ? 'sql' : t < sAt(5, 0) ? 'rows' : t < publishAt + 0.3 ? 'repair' : 'done'
  const panelIn = (start: number) => spring({ frame: frame - start * FPS, fps, config: { damping: 22, stiffness: 120 } })
  const panelStart = { menu: sAt(1, 0.3), sql: sAt(2, 0), rows: sAt(3, 0), repair: sAt(5, 0), done: publishAt + 0.3 }[panel]
  const pin = panelIn(panelStart)

  // Repair arc from checks back to cleaning rules.
  const ax = SX + 5 * GAP + SW / 2, bx = SX + 1 * GAP + SW / 2, ay = SY - 6
  const arcP = clamp01((t - repairAt) / 0.9)
  const arcVis = t >= sAt(5, 0) && t < pass2 + 1.4
  const arcPath = `M${ax},${ay} C${ax},${ay - 150} ${bx},${ay - 150} ${bx},${ay}`
  const bez = (k: number) => {
    const u = 1 - k
    const x = u * u * u * ax + 3 * u * u * k * ax + 3 * u * k * k * bx + k * k * k * bx
    const y = u * u * u * ay + 3 * u * u * k * (ay - 150) + 3 * u * k * k * (ay - 150) + k * k * k * ay
    return [x, y]
  }

  return (
    <>
      <Chapter n="07" title="Build" />
      {/* the real run page, pushed back */}
      <div style={{ position: 'absolute', left: WX + 160, top: WY + 40, opacity: 0.12 * enter, filter: 'blur(6px)',
        transform: 'scale(0.86)', transformOrigin: '50% 0' }}>
        <BrowserWindow width={WW} height={CH} url={bgShot.url}>
          <Img src={staticFile(bgShot.file)} style={{ width: WW, height: CH }} />
        </BrowserWindow>
      </div>

      <div style={{ position: 'absolute', left: 64, top: 128, fontFamily: mono, fontSize: 16, color: c.muted, opacity: enter }}>
        worker · run #{RUN_FIRST.id} · attempt <span style={{ color: attempt === 2 ? c.warn : c.ink }}>{attempt}</span>
      </div>

      {/* track */}
      <div style={{ position: 'absolute', inset: 0, perspective: 1800 }}>
        <div style={{ position: 'absolute', inset: 0, transform: `rotateX(${10 - 4 * enter}deg) translateY(${(1 - enter) * 30}px)`, transformOrigin: '50% 40%' }}>
          <svg width={1920} height={1080} style={{ position: 'absolute', inset: 0 }}>
            <defs>
              <filter id="g2" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="4" /></filter>
            </defs>
            {STAGES.slice(0, -1).map((s, i) => {
              const x1 = SX + i * GAP + SW, x2 = SX + (i + 1) * GAP, y = SY + 60
              const lit = state(STAGES[i + 1].id) !== 'idle'
              return (
                <g key={s.id}>
                  <line x1={x1} y1={y} x2={x2} y2={y} stroke={lit ? c.accent : 'rgba(255,255,255,0.12)'} strokeWidth={lit ? 2 : 1.4} strokeDasharray={lit ? undefined : '4 6'} />
                  {lit && [0, 1].map((k) => {
                    const p = ((frame / 26) + k / 2) % 1
                    return <circle key={k} cx={x1 + (x2 - x1) * p} cy={y} r={3.6} fill="#fff" opacity={0.9} />
                  })}
                </g>
              )
            })}
            {arcVis && (
              <g>
                <path d={arcPath} stroke={c.warn} strokeOpacity={0.7} strokeWidth={2} fill="none" strokeDasharray="6 6" strokeDashoffset={-frame} />
                {arcP > 0 && arcP < 1 && (() => { const [x, y] = bez(arcP); return <><circle cx={x} cy={y} r={9} fill={c.warn} filter="url(#g2)" /><circle cx={x} cy={y} r={5} fill="#fff" /></> })()}
                <text x={(ax + bx) / 2} y={ay - 128} fill={c.warn} fontFamily={mono} fontSize={16} textAnchor="middle">
                  repair: values + examples back to the model
                </text>
              </g>
            )}
          </svg>
          {STAGES.map((s, i) => {
            const stt = state(s.id)
            const appear = clamp01((t - (on1[s.id] ?? publishAt) + 0.5) * 3) * 0.6 + 0.4 * enter
            const col = stt === 'done' ? c.ok : stt === 'warn' ? c.warn : stt === 'active' ? c.accent : 'rgba(255,255,255,0.1)'
            const glow = stt === 'active' ? 0.5 + 0.3 * Math.sin(frame / 4) : stt === 'warn' ? 0.5 : 0
            return (
              <div key={s.id} style={{
                position: 'absolute', left: SX + i * GAP, top: SY, width: SW, height: 120, borderRadius: 16, opacity: Math.min(1, appear),
                background: `linear-gradient(180deg, rgba(255,255,255,${stt === 'idle' ? 0.04 : 0.08}), rgba(255,255,255,0.015)), ${c.panel}`,
                border: `1px solid ${col}`, boxShadow: `0 0 40px rgba(91,140,255,${glow * 0.5}), 0 24px 50px rgba(0,0,0,0.55), inset 0 1px 0 rgba(255,255,255,0.07)`,
                padding: '16px 16px', display: 'flex', flexDirection: 'column', gap: 8,
              }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                  <Icon id={s.icon} size={26} color={stt === 'idle' ? '#7d8594' : col} />
                  <span style={{ fontFamily: sans, fontSize: 20, fontWeight: 600, color: c.ink }}>{s.title}</span>
                </div>
                <div style={{ fontFamily: sans, fontSize: 15, color: c.muted }}>
                  {s.id === 'publish' && stt === 'done' ? 'customers 200 · orders 700' : s.detail}
                </div>
                <div style={{ fontFamily: mono, fontSize: 14, color: stt === 'idle' ? c.faint : col, marginTop: 'auto' }}>
                  {stt === 'active' ? 'running…' : stt === 'warn' ? `${UNREADABLE} values unreadable` : stt === 'done' ? (s.time ? `done · ${s.time}` : 'done') : 'waiting'}
                </div>
              </div>
            )
          })}
        </div>
      </div>

      {/* detail panels */}
      <div style={{ position: 'absolute', left: 92, top: 520, width: 1736, height: 400, opacity: pin, transform: `translateY(${(1 - pin) * 24}px)` }}>
        {panel === 'menu' && (
          <Glass>
            <Label>Cleaning-rule menu · the model picks, code writes the SQL</Label>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 14, marginTop: 20 }}>
              {['parse_date  format', 'parse_timestamp  format', 'parse_number  separators, divisor', 'split_name  part', 'map_values  value map', 'phone  country code', 'constant  allowed value'].map((r, i) => {
                const p = clamp01((t - panelStart - 0.25 - i * 0.28) * 4)
                const [name, arg] = r.split('  ')
                return (
                  <div key={r} style={{ opacity: p, transform: `translateY(${(1 - p) * 10}px)`, padding: '12px 16px', borderRadius: 10,
                    background: 'rgba(91,140,255,0.08)', border: '1px solid rgba(91,140,255,0.25)', fontFamily: mono, fontSize: 19, color: c.ink }}>
                    {name} <span style={{ color: c.muted, fontSize: 15 }}>{arg}</span>
                  </div>
                )
              })}
            </div>
            <div style={{ marginTop: 26, fontFamily: mono, fontSize: 18, color: '#c9d1dd', lineHeight: 1.6 }}>
              <span style={{ color: c.muted }}>pos_export.amount  </span>
              {'{ kind: "parse_number", source: "Amt (INR)", strip: "₹ ", thousands: "," }'}
            </div>
          </Glass>
        )}
        {panel === 'sql' && (
          <div style={{ display: 'flex', gap: 24, height: '100%' }}>
            <Glass style={{ flex: 1 }}>
              <Label>models/stg_pos_export.sql · generated</Label>
              <div style={{ marginTop: 14, fontFamily: mono, fontSize: 16.5, lineHeight: 1.62, color: '#d4dae3', whiteSpace: 'pre' }}>
                {SQL.map((line, i) => {
                  const p = clamp01((t - panelStart - i * 0.32) * 3)
                  return <div key={i} style={{ opacity: p }}>{hl(line)}</div>
                })}
              </div>
            </Glass>
            <Glass style={{ width: 470 }}>
              <Label>Safety check before dbt runs</Label>
              {['Exactly one SELECT', 'Only known source tables', 'No file, network or system functions', 'Parses cleanly (sqlglot)'].map((r, i) => {
                const p = clamp01((t - sAt(2, 0.45) - i * 0.3) * 4)
                return (
                  <div key={r} style={{ display: 'flex', alignItems: 'center', gap: 12, marginTop: 18, opacity: 0.25 + 0.75 * p, fontFamily: sans, fontSize: 20, color: c.ink }}>
                    <Icon id="check" size={24} color={p > 0.5 ? c.ok : c.faint} />{r}
                  </div>
                )
              })}
            </Glass>
          </div>
        )}
        {panel === 'rows' && (
          <div style={{ display: 'flex', gap: 24, height: '100%' }}>
            <Glass style={{ flex: 1 }}>
              <Label>Reconciliation · attempt 1</Label>
              <div style={{ display: 'flex', alignItems: 'flex-end', gap: 30, marginTop: 40 }}>
                <Count label="rows in" n={900} p={clamp01((t - sAt(4, 0)) / 1.2)} />
                <Op>=</Op>
                <Count label="loaded" n={900} p={clamp01((t - sAt(4, 0.3)) / 1.2)} color={c.ok} />
                <Op>+</Op>
                <Count label="quarantined" n={0} p={clamp01((t - sAt(4, 0.6)) / 0.6)} color={c.warn} />
              </div>
            </Glass>
            <Glass style={{ width: 700, opacity: clamp01((t - sAt(4, 0.55)) * 3), borderColor: 'rgba(240,180,76,0.35)' }}>
              <Label color={c.warn}>Values that came out empty</Label>
              {(RUN_FIRST.report.attempts[0].issues as any[]).map((is) => (
                <div key={is.source} style={{ marginTop: 22, fontFamily: sans, fontSize: 21, color: c.ink }}>
                  <span style={{ fontFamily: mono, color: c.warn }}>{is.count}</span> × {is.field} <span style={{ color: c.muted }}>from {is.source}</span>
                  <div style={{ fontFamily: mono, fontSize: 16, color: c.muted, marginTop: 6 }}>e.g. {is.examples.slice(0, 2).join('  ·  ')}</div>
                </div>
              ))}
            </Glass>
          </div>
        )}
        {panel === 'repair' && (
          <div style={{ display: 'flex', gap: 24, height: '100%' }}>
            <Glass style={{ flex: 1, borderColor: 'rgba(240,180,76,0.3)' }}>
              <Label color={c.warn}>Sent back to the model with examples · new rules</Label>
              {REPAIRED.map(([f, col, ex, kind, fmtS], i) => {
                const p = clamp01((t - repairAt - 0.4 - i * 0.4) * 3)
                return (
                  <div key={f} style={{ marginTop: 26, opacity: p, fontFamily: mono, fontSize: 19, color: c.ink }}>
                    <span style={{ color: c.muted }}>{f}</span>  {col} {ex}  →  {kind} <span style={{ color: c.ok }}>{fmtS}</span>
                  </div>
                )
              })}
            </Glass>
            <Glass style={{ width: 560, opacity: clamp01((t - on2.checks) * 3) }}>
              <Label color={c.ok}>Attempt 2</Label>
              <div style={{ marginTop: 26, fontFamily: sans, fontSize: 24, color: c.ink }}>0 unreadable values</div>
              <div style={{ marginTop: 12, fontFamily: sans, fontSize: 24, color: c.ink }}>12 / 12 tests pass</div>
            </Glass>
          </div>
        )}
        {panel === 'done' && (
          <Glass style={{ display: 'flex', alignItems: 'center', gap: 28 }}>
            <Icon id="check" size={58} color={c.ok} />
            <div>
              <div style={{ fontFamily: sans, fontSize: 40, fontWeight: 600, color: c.ink, letterSpacing: -0.6 }}>900 rows published</div>
              <div style={{ fontFamily: sans, fontSize: 22, color: c.muted, marginTop: 8 }}>customers 200 · orders 700 · quarantine 0 · 2 attempts</div>
            </div>
          </Glass>
        )}
      </div>
    </>
  )
}

function hl(line: string) {
  const parts = line.split(/('(?:[^']*)'|\b(?:CAST|AS|try_cast|try_strptime|nullif|trim|replace|CASE|WHEN|THEN|END|lower|concat_ws|IS|NULL|DOUBLE|DECIMAL|TIMESTAMP|VARCHAR)\b)/g)
  return parts.map((p, i) => {
    if (/^'/.test(p)) return <span key={i} style={{ color: '#e5b567' }}>{p}</span>
    if (/^(CAST|AS|CASE|WHEN|THEN|END|IS|NULL)$/.test(p)) return <span key={i} style={{ color: '#7aa2ff' }}>{p}</span>
    if (/^(DOUBLE|DECIMAL|TIMESTAMP|VARCHAR)$/.test(p)) return <span key={i} style={{ color: '#56c8b3' }}>{p}</span>
    if (/^(try_cast|try_strptime|nullif|trim|replace|lower|concat_ws)$/.test(p)) return <span key={i} style={{ color: '#c792ea' }}>{p}</span>
    return <span key={i}>{p}</span>
  })
}

function Glass({ children, style }: { children: any; style?: any }) {
  return (
    <div style={{
      height: '100%', boxSizing: 'border-box', borderRadius: 18, padding: '24px 28px',
      background: 'linear-gradient(180deg, rgba(255,255,255,0.06), rgba(255,255,255,0.02)), rgba(18,21,28,0.94)',
      border: '1px solid rgba(255,255,255,0.09)', boxShadow: '0 30px 60px rgba(0,0,0,0.45), inset 0 1px 0 rgba(255,255,255,0.06)', ...style,
    }}>{children}</div>
  )
}
function Label({ children, color }: { children: any; color?: string }) {
  return <div style={{ fontFamily: mono, fontSize: 15, letterSpacing: 1.2, color: color ?? c.muted, textTransform: 'uppercase' }}>{children}</div>
}
function Op({ children }: { children: any }) {
  return <div style={{ fontFamily: sans, fontSize: 64, color: c.faint, paddingBottom: 30 }}>{children}</div>
}
function Count({ label, n, p, color }: { label: string; n: number; p: number; color?: string }) {
  return (
    <div style={{ opacity: 0.2 + 0.8 * Math.min(1, p * 3) }}>
      <div style={{ fontFamily: sans, fontSize: 96, fontWeight: 600, color: color ?? c.ink, letterSpacing: -2, fontVariantNumeric: 'tabular-nums' }}>
        {Math.round(n * interpolate(p, [0, 1], [0, 1], { extrapolateRight: 'clamp' }))}
      </div>
      <div style={{ fontFamily: mono, fontSize: 16, color: c.muted, letterSpacing: 1 }}>{label}</div>
    </div>
  )
}
