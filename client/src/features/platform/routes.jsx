import { GatedRoom } from '../../ui/index.jsx'

export default [
  { path: '/', lazy: async () => ({ Component: (await import('./Maison.jsx')).default }) },
  { path: '/login', lazy: async () => ({ Component: (await import('./AuthPage.jsx')).default }) },
  { path: '/register', lazy: async () => ({ Component: (await import('./AuthPage.jsx')).default }) },
  { path: '/wardrobe', Component: () => <GatedRoom title="Wardrobe" room="rose" /> },
  { path: '/runway', Component: () => <GatedRoom title="Runway" /> },
]
