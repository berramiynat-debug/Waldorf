import { useId, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Composition, FabricSpec, PatternKind, Structures } from '@waldorf/contracts'
import { useWorkspace } from '../../../app/WorkspaceProvider.jsx'
import { Button, ErrorState, Field, SourceBadge } from '../../../ui/index.jsx'

export function Reverse({ product }) {
  const shell = product.garmentParts.filter(part => part.part === 'shell')
  const verified = shell.length === 1 ? Composition.safeParse(shell[0].composition).data ?? null : null
  const pattern = PatternKind.safeParse(product.pattern).data
  const structure = Structures.safeParse(product.structure).data
  const [choices, setChoices] = useState({
    structure: structure ?? 'plain', pattern: pattern ?? 'solid', color: product.colorHex ?? '#A1AD98', modelId: 'dress',
  })
  const [approved, setApproved] = useState(false)
  const [error, setError] = useState('')
  const { setDraft } = useWorkspace()
  const navigate = useNavigate()
  const id = useId()
  function choice(key, value) { setChoices(previous => ({ ...previous, [key]: value })); setApproved(false) }
  function transfer(event) {
    event.preventDefault()
    if (!verified || !approved) return
    const spec = FabricSpec.safeParse({
      composition: verified, structure: choices.structure,
      pattern: { kind: choices.pattern, colors: [choices.color], scale: 1, angleDeg: 0, repeat: 1 },
      weave: { rows: 2, cols: 2, cells: [0, 1, 1, 0], warpColor: choices.color, weftColor: '#354C41' },
      modelId: choices.modelId, use: null, targetGsm: null, sources: [product.source],
    })
    if (!spec.success) { setError('The draft failed contract validation. Please check your selections.'); return }
    setDraft('fabric', spec.data)
    navigate(event.nativeEvent.submitter?.value === 'wardrobe' ? '/wardrobe?draft=fabric' : '/fabric')
  }
  return <div className="stack">
    <p><a href={product.url} target="_blank" rel="noreferrer">Open catalog source</a> <SourceBadge source={product.source} /></p>
    <dl>
      <dt>Category</dt><dd>{product.category || 'Unreported'}</dd>
      <dt>Recorded price</dt><dd>{product.price !== null && product.currency ? product.price + ' ' + product.currency : 'Unreported'}</dd>
      <dt>Recorded availability</dt><dd>{typeof product.stock === 'boolean' ?
        (product.stock ? 'In stock' : 'Out of stock') : 'Unreported'}</dd>
    </dl>
    <p>Catalog prices and availability may have changed since collection.</p>
    <div className="table-scroll"><table><thead><tr><th scope="col">Garment part</th><th scope="col">Declared composition</th></tr></thead>
      <tbody>{product.garmentParts.map((part, index) => <tr key={part.part + index}>
        <th scope="row">{part.part}</th><td>{part.composition?.map(row => row.pct + '% ' + row.fiberId).join(', ') ?? 'Unknown or incomplete'}</td>
      </tr>)}</tbody>
    </table></div>
    <h3>Reverse Alchemy</h3>
    {verified ? <form className="stack" onSubmit={transfer}>
      <p>The draft will use the declared shell percentages. Review the editable fields and schematic weave settings before transfer.</p>
      <Field label={'Structure' + (structure ? ' (reported)' : ' (design default)')} id={id + 'structure'}>
        <select id={id + 'structure'} value={choices.structure} onChange={e => choice('structure', e.target.value)}>
          {Structures.options.map(value => <option key={value}>{value}</option>)}
        </select>
      </Field>
      <Field label={'Pattern' + (pattern ? ' (reported)' : ' (design default)')} id={id + 'pattern'}>
        <select id={id + 'pattern'} value={choices.pattern} onChange={e => choice('pattern', e.target.value)}>
          {PatternKind.options.map(value => <option key={value}>{value}</option>)}
        </select>
      </Field>
      <Field label={'Color' + (product.colorHex ? ' (reported)' : ' (design default)')} id={id + 'color'}>
        <input id={id + 'color'} type="color" value={choices.color} onChange={e => choice('color', e.target.value)} />
      </Field>
      <Field label="Draft mannequin" id={id + 'model'}><select id={id + 'model'} value={choices.modelId}
        onChange={event => choice('modelId', event.target.value)}>
        <option>dress</option><option>blazer</option><option>skirt</option>
      </select></Field>
      <label className="actions"><input type="checkbox" checked={approved} onChange={e => setApproved(e.target.checked)} />Approve draft transfer</label>
      <div className="actions">
        <Button type="submit" value="wardrobe" disabled={!approved}>Save draft in Wardrobe</Button>
        <Button type="submit" variant="quiet" disabled={!approved}>Transfer to Fabric Studio</Button>
      </div>
      {error && <ErrorState error={error} />}
    </form> : <p>Transfer is unavailable because the source does not specify a complete shell composition.</p>}
  </div>
}
