import { useEffect, useState } from 'react'
import { api } from '../../../services/apiClient.js'
import { useApiResource } from '../../../services/useApiResource.js'
import { Button, ErrorState, LoadingState, Dialog } from '../../../ui/index.jsx'
import { summarizeSpec } from './DesignForm.jsx'

export function History({ design, onClose, onChange }) {
  const list = useApiResource('/designs/' + design.id + '/revisions?limit=100', { all: true })
  const revisions = list.data ?? []
  const [index, setIndex] = useState(0)
  const [playing, setPlaying] = useState(false)
  const [confirm, setConfirm] = useState(false)
  const [status, setStatus] = useState({})
  const selected = revisions[index]
  useEffect(() => {
    if (!playing || index >= revisions.length - 1) return
    const timer = setTimeout(() => {
      setIndex(value => value + 1)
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
      <label htmlFor="history-revision">Revision timeline</label>
      <select id="history-revision" value={index} onChange={e => {
        setIndex(Number(e.target.value)); setPlaying(false); setConfirm(false)
      }}>
        {revisions.map((rev, i) => <option key={rev.id} value={i}>
          {'v' + rev.version + ' · ' + new Date(rev.createdAt).toLocaleString()}
        </option>)}
      </select>
      <h3>{selected.snapshot.name}</h3><p>{summarizeSpec(selected.snapshot.kind, selected.snapshot.spec)}</p>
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
