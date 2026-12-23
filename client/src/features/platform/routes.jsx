import { withAuth } from '../../app/AuthProvider.jsx'

export default [
  { path: '/', lazy: async () => ({ Component: (await import('./Maison.jsx')).default }) },
  { path: '/login', lazy: async () => ({ Component: (await import('./AuthPage.jsx')).default }) },
  { path: '/register', lazy: async () => ({ Component: (await import('./AuthPage.jsx')).default }) },
  { path: '/wardrobe', lazy: async () => ({ Component: withAuth((await import('./Wardrobe.jsx')).default) }) },
  { path: '/account', lazy: async () => ({ Component: withAuth((await import('./Account.jsx')).default) }) },
  { path: '/runway', lazy: async () => ({ Component: withAuth((await import('./Runway.jsx')).default) }) },
]
