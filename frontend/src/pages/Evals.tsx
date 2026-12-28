import { Empty, ErrorText, Loading, PageHeader, Section } from '../components/ui'
import { api } from '../lib/api'
import { modelLabel } from '../lib/format'
import { useData } from '../lib/useData'

function yes(v: unknown) {
  return v === true ? <span className="text-[#1a7f37]">yes</span> : v === false ? <span className="text-[#b42318]">no</span> : <span className="text-faint">—</span>
}

function fmtMeasured(m?: string) {
  return m ? `${m.slice(0, 4)}-${m.slice(4, 6)}-${m.slice(6, 8)} ${m.slice(9, 11)}:${m.slice(11, 13)}` : '—'
}

export function EvalsPage() {
  const { data, error } = useData(api.evals, [])
  const mapping = data?.mapping
  const pipeline = data?.pipeline
  return (
    <>
      <PageHeader title="Evals" meta={<span>Made-up test set: 4 source systems, 34 columns, 900 rows, hand-written answer key</span>} />
      <div className="max-w-[1100px] px-6 py-5">
        <ErrorText error={error} />
        {!data ? <Loading /> : <>
          <Section title="Column mapping accuracy" aside="Latest result per mapper">
            {!mapping ? <Empty>Run <span className="mono">uv run python evals/run_mapping_eval.py</span></Empty> : (
              <table className="grid-t">
                <thead><tr><th>Mapper</th><th className="num">Correct</th><th className="num">Accuracy</th><th className="num">Seconds</th><th>Wrong columns</th><th>Measured</th></tr></thead>
                <tbody>
                  {(mapping.results as any[]).map((r) => (
                    <tr key={r.mapper}>
                      <td>{modelLabel(r.model ?? (Object.values(r.files ?? {}) as any[]).find((f) => f.model)?.model ?? r.mapper)}</td>
                      <td className="num">{r.correct} / {r.total}</td>
                      <td className="num">{(r.column_accuracy * 100).toFixed(1)}%</td>
                      <td className="num">{r.seconds != null ? r.seconds.toFixed(1) : '—'}</td>
                      <td className="mono text-muted">{Object.values(r.files ?? {}).flatMap((f: any) => f.columns.filter((x: any) => !x.correct).map((x: any) => x.column)).join(', ') || '—'}</td>
                      <td className="mono text-muted">{fmtMeasured(r.measured)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </Section>
          <Section title="End to end" aside="Latest result per mode. Each mode also replays next month's POS file.">
            {!pipeline ? <Empty>Run <span className="mono">uv run python evals/run_pipeline_eval.py</span></Empty> : (
              <table className="grid-t">
                <thead><tr><th>Mode</th><th>Run</th><th className="num">Attempts</th><th className="num">Tests</th><th className="num">Loaded</th><th className="num">Quarantined</th><th>Totals exact</th><th>Correct</th><th>Next-month drift</th><th>Measured</th></tr></thead>
                <tbody>
                  {(pipeline.results as any[]).map((r) => (
                    <tr key={r.mode}>
                      <td className="mono">{r.mode}</td>
                      <td>{r.status ?? (r.build_ok ? 'succeeded' : 'failed')}<div className="max-w-[320px] text-[12px] text-muted">{r.reason}</div></td>
                      <td className="num">{r.attempts ?? '—'}</td>
                      <td className="num">{r.dbt_tests}</td>
                      <td className="num">{r.rows_loaded ?? '—'}</td>
                      <td className="num">{r.rows_rejected ?? '—'}</td>
                      <td>{yes(r.totals_correct)}</td>
                      <td>{yes(r.end_to_end_correct)}</td>
                      <td>{r.drift?.ran ? yes(r.drift.correct) : <span className="text-faint">not run</span>}</td>
                      <td className="mono text-muted">{fmtMeasured(r.measured)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </Section>
        </>}
      </div>
    </>
  )
}
