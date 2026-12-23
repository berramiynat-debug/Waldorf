import { useEffect, useRef, useState } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { api } from '../../services/apiClient.js'
import { useAuth } from '../../app/AuthProvider.jsx'
import { useWorkspace } from '../../app/WorkspaceProvider.jsx'
import { Button, ErrorState, Field } from '../../ui/index.jsx'
import './scent-ai.css'

function safeReference(reference) {
  if (!reference) return null
  if (typeof reference === 'string') {
    if (!reference.startsWith('/') || reference.startsWith('//') || reference.includes('\\')) return null
    return { path: reference, label: reference }
  }
  const path = reference.path ?? reference.to ?? reference.href
  if (typeof path !== 'string' || !path.startsWith('/') || path.startsWith('//') || path.includes('\\')) return null
  const label = reference.label ?? reference.title ?? reference.name ?? reference.text ?? path
  return { path, label: String(label) }
}

function normalizeReferences(references) {
  if (!Array.isArray(references)) return []
  return references.map(safeReference).filter(Boolean)
}

function normalizeResponse(data) {
  const payload = data && typeof data === 'object' ? data : {}
  const reply = payload.reply ?? payload.message ?? payload.answer ?? payload.text ?? payload.content ?? ''
  const pendingProposal = payload.pendingProposal ?? payload.proposal ?? null
  const references = normalizeReferences(payload.references ?? payload.links ?? [])
  return {
    reply: typeof reply === 'string' ? reply : String(reply ?? ''),
    references,
    pendingProposal,
    mode: payload.mode ?? null,
  }
}

function draftSummary(fragranceDraft, fabricDraft) {
  const parts = []
  if (fragranceDraft) {
    const total = (fragranceDraft.top?.length ?? 0) + (fragranceDraft.heart?.length ?? 0) + (fragranceDraft.base?.length ?? 0)
    if (total > 0) {
      parts.push('Fragrance draft: ' + total + (total === 1 ? ' note' : ' notes') + ' (' +
        (fragranceDraft.top?.length ?? 0) + ' top / ' + (fragranceDraft.heart?.length ?? 0) + ' heart / ' +
        (fragranceDraft.base?.length ?? 0) + ' base) · ' + (fragranceDraft.bottleStyle || 'Flacon Classique'))
    }
  }
  if (fabricDraft) {
    const fibers = Array.isArray(fabricDraft.composition) ? fabricDraft.composition.length : 0
    parts.push('Fabric draft: ' + fibers + ' fiber' + (fibers === 1 ? '' : 's') + ' · ' + (fabricDraft.structure || 'structure'))
  }
  return parts
}

function proposalIdOf(proposal) {
  if (!proposal) return ''
  if (typeof proposal === 'string') return proposal
  return String(proposal.id ?? proposal.proposalId ?? proposal._id ?? proposal.token ?? '')
}

function proposalSummary(proposal) {
  if (!proposal) return ''
  if (typeof proposal === 'string') return proposal
  for (const key of ['summary', 'description', 'title', 'label', 'action', 'kind']) {
    const value = proposal[key]
    if (typeof value === 'string' && value.trim()) return value
  }
  return 'A proposed action is waiting for your confirmation.'
}

export default function DorotaPanel() {
  const location = useLocation()
  const { user } = useAuth()
  const { fragranceDraft, fabricDraft } = useWorkspace()
  const [open, setOpen] = useState(false)
  const [messages, setMessages] = useState([])
  const [input, setInput] = useState('')
  const [mode, setMode] = useState('ai')
  const [status, setStatus] = useState('idle')
  const [notice, setNotice] = useState('')
  const [errorState, setErrorState] = useState(null)
  const [pendingProposal, setPendingProposal] = useState(null)
  const [proposalState, setProposalState] = useState({ pending: false, error: null, notice: '' })
  const launcherRef = useRef(null)
  const panelRef = useRef(null)
  const messagesWrapRef = useRef(null)
  const abortRef = useRef(null)
  const sequenceRef = useRef(0)
  const conversationRef = useRef(null)

  function nextId() {
    sequenceRef.current += 1
    return 'dorota-msg-' + sequenceRef.current
  }

  useEffect(() => {
    if (!open) return undefined
    function handleKeyDown(event) {
      if (event.key === 'Escape') {
        event.preventDefault()
        setOpen(false)
        launcherRef.current?.focus()
      }
    }
    document.addEventListener('keydown', handleKeyDown)
    panelRef.current?.focus({ preventScroll: true })
    return () => document.removeEventListener('keydown', handleKeyDown)
  }, [open])

  useEffect(() => {
    const wrap = messagesWrapRef.current
    if (wrap) wrap.scrollTop = wrap.scrollHeight
  }, [messages, status])

  useEffect(() => () => {
    abortRef.current?.abort()
  }, [])

  function closeDrawer() {
    setOpen(false)
    launcherRef.current?.focus()
  }

  async function requestDorota(query, selectedMode, signal) {
    const modeValue = selectedMode === 'deterministic' ? 'deterministic' : 'ai'
    const shared = { message: query, mode: modeValue,
      ...(conversationRef.current && { conversationId: conversationRef.current }) }
    const attempts = [
      {
        ...shared,
        route: location.pathname,
        context: {
          route: location.pathname,
          fragranceDraft: fragranceDraft ?? null,
          fabricDraft: fabricDraft ?? null,
        },
      },
      { ...shared, route: location.pathname },
      shared,
    ]
    let lastError = null
    for (let index = 0; index < attempts.length; index += 1) {
      try {
        return await api('/dorota', { method: 'POST', body: attempts[index], signal })
      } catch (error) {
        if (signal.aborted) throw error
        if ((error.status === 400 || error.status === 422) && index < attempts.length - 1) {
          lastError = error
          continue
        }
        throw error
      }
    }
    throw lastError
  }

  async function sendMessage(explicitText = null, modeOverride = null) {
    const query = (explicitText ?? input).trim()
    if (!query || status === 'loading') return
    const selectedMode = modeOverride ?? mode
    if (modeOverride) setMode(modeOverride)
    discardInFlight()
    const controller = new AbortController()
    abortRef.current = controller
    setStatus('loading')
    setErrorState(null)
    setNotice('')
    setProposalState({ pending: false, error: null, notice: '' })
    if (explicitText === null) setInput('')
    setMessages(previous => [...previous, { id: nextId(), sender: 'user', text: query, references: [] }])
    try {
      const data = await requestDorota(query, selectedMode, controller.signal)
      if (controller.signal.aborted) return
      conversationRef.current = typeof data?.conversationId === 'string' ? data.conversationId : null
      const normalized = normalizeResponse(data)
      const text = normalized.reply || 'DOROTA returned no text response.'
      setMessages(previous => [...previous, {
        id: nextId(), sender: 'assistant', text, references: normalized.references,
      }])
      if (normalized.pendingProposal) {
        setPendingProposal(normalized.pendingProposal)
        setProposalState({ pending: false, error: null, notice: '' })
      }
    } catch (error) {
      if (controller.signal.aborted || error?.name === 'AbortError') {
        setNotice('Request cancelled.')
        if (explicitText === null) setInput(previous => previous || query)
      } else {
        setErrorState({
          code: error?.code || 'REQUEST_FAILED',
          message: error?.message || 'The request failed.',
          status: error?.status ?? 0,
          query,
        })
      }
    } finally {
      if (abortRef.current === controller) {
        abortRef.current = null
        setStatus('idle')
      }
    }
  }

  function discardInFlight() {
    if (abortRef.current) {
      abortRef.current.abort()
      abortRef.current = null
    }
  }

  function cancelRequest() {
    if (abortRef.current) abortRef.current.abort()
  }

  function clearConversation() {
    discardInFlight()
    conversationRef.current = null
    setStatus('idle')
    setMessages([])
    setInput('')
    setErrorState(null)
    setPendingProposal(null)
    setNotice('')
    setProposalState({ pending: false, error: null, notice: '' })
  }

  function retryDeterministic(query) {
    sendMessage(query, 'deterministic')
  }

  async function resolveProposal(endpoint) {
    if (!pendingProposal || proposalState.pending) return
    const id = proposalIdOf(pendingProposal)
    setProposalState({ pending: true, error: null, notice: '' })
    try {
      let response
      try {
        response = await api(endpoint, { method: 'POST', body: { proposalId: id } })
      } catch (error) {
        if (error?.status === 400 || error?.status === 422) {
          response = await api(endpoint, { method: 'POST', body: { id } })
        } else throw error
      }
      const normalized = normalizeResponse(response)
      const fallback = endpoint.endsWith('/approve') ? 'Action confirmed.' : 'Action cancelled.'
      const text = normalized.reply || fallback
      setPendingProposal(normalized.pendingProposal ?? null)
      setProposalState({ pending: false, error: null, notice: text })
      setMessages(previous => [...previous, { id: nextId(), sender: 'assistant', text, references: normalized.references }])
    } catch (error) {
      setProposalState({ pending: false, error, notice: '' })
    }
  }

  const draftParts = draftSummary(fragranceDraft, fabricDraft)
  const draftLabel = draftParts.length > 0 ? draftParts.join(' · ') : 'No active workspace draft.'
  const loading = status === 'loading'

  return <>
    <button ref={launcherRef} type="button" className="dorota-launcher"
      aria-expanded={open} aria-controls="dorota-panel"
      onClick={() => { if (open) closeDrawer(); else setOpen(true) }}>
      DOROTA
    </button>
    {open && <aside ref={panelRef} id="dorota-panel" className="dorota-drawer" role="dialog"
      aria-modal="false" aria-label="DOROTA Assistant" tabIndex={-1}>
      <header className="dorota-header">
        <div>
          <p className="eyebrow">Global assistant</p>
          <h2>DOROTA</h2>
        </div>
        <Button variant="quiet" className="small-button" onClick={closeDrawer}>Close</Button>
      </header>

      <div className="dorota-context">
        <p className="small-note">Current route: <span className="mono-note">{location.pathname}</span></p>
        <p className="small-note">Active draft: {draftLabel}</p>
      </div>

      {!user
        ? <div className="dorota-signed-out">
          <p>Sign in to send messages to DOROTA. Your conversation and workspace drafts stay private to your account.</p>
          <p><Link to="/login" state={{ from: location.pathname + location.search }}>Sign in to use DOROTA</Link></p>
        </div>
        : <>
          <div ref={messagesWrapRef} className="dorota-messages-wrap">
            {messages.length === 0 && <p className="small-note dorota-empty">Ask DOROTA about perfumery notes, catalog fragrances, or rooms in the maison.</p>}
            <ol className="dorota-messages" aria-live="polite">
              {messages.map(message => <li key={message.id} className={'dorota-message dorota-' + message.sender}>
                <span className="mini-label">{message.sender === 'user' ? 'You' : 'DOROTA'}</span>
                <p>{message.text}</p>
                {message.references.length > 0 && <ul className="dorota-refs" aria-label="Verified references">
                  {message.references.map(reference => <li key={reference.path + reference.label}>
                    <Link className="dorota-ref-pill" to={reference.path} onClick={() => setOpen(false)}>{reference.label}</Link>
                  </li>)}
                </ul>}
              </li>)}
            </ol>
            {loading && <p role="status" className="small-note dorota-typing">DOROTA is composing a response…</p>}
          </div>

          {errorState && <div className="dorota-error" role="alert">
            <p><strong>{errorState.code}</strong>{errorState.status ? ' (HTTP ' + errorState.status + ')' : ''}: {errorState.message}</p>
            <div className="dorota-room-links">
              <span className="mini-label">Go directly to a room</span>
              <ul>
                <li><Link to="/perfume" onClick={() => setOpen(false)}>Perfume studio</Link></li>
                <li><Link to="/library" onClick={() => setOpen(false)}>Library</Link></li>
                <li><Link to="/discovery" onClick={() => setOpen(false)}>Discovery</Link></li>
              </ul>
            </div>
            {errorState.query && <Button variant="quiet" className="small-button" disabled={loading}
              onClick={() => retryDeterministic(errorState.query)}>Run in Non-LLM Deterministic Mode</Button>}
          </div>}

          {pendingProposal && <section className="dorota-proposal" aria-label="Pending DOROTA action">
            <h3>Pending action</h3>
            <p>{proposalSummary(pendingProposal)}</p>
            {proposalState.notice && <p role="status" className="small-note status-line">{proposalState.notice}</p>}
            {proposalState.error && <ErrorState error={proposalState.error} />}
            <div className="actions">
              <Button onClick={() => resolveProposal('/dorota/approve')} disabled={proposalState.pending}>
                {proposalState.pending ? 'Working…' : 'Confirm Action'}
              </Button>
              <Button variant="quiet" onClick={() => resolveProposal('/dorota/cancel')} disabled={proposalState.pending}>
                Cancel Action
              </Button>
            </div>
          </section>}

          <form className="dorota-composer" onSubmit={event => { event.preventDefault(); sendMessage() }}>
            <Field label="Mode" id="dorota-mode">
              <select id="dorota-mode" value={mode} onChange={event => setMode(event.target.value)} disabled={loading}>
                <option value="ai">AI Assistant (Gemini)</option>
                <option value="deterministic">Deterministic Command Mode</option>
              </select>
            </Field>
            <Field label="Message DOROTA" id="dorota-message">
              <textarea id="dorota-message" rows={3} maxLength={2000} value={input}
                placeholder="Ask about a note, perfume, or where to go…"
                onChange={event => setInput(event.target.value)}
                onKeyDown={event => {
                  if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) {
                    event.preventDefault()
                    sendMessage()
                  }
                }} />
            </Field>
            {notice && <p role="status" className="small-note status-line">{notice}</p>}
            <div className="actions dorota-composer-actions">
              <Button type="submit" disabled={loading || !input.trim()}>{loading ? 'Sending…' : 'Send'}</Button>
              <Button variant="quiet" onClick={cancelRequest} disabled={!loading}>Cancel</Button>
              <Button variant="quiet" onClick={clearConversation}>Clear</Button>
            </div>
          </form>
        </>}
    </aside>}
  </>
}
