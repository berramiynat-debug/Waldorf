import { lazy, Suspense, useEffect, useState, useTransition } from 'react'
import { Link } from 'react-router-dom'
import { defaultWeights, dimensions, MatchInput, PatternKind } from '@waldorf/contracts'
import { useWorkspace } from '../../app/WorkspaceProvider.jsx'
import { api } from '../../services/apiClient.js'
import { useApiResource } from '../../services/useApiResource.js'
import { Button, Dialog, EmptyState, ErrorState, Field, LoadingState, PageShell, Panel, RoomHeader, SourceBadge } from '../../ui/index.jsx'
import { Reverse } from './components/Reverse.jsx'

const vision = Object.fromEntries([
  ['Mirror', 'MirrorPanel'], ['Label Decoder', 'LabelDecoderPanel'], ['Chromatic Extraction', 'ChromaticExtractionPanel'],
].map(([name, exported]) => [name, lazy(() => import('../vision/index.js').then(module => ({ default: module[exported] })))]))

function useDebouncedPath(path) {
  const [value, set] = useState(path)
  useEffect(() => {
    const timer = setTimeout(() => set(path), 250)
    return () => clearTimeout(timer)
  }, [path])
  return value
}

function Results({ values, inspect, heading }) {
  if (!values.length) return null
  return <section className="stack" aria-label={heading}><h3>{heading}</h3>
    {values.map(item => <div className="match-row stack" key={item.id}>
      <p><strong>{item.score === null ? 'Score unavailable' : item.score.toFixed(2) + ' / 100'}</strong>
        {' · ' + (item.coverage * 100).toFixed(0) + '% coverage'} · <SourceBadge source={item.source} /></p>
      <Button variant="quiet" onClick={() => inspect(item.id)}>Review matched product {item.source.externalId}</Button>
      <details><summary>Score breakdown</summary><ul>{item.breakdown.map(part => <li key={part.key}>
        {part.key} · weight {part.weight} · {part.score === null ? 'unknown' : part.score.toFixed(2)}
      </li>)}</ul></details>
    </div>)}
  </section>
}

function MaterialMatches({ spec, market, brand, category, onOpen }) {
  const { data: library } = useApiResource('/library')
  const [values, change] = useState({ maxPrice: '', currency: '', pattern: '', exclude: [] })
  const [weights, setWeights] = useState(defaultWeights)
  const [request, setRequest] = useState(null)
  const [state, setState] = useState({})
  useEffect(() => {
    if (!request) return
    const controller = new AbortController()
    const timer = setTimeout(() => {
      api('/matches/material', { method: 'POST', body: request, signal: controller.signal }).then(data => {
        if (!controller.signal.aborted) setState({ data })
      }).catch(error => {
        if (!controller.signal.aborted) setState({ error })
      })
    }, 250)
    return () => { clearTimeout(timer); controller.abort() }
  }, [request])

  function submit(event) {
    event.preventDefault()
    setRequest(null)
    const parsed = MatchInput.safeParse({
      spec, market, weights,
      filters: {
        brand: brand || undefined, category: category || undefined,
        maxPrice: values.maxPrice === '' ? undefined : Number(values.maxPrice), currency: values.currency || undefined,
        pattern: values.pattern || undefined, excludeFibers: values.exclude,
      },
    })
    if (parsed.success) { setState({ loading: true }); setRequest(parsed.data) }
    else setState({ error: parsed.error.issues[0]?.path.includes('currency') ?
      'Choose a currency for the price ceiling.' : 'Check your filters and keep at least one active weight.' })
  }
  function field(key, value) {
    change(previous => ({ ...previous, [key]: value }))
    setRequest(null)
    setState({})
  }
  return <Panel><h2>Material DNA</h2>
    {spec ? <form className="stack" onSubmit={submit}>
      <p>Match the workspace fabric draft against documented shell compositions.</p>
      <div className="cards">
        <Field label="Maximum price" id="max-price"><input type="number" min="0" step=".01" id="max-price"
          value={values.maxPrice} onChange={e => field('maxPrice', e.target.value)} /></Field>
        <Field label="Currency" id="currency"><input id="currency" maxLength={3} placeholder="TRY"
          value={values.currency} onChange={e => field('currency', e.target.value)} /></Field>
        <Field label="Required pattern" id="match-pattern"><select id="match-pattern" value={values.pattern} onChange={e => field('pattern', e.target.value)}>
          <option value="">Any pattern</option>{PatternKind.options.map(value => <option key={value}>{value}</option>)}
        </select></Field>
        <Field label="Exclude fibers" id="match-fibers"><select multiple id="match-fibers" value={values.exclude}
          onChange={e => field('exclude', Array.from(e.target.selectedOptions, item => item.value))}>
          {library?.fibers.map(fiber => <option key={fiber.id} value={fiber.id}>{fiber.name}</option>)}
        </select></Field>
      </div>
      <details><summary>Adjust weights</summary><div className="cards">{dimensions.map(key =>
        <Field key={key} label={key + ' weight'} id={'weight-' + key}><input id={'weight-' + key} type="number" min="0" max="1000000"
          value={weights[key]} onChange={e => { setWeights(current => ({ ...current, [key]: Number(e.target.value) })); setRequest(null); setState({}) }} /></Field>)}</div>
      </details>
      <Button type="submit">Find matches</Button>
      {state.loading && <LoadingState>Matching…</LoadingState>}
      {state.error && <ErrorState error={state.error} />}
      {state.data && <p role="status">{state.data.totalCandidates} eligible catalog records</p>}
    </form> : <EmptyState><Link to="/fabric">Create a fabric draft</Link> to activate matching.</EmptyState>}
    {state.data && <>
      {state.data.totalCandidates === 0 && <EmptyState>No licensed products meet the filters.</EmptyState>}
      <Results heading="Reliable coverage" values={state.data.matches} inspect={onOpen} />
      <Results heading="Low coverage" values={state.data.lowCoverage} inspect={onOpen} />
    </>}
  </Panel>
}

export default function Discovery() {
  const [market, setMarket] = useState('TR')
  const [search, setSearch] = useState('')
  const [brand, setBrand] = useState('')
  const [category, setCategory] = useState('')
  const [page, setPage] = useState(1)
  const [productId, open] = useState(null)
  const [panel, setPanel] = useState(null)
  const [pending, transition] = useTransition()
  const { fabricDraft } = useWorkspace()
  const validMarket = /^[A-Z]{2}$/.test(market)
  const filters = new URLSearchParams({ market: validMarket ? market : 'TR', page })
  if (search.trim()) filters.set('q', search.trim())
  if (brand.trim()) filters.set('brand', brand.trim())
  if (category.trim()) filters.set('category', category.trim())
  const path = '/products?' + filters
  const debounced = useDebouncedPath(path)
  const listing = useApiResource(debounced)
  const product = useApiResource(productId ? '/products/' + productId : null)
  const Vision = vision[panel]

  return <PageShell><RoomHeader title="Fashion Discovery" description="Compare the known material details of licensed catalog records." />
    <div className="stack"><Panel>
      <h2>Catalog</h2>
      <div className="cards">
        <Field label="Market code" id="catalog-market" error={!validMarket ? 'Enter a two-letter market code.' : undefined}>
          <input id="catalog-market" aria-invalid={!validMarket} aria-describedby={!validMarket ? 'catalog-market-error' : undefined}
            value={market} maxLength={2} onChange={event => { setMarket(event.target.value.toUpperCase()); setPage(1) }} />
        </Field>
        <Field label="Search products or paste an indexed URL" id="catalog-query"><input type="search" id="catalog-query"
          value={search} maxLength={120} onChange={e => { setSearch(e.target.value); transition(() => setPage(1)) }} /></Field>
        <Field label="Brand" id="catalog-brand"><input id="catalog-brand" maxLength={120}
          value={brand} onChange={e => { setBrand(e.target.value); transition(() => setPage(1)) }} /></Field>
        <Field label="Category" id="catalog-category"><input id="catalog-category" maxLength={120}
          value={category} onChange={e => { setCategory(e.target.value); transition(() => setPage(1)) }} /></Field>
      </div>
      {!validMarket ? null : (pending || path !== debounced || listing.loading) ? <LoadingState /> : listing.error ?
        <ErrorState error={listing.error} onRetry={listing.reload} /> : <>
        {!listing.data?.length && <EmptyState>{search || brand || category ?
          'No licensed catalog records match these filters.' : 'No licensed catalog records are available. Live catalog access is gated until an approved import.'}</EmptyState>}
        <div className="cards">{listing.data?.map(item => <article key={item.id} className="match-row stack">
          <h3>{item.name}</h3><p>{item.brand} · {item.category || 'Unreported category'}</p>
          <p>{item.price === null || !item.currency ? 'Price unavailable' : 'Recorded price · ' + item.price + ' ' + item.currency}</p>
          <SourceBadge source={item.source} />
          <Button onClick={() => open(item.id)}>View product</Button>
        </article>)}</div>
      </>}
      {validMarket && listing.meta?.total > listing.meta?.limit && <div className="actions">
        <Button variant="quiet" disabled={page <= 1} onClick={() => setPage(value => value - 1)}>Previous page</Button>
        <p>Page {page}</p>
        <Button variant="quiet" disabled={page * listing.meta.limit >= listing.meta.total} onClick={() => setPage(value => value + 1)}>Next page</Button>
      </div>}
    </Panel>
    {validMarket && <MaterialMatches key={market + '|' + brand.trim() + '|' + category.trim()} spec={fabricDraft}
      market={market} brand={brand.trim()} category={category.trim()} onOpen={open} />}
    <Panel><h2>Vision tools</h2><div className="actions">{Object.keys(vision).map(name =>
      <Button variant="quiet" key={name} onClick={() => setPanel(name)}>{name}</Button>)}</div></Panel></div>
    <Dialog open={Boolean(productId)} title={product.data?.name || 'Product details'} onClose={() => open(null)}>
      {product.loading && <LoadingState />}
      {product.error && <ErrorState error={product.error} onRetry={product.reload} />}
      {product.data && <Reverse key={product.data.id} product={product.data} />}
    </Dialog>
    <Dialog open={Boolean(panel)} title={panel ?? 'Vision tool'} onClose={() => setPanel(null)}>
      {Vision && <Suspense fallback={<LoadingState />}><Vision /></Suspense>}
    </Dialog>
  </PageShell>
}
