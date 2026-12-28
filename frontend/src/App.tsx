import { Layout } from './components/Layout'
import { AccountPage } from './pages/Account'
import { AccountsPage } from './pages/Accounts'
import { ContractPage } from './pages/Contract'
import { EvalsPage } from './pages/Evals'
import { MappingPage } from './pages/Mapping'
import { RunPage } from './pages/Run'
import { RunsPage } from './pages/Runs'
import { SettingsPage } from './pages/Settings'
import { useRoute } from './lib/router'

export default function App() {
  const path = useRoute()
  const [top, a, b, c, d] = path

  let section = top || 'accounts'
  let page
  if (top === 'runs' && a) page = <RunPage id={Number(a)} />
  else if (top === 'runs') page = <RunsPage />
  else if (top === 'contract') page = <ContractPage />
  else if (top === 'evals') page = <EvalsPage />
  else if (top === 'settings') page = <SettingsPage />
  else if (top === 'accounts' && a && b === 'sources' && c)
    page = <MappingPage slug={a} source={c} versionId={d === undefined ? undefined : Number(d)} />
  else if (top === 'accounts' && a) page = <AccountPage slug={a} tab={b} />
  else { section = 'accounts'; page = <AccountsPage /> }

  return <Layout section={section}>{page}</Layout>
}
