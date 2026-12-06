import { GatedRoom } from '../../ui/index.jsx'

export default [
  { path: '/library', Component: () => <GatedRoom title="Textile Library" room="sage" /> },
  { path: '/discovery', Component: () => <GatedRoom title="Fashion Discovery" room="navy" /> },
]
