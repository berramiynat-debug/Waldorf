import { lazy } from 'react'

const PerfumeryPage = lazy(() => import('./PerfumeryPage.jsx'))

export default [
  { path: '/perfume', Component: PerfumeryPage },
]
