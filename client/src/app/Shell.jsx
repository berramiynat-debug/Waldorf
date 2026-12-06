import { lazy, Suspense, useEffect, useRef, useState } from 'react'
import { Link, NavLink, Outlet, useLocation } from 'react-router-dom'
import { motion, useReducedMotion } from 'motion/react'
import { useAuth } from './AuthProvider.jsx'
import { Button, ErrorState, LoadingState } from '../ui/index.jsx'

const DorotaPanel = lazy(() => import('../features/scent-ai/index.js').then(module => ({ default: module.DorotaPanel })))
const rooms = [['/library', 'Library'], ['/fabric', 'Fabric'], ['/discovery', 'Discovery'], ['/perfume', 'Fragrance'],
  ['/forensics', 'Forensics'], ['/climate', 'Climate'], ['/wardrobe', 'Wardrobe'], ['/runway', 'Runway']]

export default function Shell() {
  const location = useLocation()
  const main = useRef(null)
  const menu = useRef(null)
  const first = useRef(true)
  const reduced = useReducedMotion()
  const { user, logout } = useAuth()
  const [error, setError] = useState('')
  useEffect(() => {
    if (menu.current) menu.current.open = false
    if (!first.current) main.current?.focus({ preventScroll: true })
    first.current = false
  }, [location.pathname])
  const links = rooms.map(([to, name]) => <NavLink key={to} to={to}>{name}</NavLink>)
  const account = user
    ? <Button variant="quiet" onClick={() => { setError(''); logout().catch(problem => setError(problem.message)) }}>Sign out</Button>
    : <NavLink to="/login">Sign in</NavLink>
  return <>
    <a href="#main" className="skip">Skip to content</a>
    <header className="topbar"><div className="nav-inner">
      <Link to="/" className="wordmark" aria-label="Waldorf Maison">WALDORF</Link>
      <nav className="nav-links desktop-nav" aria-label="Rooms">{links}{account}</nav>
      <details ref={menu} className="mobile-nav"><summary>Rooms & account</summary>
        <nav className="nav-links" aria-label="Rooms">{links}{account}</nav>
      </details>
    </div></header>
    {error && <ErrorState error={error} />}
    <main ref={main} id="main" tabIndex={-1}>
      <Suspense fallback={<LoadingState />}>
        <motion.div key={location.pathname} initial={reduced ? false : { opacity: .72 }}
          animate={{ opacity: 1 }} transition={{ duration: reduced ? 0 : .45, ease: [.22, 1, .36, 1] }}>
          <Outlet />
        </motion.div>
      </Suspense>
    </main>
    <Suspense fallback={null}><DorotaPanel /></Suspense>
  </>
}
