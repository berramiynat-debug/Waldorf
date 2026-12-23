import { useEffect, useState } from 'react'
import { Button, EmptyState, ErrorState, LoadingState } from '../../ui/index.jsx'
import { apiEnvelope } from '../../services/apiClient.js'
import { permittedFibers } from './Fibers.jsx'

/** Measured knitting records from the library archive. */
export function TechnicalSamples({ library }) {
  const fibers = permittedFibers(library)
  const [fiber, setFiber] = useState('')
  const [construction, setConstruction] = useState('')
  const [request, setRequest] = useState(null)
  const [result, setResult] = useState(null)
  const [error, setError] = useState(null)
  useEffect(() => {
    if (!request) return
    const controller = new AbortController()
    const query = new URLSearchParams({ limit: '8', page: String(request.page) })
    if (request.fiber) query.set('fiberId', request.fiber)
    if (request.construction) query.set('construction', request.construction)
    apiEnvelope('/library/technical-samples?' + query, { signal: controller.signal }).then(next => {
      if (!controller.signal.aborted) setResult(next)
    }).catch(problem => { if (!controller.signal.aborted) setError(problem) })
    return () => controller.abort()
  }, [request])

  function search(page, term = { fiber, construction }) {
    setError(null)
    setResult(null)
    setRequest({ ...term, page })
  }
  return <details className="material-archive"><summary>Technical samples</summary>
    <section className="stack" aria-label="Sample archive">
    <form className="material-form-grid" onSubmit={event => { event.preventDefault(); search(1) }}>
      <label>Sample fiber<select value={fiber} onChange={event => setFiber(event.target.value)}>
        <option value="">All permitted fibers</option>{fibers.map(row => <option key={row.id} value={row.id}>{row.name}</option>)}
      </select></label>
      <label>Construction code<input value={construction} maxLength={80} placeholder="e.g. jersey"
        pattern="[a-z0-9]+(?:-[a-z0-9]+)*" onChange={event => setConstruction(event.target.value)} /></label>
      <Button type="submit" variant="quiet">Search samples</Button>
    </form>
    {request && !result && !error && <LoadingState>Searching technical samples…</LoadingState>}
    {error && <ErrorState error={error} onRetry={() => search(request.page, request)} />}
    {result && <div className="stack">
      <p>{result.meta?.total ?? result.data.length} technical samples</p>
      {result.meta?.source && <p>
        {result.meta.source.title} · {result.meta.source.author} · v{result.meta.source.version} · {result.meta.source.license}{' '}
        {result.meta.source.url && <a href={result.meta.source.url} target="_blank" rel="noreferrer">Open dataset source</a>}
      </p>}
      {!result.data.length ? <EmptyState>No samples match these filters.</EmptyState> :
        <div className="table-scroll"><table><thead><tr><th scope="col">Construction</th><th scope="col">Fiber evidence</th>
          <th scope="col">GSM (g/m²)</th></tr></thead><tbody>{result.data.map(row => <tr key={row.id}>
          <th scope="row">{row.constructionLabel}</th><td>{row.compositionPercentages?.map(item => item.fiberId + ' ' + item.pct + '%').join(', ') ||
            row.fiberIds.join(', ') || 'Unavailable'}</td><td>{row.gsm ?? 'Unavailable'}</td></tr>)}</tbody></table></div>}
      <div className="actions">
        <Button variant="quiet" disabled={request.page === 1} onClick={() => search(request.page - 1, request)}>Previous samples</Button>
        <Button variant="quiet" disabled={!result.meta || request.page * 8 >= result.meta.total || request.page >= 10000}
          onClick={() => search(request.page + 1, request)}>Next samples</Button>
      </div>
    </div>}
    </section>
  </details>
}
