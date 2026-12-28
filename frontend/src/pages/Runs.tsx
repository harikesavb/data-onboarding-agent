import { ErrorText, Loading, PageHeader } from '../components/ui'
import { ACTIVE, api } from '../lib/api'
import { useData } from '../lib/useData'
import { RunsTable } from './Account'

export function RunsPage() {
  const { data, error } = useData(() => api.runs(), [], (d) => d.some((r) => ACTIVE.includes(r.status)), 2500)
  const active = data?.filter((r) => ACTIVE.includes(r.status)).length ?? 0
  const review = data?.filter((r) => r.status === 'needs_review').length ?? 0
  return (
    <>
      <PageHeader title="Runs" meta={data ? <>
        <span>{data.length} runs</span>
        {active > 0 && <span>{active} in progress</span>}
        {review > 0 && <span className="text-[#b54708]">{review} waiting for review</span>}
      </> : null} />
      <div className="px-6 py-4">
        <ErrorText error={error} />
        {!data ? <Loading /> : <RunsTable runs={data} showAccount />}
      </div>
    </>
  )
}
