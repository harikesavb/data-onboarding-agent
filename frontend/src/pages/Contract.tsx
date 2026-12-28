import { Code, ErrorText, Loading, PageHeader, Section } from '../components/ui'
import { api } from '../lib/api'
import { useData } from '../lib/useData'

export function ContractPage() {
  const { data, error } = useData(api.contract, [])
  return (
    <>
      <PageHeader title="Data contract" meta={data ? <><span className="mono">{data.path}</span><span>version {data.contract.version}</span></> : null} />
      <div className="max-w-[1100px] px-6 py-5">
        <ErrorText error={error} />
        {!data ? <Loading /> : <>
          <p className="mb-6 max-w-[760px] text-muted">
            The shape every account's data is cleaned into. dbt tests are generated from it, and a row that breaks it
            (missing required field, value outside the allowed list, unreadable value, duplicate key) is quarantined with the reason
            instead of being loaded. Edit the file and restart the server to change it.
          </p>
          {Object.entries(data.contract.tables).map(([name, t]) => (
            <Section key={name} title={<span className="mono">{name}</span>} aside={<>key <span className="mono">{t.key}</span> · surrogate <span className="mono">{t.key_column}</span> = source_system:{t.key}</>}>
              <table className="grid-t">
                <thead><tr><th className="w-[160px]">Field</th><th className="w-[130px]">Type</th><th className="w-[90px]">Required</th><th className="w-[260px]">Allowed values</th><th>Description</th></tr></thead>
                <tbody>
                  {Object.entries(t.fields).map(([f, s]) => (
                    <tr key={f}>
                      <td className="mono">{f}</td>
                      <td className="mono text-muted">{s.type}</td>
                      <td>{s.required ? 'yes' : <span className="text-faint">no</span>}</td>
                      <td className="mono">{s.accepted_values?.join(', ') ?? <span className="text-faint">any</span>}</td>
                      <td className="text-muted">{s.description}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </Section>
          ))}
          <Section title="Source">
            <Code>{data.text}</Code>
          </Section>
        </>}
      </div>
    </>
  )
}
