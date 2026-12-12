import { lazy, Suspense } from 'react'
import { LoadingState } from '../../ui/index.jsx'

const Loomtrace = lazy(() => import('./Loomtrace.jsx'))

function ForensicsRoom() {
  return <Suspense fallback={<LoadingState>Opening Loomtrace…</LoadingState>}><Loomtrace /></Suspense>
}

export default [{ path: '/forensics', Component: ForensicsRoom }]
