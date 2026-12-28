import { useCurrentFrame } from 'remotion'
import type { NodeId } from '../events'
import { c, mono, sans } from '../theme'
import { Icon } from './Icons'

export const GW = 1000
export const GH = 560
const NW = 184
const NH = 92

type Side = 'l' | 'r' | 't' | 'b'

export const NODES: Record<NodeId, { x: number; y: number; title: string; sub: string; tone?: string }> = {
  duckdb: { x: 540, y: 34, title: 'DuckDB', sub: 'profiles each file' },
  llm: { x: 800, y: 34, title: 'Model API', sub: 'GPT, Claude or Google' },
  browser: { x: 16, y: 234, title: 'Browser', sub: 'React UI' },
  api: { x: 278, y: 234, title: 'API', sub: 'FastAPI' },
  worker: { x: 540, y: 234, title: 'Worker', sub: 'background jobs' },
  dbt: { x: 800, y: 234, title: 'dbt', sub: 'models, tests, checks' },
  sqlite: { x: 278, y: 434, title: 'SQLite', sub: 'accounts, mappings, runs, audit' },
  quarantine: { x: 540, y: 434, title: 'Quarantine', sub: 'rejected rows + reason', tone: c.warn },
  warehouse: { x: 800, y: 434, title: 'Warehouse', sub: 'customers, orders' },
}

export type EdgeId = 'browser-api' | 'api-sqlite' | 'sqlite-worker' | 'worker-duckdb' | 'worker-llm' | 'worker-dbt' | 'dbt-warehouse' | 'dbt-quarantine'

export const EDGES: Record<EdgeId, { a: NodeId; as: Side; b: NodeId; bs: Side; label?: string }> = {
  'browser-api': { a: 'browser', as: 'r', b: 'api', bs: 'l', label: 'HTTP · JSON' },
  'api-sqlite': { a: 'api', as: 'b', b: 'sqlite', bs: 't', label: 'read / write' },
  'sqlite-worker': { a: 'sqlite', as: 'r', b: 'worker', bs: 'l', label: 'claims runs' },
  'worker-duckdb': { a: 'worker', as: 't', b: 'duckdb', bs: 'b' },
  'worker-llm': { a: 'worker', as: 'r', b: 'llm', bs: 'b' },
  'worker-dbt': { a: 'worker', as: 'r', b: 'dbt', bs: 'l' },
  'dbt-warehouse': { a: 'dbt', as: 'b', b: 'warehouse', bs: 't', label: 'publish' },
  'dbt-quarantine': { a: 'dbt', as: 'b', b: 'quarantine', bs: 'r' },
}

function anchor(id: NodeId, side: Side, shift = 0): [number, number] {
  const n = NODES[id]
  if (side === 'l') return [n.x, n.y + NH / 2 + shift]
  if (side === 'r') return [n.x + NW, n.y + NH / 2 + shift]
  if (side === 't') return [n.x + NW / 2 + shift, n.y]
  return [n.x + NW / 2 + shift, n.y + NH]
}
const dir: Record<Side, [number, number]> = { l: [-1, 0], r: [1, 0], t: [0, -1], b: [0, 1] }

function edgeGeom(e: EdgeId) {
  const d = EDGES[e]
  const shiftA = e === 'worker-llm' ? -16 : e === 'worker-dbt' ? 16 : e === 'dbt-quarantine' ? -40 : 0
  const shiftB = e === 'sqlite-worker' ? 22 : 0
  const p0 = anchor(d.a, d.as, shiftA)
  const p3 = anchor(d.b, d.bs, shiftB)
  const k = Math.max(40, Math.hypot(p3[0] - p0[0], p3[1] - p0[1]) * 0.45)
  const p1: [number, number] = [p0[0] + dir[d.as][0] * k, p0[1] + dir[d.as][1] * k]
  const p2: [number, number] = [p3[0] + dir[d.bs][0] * k, p3[1] + dir[d.bs][1] * k]
  return { p0, p1, p2, p3 }
}

export function bezierAt(g: ReturnType<typeof edgeGeom>, t: number): [number, number] {
  const u = 1 - t
  const x = u * u * u * g.p0[0] + 3 * u * u * t * g.p1[0] + 3 * u * t * t * g.p2[0] + t * t * t * g.p3[0]
  const y = u * u * u * g.p0[1] + 3 * u * u * t * g.p1[1] + 3 * u * t * t * g.p2[1] + t * t * t * g.p3[1]
  return [x, y]
}

export function edgesBetween(nodes: NodeId[]): EdgeId[] {
  const set = new Set(nodes)
  return (Object.keys(EDGES) as EdgeId[]).filter((e) => set.has(EDGES[e].a) && set.has(EDGES[e].b))
}

export function ArchGraph({ visible, active, activeEdges, compact = false, showLabels = true }: {
  visible: Partial<Record<NodeId, number>>
  active: NodeId[]
  activeEdges: EdgeId[]
  compact?: boolean
  showLabels?: boolean
}) {
  const f = useCurrentFrame()
  const act = new Set(active)
  const actE = new Set(activeEdges)
  const vis = (id: NodeId) => visible[id] ?? 0

  return (
    <div style={{ position: 'relative', width: GW, height: GH }}>
      <svg width={GW} height={GH} style={{ position: 'absolute', inset: 0, overflow: 'visible' }}>
        <defs>
          <filter id="glow" x="-50%" y="-50%" width="200%" height="200%">
            <feGaussianBlur stdDeviation="4" result="b" />
            <feMerge><feMergeNode in="b" /><feMergeNode in="SourceGraphic" /></feMerge>
          </filter>
          <linearGradient id="edgeOn" x1="0" x2="1">
            <stop offset="0" stopColor={c.accent} stopOpacity="0.25" />
            <stop offset="1" stopColor={c.accent} stopOpacity="0.9" />
          </linearGradient>
        </defs>
        {(Object.keys(EDGES) as EdgeId[]).map((e) => {
          const d = EDGES[e]
          const o = Math.min(vis(d.a), vis(d.b))
          if (o <= 0.01) return null
          const g = edgeGeom(e)
          const path = `M${g.p0[0]},${g.p0[1]} C${g.p1[0]},${g.p1[1]} ${g.p2[0]},${g.p2[1]} ${g.p3[0]},${g.p3[1]}`
          const on = actE.has(e)
          const tone = d.b === 'quarantine' ? c.warn : c.accent
          const mid = bezierAt(g, 0.5)
          return (
            <g key={e} opacity={o}>
              <path d={path} stroke={on ? tone : 'rgba(255,255,255,0.13)'} strokeOpacity={on ? 0.55 : 1}
                strokeWidth={on ? 2 : 1.4} fill="none" strokeDasharray={on ? undefined : '4 6'} />
              {on && [0, 1, 2].map((i) => {
                const base = ((f / 38) + i / 3) % 1
                return [0, 1, 2, 3, 4, 5].map((k) => {
                  const t = base - k * 0.018
                  if (t < 0) return null
                  const [x, y] = bezierAt(g, t)
                  return <circle key={`${i}-${k}`} cx={x} cy={y} r={k === 0 ? 4 : 3.4 - k * 0.45}
                    fill={k === 0 ? '#fff' : tone} opacity={k === 0 ? 0.95 : 0.6 - k * 0.1} filter={k === 0 ? 'url(#glow)' : undefined} />
                })
              })}
              {showLabels && !compact && d.label && on && (
                <text x={mid[0]} y={mid[1] - 10} fill={c.muted} fontFamily={mono} fontSize={13} textAnchor="middle">{d.label}</text>
              )}
            </g>
          )
        })}
      </svg>
      {(Object.keys(NODES) as NodeId[]).map((id) => {
        const n = NODES[id]
        const v = vis(id)
        if (v <= 0.01) return null
        const on = act.has(id)
        const tone = n.tone ?? c.accent
        return (
          <div key={id} style={{
            position: 'absolute', left: n.x, top: n.y, width: NW, height: NH, borderRadius: 14,
            opacity: v, transform: `translateY(${(1 - v) * 24}px) scale(${0.94 + 0.06 * v})`,
            background: on
              ? `linear-gradient(180deg, rgba(91,140,255,0.16), rgba(91,140,255,0.05)), ${c.panel}`
              : `linear-gradient(180deg, rgba(255,255,255,0.055), rgba(255,255,255,0.015)), ${c.panel}`,
            border: `1px solid ${on ? tone : 'rgba(255,255,255,0.09)'}`,
            boxShadow: on
              ? `0 0 0 1px ${tone}33, 0 0 38px ${tone}40, 0 18px 40px rgba(0,0,0,0.55), inset 0 1px 0 rgba(255,255,255,0.08)`
              : '0 18px 40px rgba(0,0,0,0.5), inset 0 1px 0 rgba(255,255,255,0.06)',
            display: 'flex', alignItems: 'center', gap: compact ? 10 : 14, padding: compact ? '0 14px' : '0 16px',
          }}>
            <div style={{
              width: compact ? 40 : 46, height: compact ? 40 : 46, borderRadius: 11, flexShrink: 0,
              display: 'flex', alignItems: 'center', justifyContent: 'center',
              background: on ? `${tone}22` : 'rgba(255,255,255,0.04)', border: `1px solid ${on ? `${tone}55` : 'rgba(255,255,255,0.06)'}`,
            }}>
              <Icon id={id} size={compact ? 26 : 28} color={on ? tone : '#aab2bf'} />
            </div>
            <div style={{ minWidth: 0 }}>
              <div style={{ fontFamily: sans, fontWeight: 600, color: c.ink, fontSize: compact ? 25 : 19, letterSpacing: -0.2, whiteSpace: 'nowrap' }}>{n.title}</div>
              {!compact && <div style={{ fontFamily: sans, color: c.muted, fontSize: 13.5, marginTop: 3, lineHeight: 1.25 }}>{n.sub}</div>}
            </div>
          </div>
        )
      })}
    </div>
  )
}
