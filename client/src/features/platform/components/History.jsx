import { useEffect, useState } from 'react'
import { api } from '../../../services/apiClient.js'
import { useApiResource } from '../../../services/useApiResource.js'
import { Button, Dialog, ErrorState, Field, LoadingState } from '../../../ui/index.jsx'
import { summarizeSpec } from './DesignForm.jsx'

function fields({ name, favorite, kind, spec }) {
  const common = {
    Name: name,
    Favorite: favorite ? 'Yes' : 'No',
    Sources: spec.sources.map(source => [source.provider, source.externalId, source.fetchedAt, source.license, source.url]
      .filter(Boolean).join(' · ')).join('\n'),
  }
  if (kind === 'fabric') return {
    ...common,
    Composition: summarizeSpec(kind, spec),
    Structure: spec.structure,
    Pattern: [spec.pattern.kind, spec.pattern.colors.join(', '), 'Scale ' + spec.pattern.scale,
      spec.pattern.angleDeg + '°', 'Repeat ' + spec.pattern.repeat].join(' · '),
    Weave: [spec.weave.rows + ' × ' + spec.weave.cols, spec.weave.warpColor, spec.weave.weftColor,
      spec.weave.cells.join('')].join(' · '),
    'Target mass': spec.targetGsm === null ? '' : spec.targetGsm + ' g/m²',
    'Intended use': spec.use,
    Mannequin: spec.modelId,
    'Catalog origin': spec.catalogOrigin && [spec.catalogOrigin.productId, spec.catalogOrigin.dataVersion].join(' · '),
  }
  return {
    ...common,
    'Top notes': spec.top.map(note => note.noteId + ' (' + note.intensity + '/5)').join(', '),
    'Heart notes': spec.heart.map(note => note.noteId + ' (' + note.intensity + '/5)').join(', '),
    'Base notes': spec.base.map(note => note.noteId + ' (' + note.intensity + '/5)').join(', '),
    Bottle: spec.bottleStyle,
  }
}

function RevisionComparison({ selected, design }) {
  const previous = fields(selected.snapshot)
  const current = fields(design)
  const changes = Object.keys(current).filter(key => current[key] !== previous[key])
  if (!changes.length) return <p>This revision has the same fields as the current design.</p>
  return <div className="table-scroll">
    <table><caption>Changes between the selected revision and the current design</caption>
      <thead><tr><th scope="col">Field</th><th scope="col">Selected v{selected.version}</th>
        <th scope="col">Current v{design.version}</th></tr></thead>
      <tbody>{changes.map(key => <tr key={key}>
        <th scope="row">{key}</th><td className="whitespace-pre-wrap break-all">{previous[key] || 'Unreported'}</td>
        <td className="whitespace-pre-wrap break-all">{current[key] || 'Unreported'}</td>
      </tr>)}</tbody>
    </table>
  </div>
}

export function History({ design, revisionId, onClose, onChange }) {
  const list = useApiResource('/designs/' + design.id + '/revisions?limit=100', { all: true })
  const revisions = list.data ?? []
  const [chosen, setIndex] = useState(null)
  const requested = revisions.findIndex(rev => rev.id === revisionId)
  const index = chosen ?? Math.max(0, requested)
  const [playing, setPlaying] = useState(false)
  const [confirm, setConfirm] = useState(false)
  const [status, setStatus] = useState({})
  const selected = revisions[index]
  useEffect(() => {
    if (!playing || index >= revisions.length - 1) return
    const timer = setTimeout(() => {
      setIndex(index + 1)
      if (index + 1 === revisions.length - 1) setPlaying(false)
    }, 1200)
    return () => clearTimeout(timer)
  }, [playing, index, revisions.length])

  async function restore() {
    setStatus({ pending: true })
    try {
      await api('/designs/' + design.id + '/restore', { method: 'POST', body: {
        revisionId: selected.id, expectedVersion: design.version,
      } })
      onChange()
    } catch (error) { setStatus({ error }) }
  }

  return <Dialog title="Time Machine" open onClose={onClose}>
    {list.loading && <LoadingState />}
    {list.error && <ErrorState error={list.error} onRetry={list.reload} />}
    {selected && <div className="stack">
      <Field label="Revision timeline" id="history-revision"><select id="history-revision" value={index} onChange={e => {
        setIndex(Number(e.target.value)); setPlaying(false); setConfirm(false)
      }}>
        {revisions.map((rev, i) => <option key={rev.id} value={i}>
          {'v' + rev.version + ' · ' + new Date(rev.createdAt).toLocaleString()}
        </option>)}
      </select></Field>
      <h3>{selected.snapshot.name}</h3><p>{summarizeSpec(selected.snapshot.kind, selected.snapshot.spec)}</p>
      {selected.version !== design.version && <RevisionComparison selected={selected} design={design} />}
      <div className="actions">
        <Button variant="quiet" disabled={revisions.length < 2} onClick={() => {
          if (!playing && index === revisions.length - 1) setIndex(0)
          setConfirm(false); setPlaying(!playing)
        }}>{playing ? 'Pause history' : 'Play history'}</Button>
        {selected.version !== design.version && <Button disabled={status.pending} onClick={() => { setPlaying(false); setConfirm(true) }}>
          Restore this revision
        </Button>}
      </div>
      {confirm && <div className="stack">
        <p>Restore version {selected.version} as a new revision?</p>
        <div className="actions"><Button onClick={restore} disabled={status.pending}>Confirm restore</Button>
          <Button variant="quiet" onClick={() => setConfirm(false)} disabled={status.pending}>Cancel restore</Button></div>
      </div>}
      {status.error && <ErrorState error={status.error} />}
    </div>}
  </Dialog>
}
