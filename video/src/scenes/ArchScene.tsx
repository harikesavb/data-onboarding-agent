import { spring, useCurrentFrame, useVideoConfig } from 'remotion'
import type { SceneT } from '../data'
import type { NodeId } from '../events'
import { FPS } from '../theme'
import { ArchGraph, GW, type EdgeId } from '../components/ArchGraph'
import { Chapter } from '../components/Chapter'

const SCALE = 1.42

export function ArchScene({ scene }: { scene: SceneT }) {
  const frame = useCurrentFrame()
  const { fps } = useVideoConfig()
  const t = frame / FPS
  const st = scene.voice!.sentences
  const at = (i: number, k = 0) => st[i].start + (st[i].end - st[i].start) * k

  const reveal: [NodeId, number][] = [
    ['browser', at(1, 0.05)], ['api', at(1, 0.4)], ['sqlite', at(2, 0.1)], ['worker', at(3, 0.1)],
    ['duckdb', at(4, 0.08)], ['llm', at(4, 0.25)], ['dbt', at(4, 0.55)], ['warehouse', at(4, 0.85)], ['quarantine', at(5, 0.1)],
  ]
  const visible = Object.fromEntries(reveal.map(([id, when]) => [id, spring({ frame: frame - when * FPS, fps, config: { damping: 18, stiffness: 90 } })]))

  const beats: [number, NodeId[], EdgeId[]][] = [
    [at(1, 0.4), ['browser', 'api'], ['browser-api']],
    [at(2, 0.1), ['api', 'sqlite'], ['api-sqlite']],
    [at(3, 0.1), ['sqlite', 'worker'], ['sqlite-worker']],
    [at(4, 0.08), ['worker', 'duckdb'], ['worker-duckdb']],
    [at(4, 0.25), ['worker', 'llm'], ['worker-llm']],
    [at(4, 0.55), ['worker', 'dbt'], ['worker-dbt']],
    [at(4, 0.85), ['dbt', 'warehouse'], ['dbt-warehouse']],
    [at(5, 0.1), ['dbt', 'quarantine'], ['dbt-quarantine']],
    [st[5].end + 0.2, ['browser', 'api', 'sqlite', 'worker', 'duckdb', 'llm', 'dbt', 'warehouse', 'quarantine'],
      ['browser-api', 'api-sqlite', 'sqlite-worker', 'worker-duckdb', 'worker-llm', 'worker-dbt', 'dbt-warehouse', 'dbt-quarantine']],
  ]
  const beat = beats.filter((b) => t >= b[0]).pop()
  const tilt = 24 - Math.min(1, t / 8) * 12
  return (
    <>
      <Chapter n="02" title="How it is built" />
      <div style={{ position: 'absolute', inset: 0, perspective: 2000 }}>
        <div style={{
          position: 'absolute', left: (1920 - GW * SCALE) / 2, top: 150,
          transform: `rotateX(${tilt}deg) rotateZ(${-2 + t * 0.06}deg) scale(${SCALE})`, transformOrigin: '50% 30%',
        }}>
          <div style={{ transformOrigin: '0 0' }}>
            <ArchGraph visible={visible} active={beat?.[1] ?? []} activeEdges={beat?.[2] ?? []} />
          </div>
        </div>
      </div>
    </>
  )
}
