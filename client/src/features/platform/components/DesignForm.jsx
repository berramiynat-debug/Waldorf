import { useId, useState } from 'react'
import { FabricSpec, FragranceSpec } from '@waldorf/contracts'
import { Button, ErrorState, Field } from '../../../ui/index.jsx'

const fields = ['top', 'heart', 'base']
const initial = kind => kind === 'fabric' ? {
  composition: [], structure: 'plain', pattern: { kind: 'solid', colors: ['#A1AD98'], scale: 1, angleDeg: 0, repeat: 1 },
  weave: { rows: 2, cols: 2, cells: [0, 1, 1, 0], warpColor: '#A1AD98', weftColor: '#354C41' },
  targetGsm: null, use: null, modelId: 'dress', sources: [],
} : { top: [], heart: [], base: [], bottleStyle: 'classic', sources: [] }

export function summarizeSpec(kind, spec) {
  return kind === 'fabric' ? spec.composition.map(row => row.pct + '% ' + row.fiberId).join(', ')
    : fields.flatMap(layer => spec[layer].map(note => note.noteId + ' (' + layer + ')')).join(', ')
}

function FabricFields({ spec, change, fibers, id }) {
  const [fiberId, selectFiber] = useState('')
  function setPct(index, pct) {
    change({ ...spec, composition: spec.composition.map((row, i) => i === index ? { ...row, pct } : row) })
  }
  return <>
    <div className="actions">
      <Field label="Fiber" id={id + 'fiber'}><select id={id + 'fiber'} value={fiberId} onChange={e => selectFiber(e.target.value)}>
        <option value="">Choose a fiber</option>
        {fibers.filter(fiber => !spec.composition.some(row => row.fiberId === fiber.id)).map(fiber =>
          <option key={fiber.id} value={fiber.id}>{fiber.name}</option>)}
      </select></Field>
      <Button disabled={!fiberId} onClick={() => {
        change({ ...spec, composition: [...spec.composition, { fiberId, pct: spec.composition.length ? 0 : 100 }] })
        selectFiber('')
      }}>Add fiber</Button>
    </div>
    {spec.composition.map((row, index) => <div key={row.fiberId} className="actions">
      <Field label={row.fiberId + ' percentage'} id={id + row.fiberId}><input type="number" id={id + row.fiberId}
        min="0" max="100" step=".01" required value={row.pct} onChange={event => setPct(index, event.target.value === '' ? '' : Number(event.target.value))} /></Field>
      <Button variant="quiet" onClick={() => change({ ...spec, composition: spec.composition.filter(item => item !== row) })}>
        Remove {row.fiberId}
      </Button>
    </div>)}
    <p>Total {spec.composition.reduce((sum, row) => sum + Number(row.pct), 0).toFixed(2)}%</p>
    <div className="columns">
      <Field label="Structure" id={id + 'structure'}><select id={id + 'structure'} value={spec.structure}
        onChange={event => change({ ...spec, structure: event.target.value })}>
        {['plain', 'twill', 'satin', 'knit', 'pile', 'other'].map(value => <option key={value}>{value}</option>)}
      </select></Field>
      <Field label="Pattern" id={id + 'pattern'}><select id={id + 'pattern'} value={spec.pattern.kind}
        onChange={event => change({ ...spec, pattern: { ...spec.pattern, kind: event.target.value } })}>
        {['solid', 'stripe', 'plaid', 'floral', 'dot', 'geometric'].map(value => <option key={value}>{value}</option>)}
      </select></Field>
    </div>
    <Field label="Primary palette color" id={id + 'color'}><input id={id + 'color'} type="color" value={spec.pattern.colors[0]}
      onChange={event => change({ ...spec, pattern: { ...spec.pattern, colors: [event.target.value, ...spec.pattern.colors.slice(1)] } })} /></Field>
  </>
}

function FragranceFields({ spec, change, id }) {
  const [layer, setLayer] = useState('top')
  const [note, setNote] = useState('')
  return <>
    <div className="actions">
      <Field label="Note ID" id={id + 'note'}><input id={id + 'note'} value={note} maxLength={80} placeholder="e.g. bergamot"
        onChange={event => setNote(event.target.value)} /></Field>
      <Field label="Layer" id={id + 'layer'}><select id={id + 'layer'} value={layer} onChange={event => setLayer(event.target.value)}>
        {fields.map(value => <option key={value}>{value}</option>)}
      </select></Field>
      <Button disabled={!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(note) || spec[layer].some(item => item.noteId === note)}
        onClick={() => { change({ ...spec, [layer]: [...spec[layer], { noteId: note, intensity: 3 }] }); setNote('') }}>Add note</Button>
    </div>
    {fields.flatMap(key => spec[key].map((item, index) => <div className="actions" key={key + item.noteId}>
      <Field label={item.noteId + ' · ' + key + ' intensity'} id={id + key + item.noteId}><select id={id + key + item.noteId}
        value={item.intensity} onChange={event => change({ ...spec,
          [key]: spec[key].map((entry, i) => i === index ? { ...item, intensity: Number(event.target.value) } : entry) })}>
        {[1, 2, 3, 4, 5].map(value => <option key={value}>{value}</option>)}
      </select></Field>
      <Button variant="quiet" onClick={() => change({ ...spec, [key]: spec[key].filter(entry => entry !== item) })}>Remove {item.noteId}</Button>
    </div>))}
    <Field label="Bottle style" id={id + 'bottle'}><input id={id + 'bottle'} value={spec.bottleStyle} maxLength={120} required
      onChange={event => change({ ...spec, bottleStyle: event.target.value })} /></Field>
  </>
}

export function DesignForm({ design, kind, draft, fibers, onSave, draftOnly = false }) {
  const id = useId()
  const [name, setName] = useState(design?.name || '')
  const [spec, change] = useState(design?.spec ?? draft ?? initial(kind))
  const [status, setStatus] = useState({})
  async function submit(event) {
    event.preventDefault()
    setStatus({ pending: true })
    try {
      const parsed = (kind === 'fabric' ? FabricSpec : FragranceSpec).safeParse(spec)
      if (!parsed.success) throw new Error(parsed.error.issues[0]?.message || 'Check the design fields.')
      await onSave({ name, spec: parsed.data })
      setStatus({})
    } catch (error) { setStatus({ error }) }
  }
  return <form className="stack" onSubmit={submit}>
    {!draftOnly && <Field label="Design name" id={id}>
      <input id={id} value={name} required maxLength={120} onChange={e => setName(e.target.value)} />
    </Field>}
    {kind === 'fabric' ? <FabricFields {...{ id, spec, change, fibers }} /> : <FragranceFields {...{ id, spec, change }} />}
    {status.error && <ErrorState error={status.error} />}
    <Button type="submit" disabled={status.pending}>{status.pending ? 'Saving…' : draftOnly ? 'Use for matching' : 'Save design'}</Button>
  </form>
}
