import { useId, useState } from 'react'
import { CollectionInput } from '@waldorf/contracts'
import { Button, ErrorState, Field } from '../../../ui/index.jsx'

export function CollectionForm({ collection, looks, onSave }) {
  const id = useId()
  const [name, setName] = useState(collection?.name ?? '')
  const [lookIds, setLookIds] = useState(collection?.lookIds ?? [])
  const [slots, setSlots] = useState(collection?.slots ?? [])
  const [status, setStatus] = useState({})
  const chosen = looks.filter(look => lookIds.includes(look.id))
  function assign(slot, lookId, light = 'day') {
    if (lookId && !lookIds.includes(lookId)) return
    setSlots(items => [...items.filter(item => item.slot !== slot), ...(lookId ? [{ slot, lookId, light }] : [])]
      .sort((a, b) => a.slot - b.slot))
  }
  function move(index, shift) {
    setLookIds(items => {
      const next = [...items]
      const [moved] = next.splice(index, 1)
      next.splice(index + shift, 0, moved)
      return next
    })
  }
  async function submit(event) {
    event.preventDefault()
    setStatus({ pending: true })
    try {
      await onSave(CollectionInput.parse({ name, lookIds, slots }))
      setStatus({})
    } catch (error) { setStatus({ error: error.issues?.[0]?.message || error.message }) }
  }
  return <form className="stack" onSubmit={submit}>
    <Field label="Collection name" id={id}><input id={id} value={name} maxLength={120} required onChange={e => setName(e.target.value)} /></Field>
    <fieldset><legend>Include looks</legend>
      {looks.map(look => <label className="actions" key={look.id}><input type="checkbox" checked={lookIds.includes(look.id)}
        onChange={event => {
          if (event.target.checked) setLookIds(items => [...items, look.id])
          else {
            setLookIds(items => items.filter(value => value !== look.id))
            setSlots(items => items.filter(value => value.lookId !== look.id))
          }
        }} />{look.name}</label>)}
      {!looks.length && <p>Save a look before assigning mannequin slots.</p>}
    </fieldset>
    {lookIds.length > 0 && <div className="stack"><h3>Run order</h3><ol>
      {lookIds.map((value, index) => {
        const look = chosen.find(item => item.id === value)
        return <li key={value} className="actions" draggable onDragStart={e => e.dataTransfer.setData('text/plain', value)}>
          <span>{look?.name ?? 'Unavailable look'}</span>
          <Button variant="quiet" aria-label={'Move ' + look?.name + ' up'} disabled={!index} onClick={() => move(index, -1)}>↑</Button>
          <Button variant="quiet" aria-label={'Move ' + look?.name + ' down'} disabled={index === lookIds.length - 1}
            onClick={() => move(index, 1)}>↓</Button>
        </li>
      })}
    </ol></div>}
    <div className="stack"><h3>Mannequin slots</h3>
      {[0, 1, 2].map(slot => {
        const current = slots.find(item => item.slot === slot)
        const light = current?.light ?? 'day'
        return <fieldset key={slot} className="slot-control" onDragOver={event => event.preventDefault()}
          onDrop={event => { event.preventDefault(); assign(slot, event.dataTransfer.getData('text/plain'), light) }}>
          <legend>Slot {slot + 1}</legend>
          <Field label={'Slot ' + (slot + 1) + ' look'} id={id + 'slot' + slot}><select id={id + 'slot' + slot}
            value={current?.lookId ?? ''} onChange={event => assign(slot, event.target.value, light)}>
            <option value="">Empty slot</option>{chosen.map(look => <option key={look.id} value={look.id}>{look.name}</option>)}
          </select></Field>
          <Field label={'Slot ' + (slot + 1) + ' lighting'} id={id + 'light' + slot}><select id={id + 'light' + slot}
            disabled={!current} value={light} onChange={event => assign(slot, current.lookId, event.target.value)}>
            <option value="day">Day</option><option value="evening">Evening</option>
          </select></Field>
        </fieldset>
      })}
    </div>
    {status.error && <ErrorState error={status.error} />}
    <Button type="submit" disabled={status.pending}>Save collection</Button>
  </form>
}
