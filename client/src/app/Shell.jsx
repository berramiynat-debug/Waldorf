import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react'
import { Link, NavLink, Outlet, useLocation } from 'react-router-dom'
import { useAuth } from './AuthProvider.jsx'
import { Button, ErrorState, LoadingState, PageShell } from '../ui/index.jsx'

const DorotaPanel = lazy(() => import('../features/scent-ai/index.js').then(module => ({ default: module.DorotaPanel })))
const pairs = [
  [['/library', 'Library'], ['/discovery', 'Discovery']], [['/fabric', 'Fabric'], ['/perfume', 'Fragrance']],
  [['/forensics', 'Forensics'], ['/climate', 'Climate']], [['/wardrobe', 'Wardrobe'], ['/runway', 'Runway']],
]
const rooms = { library: 'sage', discovery: 'sage', fabric: 'park', forensics: 'navy', climate: 'navy' }

export default function Shell() {
  const location = useLocation()
  const menu = useRef(null)
  const main = useRef(null)
  const launcher = useRef(null)
  const first = useRef(true)
  const { user, logout } = useAuth()
  const [error, setError] = useState('')
  // The panel loads on first use, then stays mounted so the conversation survives closing and changing rooms.
  const [assistant, setAssistant] = useState({ open: false, loaded: false })
  useEffect(() => {
    if (menu.current) menu.current.open = false
    if (!first.current) main.current?.focus({ preventScroll: true })
    first.current = false
  }, [location.pathname])
  const closeAssistant = useCallback(({ restoreFocus = true } = {}) => {
    setAssistant(current => ({ ...current, open: false }))
    if (restoreFocus) launcher.current?.focus()
  }, [])
  const links = pairs.map(pair => <span key={pair[0][0]} className="nav-pair">
    {pair.map(([to, name]) => <NavLink key={to} to={to}>{name}</NavLink>)}</span>)
  const account = <span className="nav-account">{user
    ? <><NavLink to="/account">Account</NavLink>
      <Button variant="text" onClick={() => { setError(''); logout().catch(problem => setError(problem.message)) }}>Sign out</Button></>
    : <NavLink to="/login">Sign in</NavLink>}</span>
  return <>
    <a href="#main" className="skip">Skip to content</a>
    <header className="topbar"><div className="nav-inner">
      <Link to="/" className="wordmark" aria-label="Waldorf Maison">Waldorf</Link>
      <nav className="nav-links desktop-nav" aria-label="Rooms">{links}</nav>
      <div className="nav-tools">
        <button ref={launcher} type="button" className="dorota-launcher" aria-expanded={assistant.open} aria-controls="dorota-panel"
          onClick={() => { if (assistant.open) closeAssistant(); else setAssistant({ open: true, loaded: true }) }}>DOROTA</button>
        <div className="desktop-nav">{account}</div>
        <details ref={menu} className="mobile-nav" onKeyDown={event => {
          if (event.key !== 'Escape' || !menu.current.open) return
          menu.current.open = false
          menu.current.querySelector('summary').focus()
        }}><summary>Rooms</summary>
          <nav className="nav-links" aria-label="Rooms">{links}{account}</nav>
        </details>
      </div>
    </div></header>
    {error && <ErrorState error={error} />}
    <main ref={main} id="main" tabIndex={-1}>
      <Suspense fallback={<PageShell room={rooms[location.pathname.split('/')[1]]}><LoadingState /></PageShell>}>
        <div key={location.pathname} className="room-transition">
          <Outlet />
        </div>
      </Suspense>
    </main>
    {assistant.loaded && <Suspense fallback={null}><DorotaPanel open={assistant.open} onClose={closeAssistant} /></Suspense>}
  </>
}
