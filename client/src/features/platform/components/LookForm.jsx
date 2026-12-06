import { useId, useState } from 'react'
import { LookInput } from '@waldorf/contracts'
import { Button, ErrorState, Field } from '../../../ui/index.jsx'

export function LookForm({ look, designs, products, onSave }) {
  const id = useId()
  const [values, setValues] = useState(() => look ? Object.fromEntries(
    Object.keys(LookInput.shape).map(key => [key, look[key]]),
  ) : { name: '', fabricRevisionId: '', fragranceRevisionId: null, modelId: 'dress', productRefs: [] })
  const [status, setStatus] = useState({})
  const change = patch => setValues(value => ({ ...value, ...patch }))
  const choices = (kind, selected) => {
    const options = designs.filter(item => item.kind === kind)
    return <>
      {selected && !options.some(option => option.revisionId === selected) &&
        <option value={selected}>Keep pinned revision</option>}
      {options.map(item => <option key={item.id} value={item.revisionId}>{item.name} · v{item.version}</option>)}
    </>
  }

  async function submit(event) {
    event.preventDefault()
    setStatus({ pending: true })
    try {
      await onSave(LookInput.parse(values))
      setStatus({})
    } catch (error) { setStatus({ error: error.issues?.[0]?.message || error.message }) }
  }

  return <form className="stack" onSubmit={submit}>
    <Field label="Look name" id={id + 'name'}><input id={id + 'name'} required maxLength={120}
      value={values.name} onChange={event => change({ name: event.target.value })} /></Field>
    <Field label="Fabric revision" id={id + 'fabric'}><select id={id + 'fabric'} required value={values.fabricRevisionId}
      onChange={event => change({ fabricRevisionId: event.target.value })}>
      <option value="">Choose a fabric design</option>{choices('fabric', values.fabricRevisionId)}
    </select></Field>
    <Field label="Fragrance revision" id={id + 'scent'}><select id={id + 'scent'} value={values.fragranceRevisionId ?? ''}
      onChange={event => change({ fragranceRevisionId: event.target.value || null })}>
      <option value="">No fragrance</option>{choices('fragrance', values.fragranceRevisionId)}
    </select></Field>
    <Field label="Mannequin" id={id + 'model'}><select id={id + 'model'} value={values.modelId}
      onChange={event => change({ modelId: event.target.value })}>
      {['dress', 'blazer', 'skirt'].map(model => <option key={model}>{model}</option>)}
    </select></Field>
    <fieldset>
      <legend>Catalog products</legend>
      {!products.length && !values.productRefs.length && <p>No licensed products are available.</p>}
      {[...new Map([...values.productRefs.map(id => ({ id, name: 'Unavailable product · ' + id })), ...products]
        .map(product => [product.id, product])).values()].map(product =>
        <label className="actions" key={product.id}><input type="checkbox" checked={values.productRefs.includes(product.id)}
          onChange={event => change({ productRefs: event.target.checked ? [...values.productRefs, product.id] :
            values.productRefs.filter(id => id !== product.id) })} />{product.name}</label>)}
    </fieldset>
    {status.error && <ErrorState error={status.error} />}
    <Button type="submit" disabled={status.pending}>Save look</Button>
  </form>
}
