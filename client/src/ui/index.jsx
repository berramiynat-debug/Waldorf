import { useEffect, useId, useRef } from 'react'

export function Button({ type = 'button', variant = 'primary', className = '', children, ...props }) {
  return <button type={type} className={'button button-' + variant + ' ' + className} {...props}>{children}</button>
}

export function Panel({ className = '', children, ...props }) {
  return <section className={'panel ' + className} {...props}>{children}</section>
}

export function RoomHeader({ title, description, children, className = '' }) {
  return <header className={'room-header ' + className}>
    <h1>{title}</h1>{description && <p>{description}</p>}{children}
  </header>
}

export function Field({ label, error, id, children, className = '' }) {
  return <div className={'field ' + className}>
    <label htmlFor={id}>{label}</label>{children}{error && <span id={id + '-error'} className="error">{error}</span>}
  </div>
}

export function Dialog({ open, onClose, title, children, className = '' }) {
  const ref = useRef(null)
  const id = useId()
  useEffect(() => {
    const dialog = ref.current
    if (!open) return
    const previous = document.activeElement
    dialog.showModal()
    return () => {
      dialog.close()
      if (previous?.isConnected) previous.focus()
    }
  }, [open])
  return <dialog ref={ref} className={'dialog ' + className} aria-labelledby={id} onCancel={event => {
    event.preventDefault()
    onClose()
  }}>
    <div className="section-heading"><h2 id={id}>{title}</h2><Button variant="quiet" onClick={onClose}>Close</Button></div>
    {children}
  </dialog>
}

export function EmptyState({ children, className = '' }) {
  return <div className={'state ' + className}>{children}</div>
}
export function LoadingState({ children = 'Loading…', className = '' }) {
  return <div className={'state ' + className} role="status" aria-live="polite">{children}</div>
}
export function ErrorState({ error, onRetry, className = '' }) {
  return <div className={'state error ' + className}>
    <p role="alert">{typeof error === 'string' ? error : error?.message || 'The request failed.'}</p>
    {onRetry && <Button variant="quiet" onClick={onRetry}>Retry</Button>}
  </div>
}

export function SourceBadge({ source, className = '' }) {
  if (!source) return <span className={'source ' + className}>User design</span>
  return <span className={'source ' + className}>
    {source.provider} · {source.mode} · <time dateTime={source.fetchedAt}>{source.fetchedAt.slice(0, 10)}</time> · {source.license}
  </span>
}

export function PageShell({ room = 'navy', className = '', children }) {
  return <div data-room={room} className={'page-shell ' + className}><div className="page-inner">{children}</div></div>
}

export function GatedRoom({ title, room = 'navy' }) {
  return <PageShell room={room}><RoomHeader title={title} /><Panel>
    <EmptyState>This room is not implemented in the current build.</EmptyState>
  </Panel></PageShell>
}
