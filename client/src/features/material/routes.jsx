import { lazy, Suspense } from 'react'
import { LoadingState } from '../../ui/index.jsx'

const Studio = lazy(() => import('./Studio.jsx'))

function FabricRoom() {
  return <Suspense fallback={<LoadingState>Opening Fabric Lab…</LoadingState>}><Studio /></Suspense>
}

export default [{ path: '/fabric', Component: FabricRoom }]
