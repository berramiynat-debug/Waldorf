import { Button } from './Button.jsx'
import { Selvedge } from './Selvedge.jsx'

export { Button }
// These load with the first room that uses them, not with the entry bundle.
export { Dialog } from './Dialog.jsx'
export { Segmented } from './Segmented.jsx'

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

/** room picks the woven edge: sage, park, bordeaux or navy. */
export function PageShell({ room = 'bordeaux', className = '', children }) {
  return <div data-room={room} className={'page-shell ' + className}><Selvedge room={room} /><div className="page-inner">{children}</div></div>
}

export function GatedRoom({ title, room }) {
  return <PageShell room={room}><RoomHeader title={title} /><Panel>
    <EmptyState>This room is not available right now.</EmptyState>
  </Panel></PageShell>
}
