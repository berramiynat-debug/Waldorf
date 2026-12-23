import { useEffect, useId, useState } from 'react'
import { useWorkspace } from '../../../app/WorkspaceProvider.jsx'
import { Button, Field } from '../../../ui/index.jsx'
import { climateApi, isPending } from '../api.js'
import { compositionTotal } from '../format.js'

const STRUCTURES = ['plain', 'twill', 'satin', 'knit', 'pile', 'other']
export const MAX_FABRICS = 6

/** Selects up to six fabrics: owned saved designs, the current Fabric Lab draft, or a manual composition. */
export function FabricPicker({ fibers, value, onChange }) {
  const id = useId()
  const { fabricDraft } = useWorkspace()
  const [designs, setDesigns] = useState({ state: 'loading', items: [] })
  const [name, setName] = useState('Manual fabric')
  const [rows, setRows] = useState([{ fiberId: 'cotton', pct: 100 }])
  const [structure, setStructure] = useState('')
  const [gsm, setGsm] = useState('')
  const [error, setError] = useState('')

  useEffect(() => {
    const controller = new AbortController()
    climateApi.fabricDesigns({ signal: controller.signal }).then(({ data }) => setDesigns({ state: 'ready', items: data }))
      .catch(problem => {
        if (controller.signal.aborted) return
        setDesigns({ state: isPending(problem) ? 'unavailable' : 'error', items: [], message: problem.message })
      })
    return () => controller.abort()
  }, [])

  const full = value.length >= MAX_FABRICS
  const add = item => {
    if (full) return setError(`Compare at most ${MAX_FABRICS} fabrics.`)
    setError('')
    onChange([...value, item])
  }
  const total = compositionTotal(rows)
  const duplicate = new Set(rows.map(row => row.fiberId)).size !== rows.length

  function addManual(event) {
    event.preventDefault()
    if (total !== 100 || duplicate || rows.some(row => !(row.pct > 0))) return setError('Use unique fibers with positive percentages totaling exactly 100%.')
    const mass = gsm === '' ? null : Number(gsm)
    if (mass !== null && !(mass > 0 && mass <= 6000)) return setError('Fabric mass must be between 1 and 6000 g/m².')
    add({ key: 'manual-' + Date.now(), label: name.trim() || 'Manual fabric', ref: { type: 'composition', name: name.trim() || 'Manual fabric',
      composition: rows.map(row => ({ fiberId: row.fiberId, pct: row.pct })), structure: structure || null, gsm: mass } })
  }

  return <div className="stack">
    <div className="climate-pick">
      <div className="stack">
        <h3>Saved fabric designs</h3>
        {designs.state === 'loading' && <p role="status">Loading your designs…</p>}
        {designs.state === 'unavailable' && <p className="climate-muted">Your saved designs are not available right now. Use the draft or a manual composition.</p>}
        {designs.state === 'error' && <p className="error" role="alert">{designs.message}</p>}
        {designs.state === 'ready' && !designs.items.length && <p className="climate-muted">You have no saved fabric designs yet.</p>}
        {designs.items.map(design => <Button key={design.id} variant="text" disabled={full || value.some(item => item.key === design.id)}
          onClick={() => add({ key: design.id, label: design.name + ' (saved design)', ref: { type: 'design', designId: design.id } })}>
          Add “{design.name}”</Button>)}
        {fabricDraft && <Button variant="text" disabled={full || value.some(item => item.key === 'draft')}
          onClick={() => add({ key: 'draft', label: 'Current Fabric Lab draft', ref: { type: 'spec', name: 'Fabric Lab draft', spec: fabricDraft } })}>
          Add current Fabric Lab draft</Button>}
      </div>
      <form className="stack" onSubmit={addManual} aria-labelledby={id + '-manual'}>
        <h3 id={id + '-manual'}>Manual composition</h3>
        <Field label="Name" id={id + '-name'}><input id={id + '-name'} value={name} maxLength={120} onChange={event => setName(event.target.value)} /></Field>
        {rows.map((row, index) => <div key={index} className="climate-inline">
          <Field label={`Fiber ${index + 1}`} id={`${id}-fiber-${index}`}>
            <select id={`${id}-fiber-${index}`} value={row.fiberId} onChange={event => setRows(rows.map((item, at) => at === index ? { ...item, fiberId: event.target.value } : item))}>
              {fibers.map(fiber => <option key={fiber} value={fiber}>{fiber}</option>)}</select></Field>
          <Field label="Percent" id={`${id}-pct-${index}`}>
            <input id={`${id}-pct-${index}`} type="number" min={0.01} max={100} step={0.01} value={row.pct}
              onChange={event => setRows(rows.map((item, at) => at === index ? { ...item, pct: Number(event.target.value) } : item))} /></Field>
          {rows.length > 1 && <Button variant="text" aria-label={`Remove fiber ${index + 1}`} onClick={() => setRows(rows.filter((_, at) => at !== index))}>Remove</Button>}
        </div>)}
        <p className={total === 100 && !duplicate ? 'climate-muted' : 'error'} aria-live="polite">Total {total}%{duplicate ? ' · duplicate fibers' : ''}</p>
        <div className="actions">
          <Button variant="text" disabled={rows.length >= 6} onClick={() => setRows([...rows, { fiberId: fibers.find(fiber => !rows.some(row => row.fiberId === fiber)) ?? fibers[0], pct: 0 }])}>Add fiber</Button>
        </div>
        <div className="climate-inline">
          <Field label="Structure (optional)" id={id + '-structure'}><select id={id + '-structure'} value={structure} onChange={event => setStructure(event.target.value)}>
            <option value="">Unknown</option>{STRUCTURES.map(item => <option key={item} value={item}>{item}</option>)}</select></Field>
          <Field label="Mass g/m² (optional)" id={id + '-gsm'}><input id={id + '-gsm'} type="number" min={1} max={6000} value={gsm} onChange={event => setGsm(event.target.value)} /></Field>
        </div>
        <div><Button type="submit" variant="quiet" disabled={full}>Add manual fabric</Button></div>
      </form>
    </div>
    {error && <p className="error" role="alert">{error}</p>}
    {value.length > 0 && <ul className="climate-chosen" aria-label="Fabrics to compare">
      {value.map(item => <li key={item.key}>{item.label}
        <Button variant="text" aria-label={'Remove ' + item.label} onClick={() => onChange(value.filter(row => row.key !== item.key))}>Remove</Button></li>)}
    </ul>}
  </div>
}
