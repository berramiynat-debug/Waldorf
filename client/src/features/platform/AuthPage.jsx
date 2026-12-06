import { useState } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { api } from '../../services/apiClient.js'
import { useAuth } from '../../app/AuthProvider.jsx'
import { Button, ErrorState, Field, Panel, PageShell, RoomHeader } from '../../ui/index.jsx'

export default function AuthPage() {
  const location = useLocation()
  const registering = location.pathname === '/register'
  const title = registering ? 'Create an account' : 'Sign in'
  const [values, setValues] = useState({ email: '', password: '' })
  const [status, setStatus] = useState({ pending: false, error: null })
  const { accept } = useAuth()
  const navigate = useNavigate()
  async function submit(event) {
    event.preventDefault()
    setStatus({ pending: true, error: null })
    try {
      const session = await api('/auth/' + (registering ? 'register' : 'login'), { method: 'POST', body: values, token: null })
      accept(session)
      const from = location.state?.from
      navigate(typeof from === 'string' && /^\/(wardrobe|runway)(\?|$)/.test(from) ? from : '/wardrobe', { replace: true })
    } catch (error) {
      setStatus({ pending: false, error })
    }
  }
  return <PageShell room="rose"><RoomHeader title={title} />
    <Panel className="narrow"><form className="stack" onSubmit={submit}>
      <Field label="Email" id="email"><input id="email" type="email" autoComplete="email" required
        value={values.email} onChange={event => setValues({ ...values, email: event.target.value })} /></Field>
      <Field label="Password" id="password"><input id="password" type="password" minLength={8} maxLength={72}
        autoComplete={registering ? 'new-password' : 'current-password'} required value={values.password}
        onChange={event => setValues({ ...values, password: event.target.value })} /></Field>
      {status.error && <ErrorState error={status.error} />}
      <Button type="submit" disabled={status.pending}>{status.pending ? 'Please wait…' : title}</Button>
      <Link to={registering ? '/login' : '/register'} state={location.state}>{registering ? 'Sign in instead' : 'Create an account'}</Link>
    </form></Panel>
  </PageShell>
}
