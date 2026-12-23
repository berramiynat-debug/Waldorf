import { createContext, useContext, useEffect, useState } from 'react'
import { Navigate, useLocation } from 'react-router-dom'
import { api, readSession, writeSession } from '../services/apiClient.js'
import { ErrorState, LoadingState, PageShell } from '../ui/index.jsx'

const AuthContext = createContext(null)
function restoreSession() {
  const session = readSession()
  return session && Date.parse(session.expiresAt) > Date.now() ? session : null
}

export function AuthProvider({ children }) {
  const [session, setSession] = useState(restoreSession)
  const [verified, setVerified] = useState(false)
  const [error, setError] = useState('')
  const [attempt, setAttempt] = useState(0)
  useEffect(() => {
    if (!session || verified) return
    const controller = new AbortController()
    api('/auth/me', { token: session.token, signal: controller.signal }).then(user => {
      if (controller.signal.aborted) return
      setSession({ ...session, user })
      setVerified(true)
    }).catch(problem => {
      if (controller.signal.aborted) return
      if (problem.status === 401) {
        writeSession(null)
        setSession(null)
      } else setError(problem.message)
    })
    return () => controller.abort()
  }, [session, verified, attempt])

  useEffect(() => {
    if (!session) return
    const timer = setTimeout(() => {
      writeSession(null)
      setSession(null)
      setVerified(false)
    }, Math.max(0, Date.parse(session.expiresAt) - Date.now()))
    return () => clearTimeout(timer)
  }, [session])

  function accept(value) {
    writeSession(value)
    setSession(value)
    setVerified(true)
    setError('')
  }
  async function logout() {
    try {
      await api('/auth/logout', { method: 'POST', token: session?.token })
    } catch (problem) {
      if (problem.status !== 401) throw problem
    }
    writeSession(null)
    setSession(null)
    setVerified(false)
    setError('')
  }
  function retry() {
    setError('')
    setAttempt(value => value + 1)
  }
  const value = { user: verified ? session?.user : null, expiresAt: session?.expiresAt, pending: Boolean(session && !verified && !error),
    error, retry, accept, logout }
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}

export const useAuth = () => useContext(AuthContext)

export function withAuth(Component, room) {
  return function ProtectedPage(props) {
    const auth = useAuth()
    const location = useLocation()
    if (auth.pending) return <PageShell room={room}><LoadingState>Verifying your session…</LoadingState></PageShell>
    if (auth.error) return <PageShell room={room}><ErrorState error={auth.error} onRetry={auth.retry} /></PageShell>
    if (!auth.user) return <Navigate to="/login" state={{ from: location.pathname + location.search }} replace />
    return <Component {...props} />
  }
}
