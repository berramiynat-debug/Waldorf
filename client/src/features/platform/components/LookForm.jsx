import { useId, useState } from 'react'
import { LookInput } from '@waldorf/contracts'
import { useApiResource, useCatalogMarket, useDebouncedPath } from '../../../services/useApiResource.js'
import { Button, ErrorState, Field, LoadingState } from '../../../ui/index.jsx'

export function LookForm({ look, designs, onSave }) {
  const id = useId()
  const [values, setValues] = useState(() => look ? Object.fromEntries(
    Object.keys(LookInput.shape).map(key => [key, look[key]]),
  ) : { name: '', fabricRevisionId: '', fragranceRevisionId: null, modelId: 'dress', productRefs: [] })
  const [status, setStatus] = useState({})
  const [search, setSearch] = useState('')
  const { market, setMarket, markets, loading: loadingMarkets } = useCatalogMarket()
  const [page, setPage] = useState(1)
  const [names, setNames] = useState({})
  const validMarket = /^[A-Z]{2}$/.test(market)
  const query = new URLSearchParams({ market, scope: 'fashion', page })
  if (search.trim()) query.set('q', search.trim())
  const path = validMarket && !loadingMarkets ? '/products?' + query : null
  const debounced = useDebouncedPath(path)
  const products = useApiResource(debounced)
  const pendingProducts = validMarket && (loadingMarkets || path !== debounced || products.loading)
  const results = validMarket && !pendingProducts ? products.data ?? [] : []
  const choicesById = new Map([...values.productRefs.map(key => ({ id: key, name: names[key] ?? 'Linked product · ' + key })),
    ...results].map(product => [product.id, product]))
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
      <div className="cards">
        <Field label="Product market" id={id + 'market'} error={validMarket ? undefined : 'Enter a two-letter market code.'}>
          <input id={id + 'market'} value={market} list={id + 'markets'} maxLength={2} onChange={event => {
            setMarket(event.target.value.toUpperCase()); setPage(1)
          }} />
          <datalist id={id + 'markets'}>{markets.map(code => <option key={code} value={code} />)}</datalist>
        </Field>
        <Field label="Search catalog products" id={id + 'products'}>
          <input type="search" id={id + 'products'} value={search} maxLength={120} onChange={event => {
            setSearch(event.target.value); setPage(1)
          }} />
        </Field>
      </div>
      {pendingProducts && <LoadingState />}
      {validMarket && !pendingProducts && (products.error ? <ErrorState error={products.error} onRetry={products.reload} /> :
        <p role="status">{products.meta?.total ? products.meta.total + ' products found' :
          products.meta?.archiveTotal ? 'No licensed products match this search.' : `No licensed products are available in ${market}.`}</p>)}
      {[...choicesById.values()].map(product =>
        <label className="actions" key={product.id}><input type="checkbox" checked={values.productRefs.includes(product.id)}
          onChange={event => {
            if (event.target.checked) setNames(current => ({ ...current, [product.id]: product.name }))
            change({ productRefs: event.target.checked ? [...values.productRefs, product.id] :
              values.productRefs.filter(key => key !== product.id) })
          }} />{product.name}</label>)}
      {validMarket && !pendingProducts && products.meta?.total > products.meta?.limit && <div className="actions">
        <Button variant="quiet" disabled={page <= 1} onClick={() => setPage(current => current - 1)}>Previous product page</Button>
        <span>Page {page}</span>
        <Button variant="quiet" disabled={page * products.meta.limit >= products.meta.total}
          onClick={() => setPage(current => current + 1)}>Next product page</Button>
      </div>}
    </fieldset>
    {status.error && <ErrorState error={status.error} />}
    <Button type="submit" disabled={status.pending}>Save look</Button>
  </form>
}
