import { useApiResource } from '../../../services/useApiResource.js'
import { Button, ErrorState, LoadingState } from '../../../ui/index.jsx'
import { revisionLines } from '../revisions.js'

const SHOWN = 4

export function Revisions({ design, disabled, onOpen }) {
  const list = useApiResource('/designs/' + design.id + '/revisions?limit=100', { all: true })
  const lines = revisionLines(list.data ?? [])
  return <section className="stack revisions">
    <div className="section-heading"><h3>Revisions</h3><Button variant="text" onClick={() => onOpen()}>Time Machine</Button></div>
    {list.loading && <LoadingState>Loading revisions…</LoadingState>}
    {list.error && <ErrorState error={list.error} onRetry={list.reload} />}
    {!!lines.length && <ol>{lines.slice(0, SHOWN).map(({ revision, line }) => <li key={revision.id}>
      <span className="figure-number">{revision.version}</span>
      <span>{line && <>{line}<br /></>}<time className="muted" dateTime={revision.createdAt}>{revision.createdAt.slice(0, 10)}</time></span>
      {revision.version === design.version ? <span className="muted">Current</span> :
        <Button variant="text" aria-label={'Restore version ' + revision.version} disabled={disabled} onClick={() => onOpen(revision.id)}>Restore</Button>}
    </li>)}</ol>}
    {lines.length > SHOWN && <p className="muted">{lines.length - SHOWN} earlier {lines.length - SHOWN === 1 ? 'revision is' : 'revisions are'} in Time Machine.</p>}
  </section>
}
