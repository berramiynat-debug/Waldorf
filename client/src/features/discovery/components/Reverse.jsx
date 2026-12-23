import { useId, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { CatalogOrigin, FabricSpec, PatternKind, Structures } from '@waldorf/contracts'
import { useWorkspace } from '../../../app/WorkspaceProvider.jsx'
import { ClothCanvas } from '../../material/ClothCanvas.jsx'
import { Button, ErrorState, Field, SourceBadge } from '../../../ui/index.jsx'

export function Reverse({ product, catalogOrigin }) {
  const origin = CatalogOrigin.safeParse(catalogOrigin).data
  const verified = origin?.productId === product.id ? origin.composition : null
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
      modelId: choices.modelId, use: null, targetGsm: null, sources: [product.source], catalogOrigin: origin,
    })
    if (!spec.success) { setError('The draft failed contract validation. Please check your selections.'); return }
    setDraft('fabric', spec.data)
    navigate(event.nativeEvent.submitter?.value === 'wardrobe' ? '/wardrobe?draft=fabric' : '/fabric')
  }
  const percentages = rows => rows.map(row => row.pct + '% ' + row.fiberId).join(', ')
  return <div className="reverse">
    <section className="stack" aria-labelledby={id + 'source'}>
      <h3 id={id + 'source'}>Source</h3>
      <p><a href={product.url} target="_blank" rel="noreferrer">Open catalog source</a><br /><SourceBadge source={product.source} /></p>
      <dl className="facts">
        {product.garmentParts.map((part, index) => <div key={part.part + index}><dt>{part.part}</dt>
          <dd>{part.composition ? percentages(part.composition) : 'Unknown or incomplete'}</dd></div>)}
        <div><dt>Category</dt><dd>{product.category || 'Unreported'}</dd></div>
        <div><dt>Recorded price</dt><dd>{product.price !== null && product.currency ? product.price + ' ' + product.currency : 'Unreported'}</dd></div>
        <div><dt>Recorded availability</dt><dd>{typeof product.stock === 'boolean' ?
          (product.stock ? 'In stock' : 'Out of stock') : 'Unreported'}</dd></div>
      </dl>
      <p className="muted">Compositions are declared by the seller. Prices and availability may have changed since collection.</p>
    </section>
    <section className="stack" aria-labelledby={id + 'draft'}>
      <h3 id={id + 'draft'}>New draft <span className="muted">Reverse Alchemy</span></h3>
      {verified ? <form className="stack" onSubmit={transfer}>
        <ClothCanvas width={420} height={150} repeat={150} thread={4} pinked className="cloth-swatch" spec={{ structure: choices.structure,
          weave: { rows: 2, cols: 2, cells: [0, 1, 1, 0], warpColor: choices.color, weftColor: '#354C41' },
          pattern: { kind: choices.pattern, colors: [choices.color], scale: 1, angleDeg: 0, repeat: 1 } }} />
        <p>{percentages(verified)}, copied from the declared shell. The weave drawing is schematic. Review the fields before transfer.</p>
        <div className="reverse-fields">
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
        </div>
        <label className="actions"><input type="checkbox" checked={approved} onChange={e => setApproved(e.target.checked)} />Approve draft transfer</label>
        <div className="actions">
          <Button type="submit" value="wardrobe" disabled={!approved}>Save draft in Wardrobe</Button>
          <Button type="submit" variant="quiet" disabled={!approved}>Transfer to Fabric Studio</Button>
        </div>
        {error && <ErrorState error={error} />}
      </form> : <p>Transfer requires a complete, verified shell composition from a published source.</p>}
    </section>
  </div>
}
