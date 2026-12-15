import { withAuth } from '../../app/AuthProvider.jsx'

export default [
  { path: '/climate', lazy: async () => ({ Component: withAuth((await import('./ClimateCouturePage.jsx')).default) }) },
  { path: '/climate/travel', lazy: async () => ({ Component: withAuth((await import('./TravelCapsulePage.jsx')).default) }) },
]
