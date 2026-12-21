import './discovery.css'
export default [
  { path: '/library', lazy: async () => ({ Component: (await import('./Library.jsx')).default }) },
  { path: '/discovery', lazy: async () => ({ Component: (await import('./Discovery.jsx')).default }) },
]
