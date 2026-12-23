import { lazy, Suspense, useEffect, useState, useTransition } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { defaultWeights, dimensions, Id, MatchInput, PatternKind } from '@waldorf/contracts'
import { useWorkspace } from '../../app/WorkspaceProvider.jsx'
import { api } from '../../services/apiClient.js'
import { useApiResource, useCatalogMarket, useDebouncedPath } from '../../services/useApiResource.js'
import { Button, Dialog, EmptyState, ErrorState, Field, LoadingState, PageShell, SourceBadge } from '../../ui/index.jsx'
import { DesignForm, summarizeSpec } from '../platform/components/DesignForm.jsx'
import { ClothCanvas } from '../material/ClothCanvas.jsx'
import { Reverse } from './components/Reverse.jsx'
import './discovery.css'

const vision = Object.fromEntries([
  ['Mirror', 'MirrorPanel'], ['Label Decoder', 'LabelDecoderPanel'], ['Chromatic Extraction', 'ChromaticExtractionPanel'],
].map(([name, exported]) => [name, lazy(() => import('../vision/index.js').then(module => ({ default: module[exported] })))]))

function Results({ values, inspect, heading }) {
  if (!values.length) return null
  return <section aria-label={heading}><h3>{heading}</h3>
    {values.map(item => <div className="match-row" key={item.id}>
      <dl className="match-figures">
        <div><dt>Score</dt><dd>{item.score === null ? <span className="figure-missing">Score unavailable</span> :
          <><span className="figure-number">{item.score.toFixed(2)}</span> / 100</>}</dd></div>
        <div><dt>Coverage</dt><dd><span className="figure-number">{(item.coverage * 100).toFixed(0)}</span>%</dd></div>
      </dl>
      <div>
        <Button variant="text" onClick={() => inspect(item.id)}>Review matched product {item.source.externalId}</Button>
        <p><SourceBadge source={item.source} /></p>
        <details><summary>Score breakdown</summary><ul>{item.breakdown.map(part => <li key={part.key}>
          {part.key} · weight {part.weight} · {part.score === null ? 'unknown' : part.score.toFixed(2)}
        </li>)}</ul></details>
      </div>
    </div>)}
  </section>
}

function MaterialMatches({ spec, market, filters, library, onOpen }) {
  const [weights, setWeights] = useState(defaultWeights)
  const [request, setRequest] = useState(null)
  const [state, setState] = useState({})
  const [editing, setEditing] = useState(false)
  const { setDraft } = useWorkspace()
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
      spec, market, weights, page: 1, limit: 20,
      filters,
    })
    if (parsed.success) { setState({ loading: true }); setRequest(parsed.data) }
    else setState({ error: parsed.error.issues[0]?.path.includes('currency') ?
      'Choose a currency for the price ceiling.' : 'Check your filters and keep at least one active weight.' })
  }
  function changePage(page = request.page) {
    setState({ loading: true })
    setRequest(current => ({ ...current, page }))
  }
  return <section className="discovery-split"><div className="stack">
    <h2>Material DNA</h2>
    {spec && <ClothCanvas spec={spec} width={360} height={200} repeat={200} thread={4} pinked className="cloth-swatch" label="Your fabric draft" />}
    {spec ? <p>{summarizeSpec('fabric', spec)}</p> : <p>Describe a fabric and its blend to compare it with licensed products.</p>}
    <div className="actions">
      <Button variant={spec ? 'text' : 'primary'} onClick={() => setEditing(true)}>{spec ? 'Edit fabric draft' : 'Create fabric draft'}</Button>
      {spec && <Link to="/wardrobe?draft=fabric">Save draft in Wardrobe</Link>}
    </div>
    {editing && <Dialog open title="Fabric draft" onClose={() => setEditing(false)}>
      {library.loading && <LoadingState>Loading verified fibers…</LoadingState>}
      {library.error && <ErrorState error={library.error} onRetry={library.reload} />}
      {library.data && <DesignForm kind="fabric" draft={spec} fibers={library.data.fibers} draftOnly onSave={({ spec: draft }) => {
        setDraft('fabric', draft)
        setRequest(null)
        setState({})
        setEditing(false)
      }} />}
    </Dialog>}
    {spec && <form className="stack" onSubmit={submit}>
      <details><summary>Adjust weights</summary><div className="weight-list">{dimensions.map(key =>
        <Field key={key} label={key + ' weight'} id={'weight-' + key}><input id={'weight-' + key} type="number" min="0" max="1000000"
          value={weights[key]} onChange={e => { setWeights(current => ({ ...current, [key]: Number(e.target.value) })); setRequest(null); setState({}) }} /></Field>)}</div>
      </details>
      <div><Button type="submit">Find matches</Button></div>
    </form>}
  </div>
  <div className="stack">
    {!spec && <EmptyState>Create a fabric draft with a complete composition. Its closest products will appear here.</EmptyState>}
    {spec && !state.data && !state.loading && !state.error && <EmptyState>Find matches to compare this fabric with the catalog. Market and filters below apply.</EmptyState>}
    {state.loading && <LoadingState>Matching…</LoadingState>}
    {state.error && <ErrorState error={state.error} onRetry={request ? () => changePage() : undefined} />}
    {state.data && <>
      <p role="status">{state.data.totalCandidates} catalog candidates</p>
      {state.data.totalCandidates === 0 && <EmptyState>No licensed products meet the filters. Remove a filter or change the market.</EmptyState>}
      <Results heading="Reliable coverage" values={state.data.matches} inspect={onOpen} />
      <Results heading="Low coverage" values={state.data.lowCoverage} inspect={onOpen} />
      {state.data.totalCandidates > request.limit && <div className="actions" aria-label="Material match pages">
        <Button variant="text" disabled={request.page <= 1} onClick={() => changePage(request.page - 1)}>Previous match page</Button>
        <p>Match page {request.page} of {Math.ceil(state.data.totalCandidates / request.limit)}</p>
        <Button variant="text" disabled={request.page * request.limit >= state.data.totalCandidates}
          onClick={() => changePage(request.page + 1)}>Next match page</Button>
      </div>}
    </>}
  </div></section>
}

export default function Discovery() {
  const { market, setMarket, markets, loading: loadingMarkets } = useCatalogMarket()
  const [scope, setScope] = useState('fashion')
  const [colorHex, setColorHex] = useState('')
  const [values, change] = useState({ maxPrice: '', currency: '', pattern: '', exclude: [] })
  const library = useApiResource('/library')
  const [search, setSearch] = useState('')
  const [brand, setBrand] = useState('')
  const [category, setCategory] = useState('')
  const [page, setPage] = useState(1)
  const [searchParams, setSearchParams] = useSearchParams()
  const productId = Id.safeParse(searchParams.get('product')).data
  const [panel, setPanel] = useState(null)
  const [pending, transition] = useTransition()
  const { fabricDraft } = useWorkspace()
  const validMarket = /^[A-Z]{2}$/.test(market)
  const validCurrency = (!values.currency && !values.maxPrice) || /^[A-Z]{3}$/i.test(values.currency)
  const validPrice = !values.maxPrice || Number(values.maxPrice) >= 0
  const validColor = !colorHex || /^#[a-f0-9]{6}$/i.test(colorHex)
  const validSearch = search.trim().length <= 120 || /^https:\/\//i.test(search.trim())
  const validQuery = validMarket && validCurrency && validPrice && validColor && validSearch
  const matchFilters = {
    scope, brand: brand.trim() || undefined, category: category.trim() || undefined,
    maxPrice: values.maxPrice ? Number(values.maxPrice) : undefined, currency: values.currency || undefined,
    pattern: values.pattern || undefined, excludeFibers: values.exclude.length ? values.exclude : undefined,
    colorHex: colorHex || undefined,
  }
  const params = new URLSearchParams({ market, page })
  for (const [key, value] of Object.entries(matchFilters)) {
    if (value !== undefined) params.set(key, String(value))
  }
  if (search.trim()) params.set('q', search.trim())
  const path = validQuery && !loadingMarkets ? '/products?' + params : null
  const debounced = useDebouncedPath(path)
  const listing = useApiResource(debounced)
  const total = listing.meta?.total ?? 0

  function field(key, value) {
    change(current => ({ ...current, [key]: value }))
    transition(() => setPage(1))
  }

  function open(id) {
    const next = new URLSearchParams(searchParams)
    if (id) next.set('product', id)
    else next.delete('product')
    setSearchParams(next, { replace: true })
  }

  const product = useApiResource(productId ? '/products/' + productId : null)
  const Vision = vision[panel]

  return <PageShell room="sage">
    <header className="discovery-head">
      <div><h1>Fashion Discovery</h1><p className="muted">Compare the known material details of licensed catalog records.</p></div>
      <section aria-labelledby="vision-tools"><h2 id="vision-tools">Vision tools</h2><div className="actions">{Object.keys(vision).map(name =>
        <Button variant="text" key={name} onClick={() => setPanel(name)}>{name}</Button>)}</div></section>
    </header>
    {validQuery && !loadingMarkets && <MaterialMatches key={JSON.stringify([market, matchFilters])} spec={fabricDraft}
      market={market} filters={matchFilters} library={library} onOpen={open} />}
    <section className="section-rule discovery-split"><div className="stack">
      <h2>Catalog</h2>
      <div className="stack">
        <Field label="Market code" id="catalog-market" error={!validMarket ? 'Enter a two-letter market code.' : undefined}>
          <input id="catalog-market" aria-invalid={!validMarket} aria-describedby={!validMarket ? 'catalog-market-error' : undefined}
            value={market} list="catalog-markets" maxLength={2}
            onChange={event => { setMarket(event.target.value.toUpperCase()); setPage(1) }} />
          <datalist id="catalog-markets">{markets.map(code => <option key={code} value={code} />)}</datalist>
        </Field>
        <Field label="Search products or paste an indexed URL" id="catalog-query"
          error={validSearch ? undefined : 'Use up to 120 characters or an exact HTTPS URL.'}>
          <input type="search" id="catalog-query" aria-invalid={!validSearch}
          value={search} maxLength={1000} onChange={e => { setSearch(e.target.value); transition(() => setPage(1)) }} /></Field>
        <Field label="Archive" id="catalog-scope"><select id="catalog-scope" value={scope}
          onChange={e => { setScope(e.target.value); setBrand(''); setCategory(''); setPage(1) }}>
          <option value="fashion">Fashion</option><option value="home">Home textiles</option>
        </select></Field>
        <Field label="Exact reported color (HEX)" id="catalog-color"
          error={validColor ? undefined : 'Use a six-digit HEX value, such as #681F35.'}>
          <input id="catalog-color" placeholder="#681F35" maxLength={7} value={colorHex} onChange={e => {
            setColorHex(e.target.value); transition(() => setPage(1))
          }} />
        </Field>
        <Field label="Brand" id="catalog-brand"><input id="catalog-brand" list="catalog-brands" maxLength={120}
          value={brand} onChange={e => { setBrand(e.target.value); transition(() => setPage(1)) }} /></Field>
        <Field label="Category" id="catalog-category"><input id="catalog-category" list="catalog-categories" maxLength={120}
          value={category} onChange={e => { setCategory(e.target.value); transition(() => setPage(1)) }} /></Field>
      </div>
      <details><summary>Price, pattern and fibers</summary>
      <div className="stack">
        <Field label="Maximum price" id="max-price" error={validPrice ? undefined : 'Use a nonnegative price.'}><input type="number" min="0" step=".01" id="max-price"
          value={values.maxPrice} onChange={e => field('maxPrice', e.target.value)} /></Field>
        <Field label="Currency" id="currency" error={validCurrency ? undefined : 'Choose a three-letter currency for the price ceiling.'}><input id="currency" maxLength={3} placeholder="TRY"
          value={values.currency} onChange={e => field('currency', e.target.value)} /></Field>
        <Field label="Required pattern" id="match-pattern"><select id="match-pattern" value={values.pattern} onChange={e => field('pattern', e.target.value)}>
          <option value="">Any pattern</option>{PatternKind.options.map(value => <option key={value}>{value}</option>)}
        </select></Field>
        <Field label="Exclude fibers" id="match-fibers"><select multiple id="match-fibers" value={values.exclude}
          onChange={e => field('exclude', Array.from(e.target.selectedOptions, item => item.value))}>
          {library.data?.fibers.map(fiber => <option key={fiber.id} value={fiber.id}>{fiber.name}</option>)}
        </select></Field>
      </div>
      </details>
      <datalist id="catalog-brands">{listing.meta?.brands.filter(item => item.value).map(item =>
        <option key={item.value} value={item.value} label={item.count + ' archived products'} />)}</datalist>
      <datalist id="catalog-categories">{listing.meta?.categories.filter(item => item.value).map(item =>
        <option key={item.value} value={item.value} label={item.count + ' archived products'} />)}</datalist>
    </div>
    <div className="stack">
      {!validQuery ? <EmptyState>Correct the marked filter to load the catalog.</EmptyState> : (loadingMarkets || pending || path !== debounced || listing.loading) ? <LoadingState /> : listing.error ?
        <ErrorState error={listing.error} onRetry={listing.reload} /> : <>
        <p role="status">{total} {total === 1 ? 'result' : 'results'} · {listing.meta?.archiveTotal ?? 0} in the {scope} archive</p>
        {listing.meta?.dataVersions?.length > 0 && <p>Data versions {listing.meta.dataVersions.join(', ')}{listing.meta.moreVersions ? ' and more' : ''}</p>}
        {listing.meta?.archiveTotal > 0 && <details><summary>Archive counts by brand and category</summary>
          <div className="cards">
            <ul aria-label="Brand counts">{listing.meta.brands.map(({ value, count }) =>
              <li key={value ?? 'unknown'}>{value ?? 'Unreported'} · {count}</li>)}</ul>
            <ul aria-label="Category counts">{listing.meta.categories.map(({ value, count }) =>
              <li key={value ?? 'unknown'}>{value ?? 'Unreported'} · {count}</li>)}</ul>
          </div></details>}
        {!listing.data?.length && <EmptyState>{listing.meta?.archiveTotal ?
          'No licensed catalog records match these filters. Remove one to see more.' :
          `No licensed catalog records are available in ${market} for this archive.`}</EmptyState>}
        <div className="catalog-list">{listing.data?.map(item => <article key={item.id}>
          <h3>{item.name}</h3><p>{item.brand} · {item.category || 'Unreported category'}</p>
          <p>{item.price === null || !item.currency ? 'Price unavailable' : 'Recorded price · ' + item.price + ' ' + item.currency}</p>
          {typeof item.stock === 'boolean' && <p>{item.stock ? 'In stock at collection' : 'Out of stock at collection'}</p>}
          <SourceBadge source={item.source} />
          <Button variant="text" onClick={() => open(item.id)}>View product</Button>
        </article>)}</div>
      </>}
      {validQuery && listing.meta?.total > listing.meta?.limit && <div className="actions">
        <Button variant="text" disabled={page <= 1} onClick={() => setPage(value => value - 1)}>Previous page</Button>
        <p>Page {page}</p>
        <Button variant="text" disabled={page * listing.meta.limit >= listing.meta.total} onClick={() => setPage(value => value + 1)}>Next page</Button>
      </div>}
    </div></section>
    <Dialog className="dialog-wide" open={Boolean(productId)} title={product.data?.name || 'Product details'} onClose={() => open(null)}>
      {product.loading && <LoadingState />}
      {product.error && <ErrorState error={product.error} onRetry={product.reload} />}
      {product.data && <Reverse key={product.data.id} product={product.data} catalogOrigin={product.meta?.catalogOrigin} />}
    </Dialog>
    <Dialog open={Boolean(panel)} title={panel ?? 'Vision tool'} onClose={() => setPanel(null)}>
      {Vision && <Suspense fallback={<LoadingState />}><Vision /></Suspense>}
    </Dialog>
  </PageShell>
}
