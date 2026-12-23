import { useState } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { api } from '../../services/apiClient.js'
import { useAuth } from '../../app/AuthProvider.jsx'
import { returnPath } from '../../app/returnPath.js'
import { Button, ErrorState, Field, PageShell } from '../../ui/index.jsx'
import { FlatCloth } from '../material/ClothCanvas.jsx'
import { houseCloth } from './houseCloth.js'
import './entrance.css'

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
      navigate(returnPath(location.state?.from), { replace: true })
    } catch (error) {
      setStatus({ pending: false, error })
    }
  }
  return <PageShell room="bordeaux" className="auth">
    <div className="auth-cloth"><FlatCloth spec={houseCloth} repeat={620} thread={5} folds /></div>
    <form className="stack auth-form" onSubmit={submit}>
      <h1>{title}</h1>
      <p>{registering ? 'An account keeps your designs, their revisions and your looks.' : 'Open your designs, looks and saved plans.'}</p>
      <Field label="Email" id="email"><input id="email" type="email" autoComplete="email" required
        value={values.email} onChange={event => setValues({ ...values, email: event.target.value })} /></Field>
      <Field label="Password" id="password"><input id="password" type="password" minLength={8} maxLength={72}
        autoComplete={registering ? 'new-password' : 'current-password'} required value={values.password}
        onChange={event => setValues({ ...values, password: event.target.value })} /></Field>
      {status.error && <ErrorState error={status.error} />}
      <div className="actions"><Button type="submit" disabled={status.pending}>{status.pending ? 'Please wait…' : title}</Button>
      <Link className="button button-text" to={registering ? '/login' : '/register'} state={location.state}>{registering ? 'Sign in instead' : 'Create an account'}</Link></div>
    </form>
  </PageShell>
}
