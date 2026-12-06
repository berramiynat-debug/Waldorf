import { createBrowserRouter, Link, useRouteError } from 'react-router-dom'
import Shell from './Shell.jsx'
import { ErrorState, PageShell, RoomHeader } from '../ui/index.jsx'
import platform from '../features/platform/routes.jsx'
import material from '../features/material/routes.jsx'
import discovery from '../features/discovery/routes.jsx'
import scent from '../features/scent-ai/routes.jsx'
import forensics from '../features/forensics/routes.jsx'
import climate from '../features/climate/routes.jsx'

function RouteError() {
  const error = useRouteError()
  return <PageShell><RoomHeader title="Room unavailable" /><ErrorState
    error={error?.status === 404 ? 'This room could not be found.' : 'The room could not load.'} />
    <Link to="/">Return to the Maison</Link>
  </PageShell>
}

export const router = createBrowserRouter([
  { element: <Shell />, errorElement: <RouteError />, children: [...platform, ...material, ...discovery, ...scent, ...forensics, ...climate] },
])
