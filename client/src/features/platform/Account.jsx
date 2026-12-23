import { Link } from 'react-router-dom'
import { useAuth } from '../../app/AuthProvider.jsx'
import { useApiResource } from '../../services/useApiResource.js'
import { Button, PageShell, RoomHeader } from '../../ui/index.jsx'
import { formatInstant } from '../climate/format.js'
import './platform.css'

const roles = { user: 'Member', admin: 'Administrator' }
const kept = [
  ['Fabrics', '/designs?kind=fabric', '/wardrobe', 'Wardrobe'],
  ['Fragrances', '/designs?kind=fragrance', '/wardrobe', 'Wardrobe'],
  ['Looks', '/looks', '/wardrobe', 'Wardrobe'],
  ['Collections', '/collections', '/runway', 'Runway'],
  ['Inspections', '/inspections', '/forensics', 'Forensics'],
  ['Travel plans', '/climate/plans', '/climate/travel', 'Travel Capsule'],
]

/** One saved kind and how many of it the account holds. Each row loads and fails on its own. */
function Kept({ name, path, to, room }) {
  const { meta, error, loading, reload } = useApiResource(path + (path.includes('?') ? '&' : '?') + 'limit=1')
  return <tr><th scope="row">{name}</th>
    <td className="account-count">{loading ? <span role="status">Loading…</span> :
      error ? <Button variant="text" onClick={reload} aria-label={'Count ' + name.toLowerCase() + ' again'}>Retry</Button> : meta?.total}</td>
    <td><Link to={to}>{room}</Link></td></tr>
}

export default function Account() {
  const { user, expiresAt } = useAuth()
  return <PageShell>
    <RoomHeader title="Your account" description="Who is signed in here, and what this account keeps." />
    <div className="account">
      <section aria-labelledby="account-details" className="stack">
        <h2 id="account-details">Details</h2>
        <dl className="account-details">
          <div><dt>Email</dt><dd>{user.email}</dd></div>
          <div><dt>Role</dt><dd>{roles[user.role]}</dd></div>
          <div><dt>Signed in until</dt><dd>{formatInstant(expiresAt)}</dd></div>
        </dl>
      </section>
      <section aria-labelledby="account-kept" className="stack">
        <h2 id="account-kept">Saved work</h2>
        <table><thead><tr><th scope="col">Kind</th><th scope="col">Saved</th><th scope="col">Open in</th></tr></thead>
          <tbody>{kept.map(([name, path, to, room]) => <Kept key={name} {...{ name, path, to, room }} />)}</tbody></table>
      </section>
    </div>
  </PageShell>
}
