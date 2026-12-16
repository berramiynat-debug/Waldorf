import { useEffect, useRef, useState } from 'react'
import { Button, EmptyState, ErrorState, LoadingState, SourceBadge } from '../../ui/index.jsx'
import { apiEnvelope } from '../../services/apiClient.js'
import { blendTotal, checkBlend, matchesCatalogBlend, moveFiber, normalizeBlend, MAX_FIBERS } from './blend.js'

export function Fibers({ draft, edit, library }) {
  const drag = useRef(null)
  const [query, setQuery] = useState('')
  const [notice, setNotice] = useState('')
  const rows = draft.composition
  const allowed = (library?.fibers ?? []).filter(row => row.sources.some(source => source.rights === 'allowed'))
  const byId = new Map(allowed.map(fiber => [fiber.id, fiber]))
  const search = query.trim().toLocaleLowerCase()
  const options = allowed.filter(row => [row.name, row.id, ...row.synonyms].some(value => value.toLocaleLowerCase().includes(search)))
  const issue = checkBlend(rows, library ? byId : null)
  const catalogBlendChanged = draft.catalogOrigin && !matchesCatalogBlend(rows, draft.catalogOrigin.composition)

  function changeRows(update) {
    setNotice('')
    edit(current => ({ ...current, composition: update(current.composition) }))
  }
  function add(fiberId) {
    if (!byId.has(fiberId)) return
    changeRows(previous => previous.length >= MAX_FIBERS || previous.some(row => row.fiberId === fiberId) ? previous :
      [...previous, { fiberId, pct: String(previous.length ? Math.max(0, 100 - blendTotal(previous)) : 100), locked: false }])
  }
  function update(index, changes) {
    changeRows(previous => previous.map((row, i) => i === index ? { ...row, ...changes } : row))
  }
  function reorder(from, to) {
    changeRows(previous => moveFiber(previous, from, to))
  }
  function drop(event, to) {
    event.preventDefault()
    const item = drag.current
    drag.current = null
    if (!item) return
    if (item.from !== undefined) reorder(item.from, to)
    else add(item.fiberId)
  }

  return <div className="material-editor-grid">
    <section className="material-workbench stack" aria-label="Fiber library">
      <h3>Textile Library</h3>
      <label>Find a fiber<input type="search" value={query} onChange={event => setQuery(event.target.value)} /></label>
      {library && !options.length && <EmptyState>No permitted fibers match this search.</EmptyState>}
      <ul className="material-fiber-list">
        {options.map(item => <li key={item.id} draggable
          onDragStart={event => { drag.current = { fiberId: item.id }; event.dataTransfer.setData('text/plain', item.name) }}
          onDragEnd={() => { drag.current = null }}>
          <div><strong>{item.name}</strong><small>{item.type}</small></div>
          <Button variant="quiet" aria-label={'Add ' + item.name} disabled={rows.some(row => row.fiberId === item.id) ||
            rows.length >= MAX_FIBERS} onClick={() => add(item.id)}>Add</Button>
          <details><summary>Source</summary>{item.sources.filter(source => source.rights === 'allowed').map(source =>
            <p key={source.provider + source.externalId}><SourceBadge source={source} />{' '}
              {source.url && <a href={source.url} target="_blank" rel="noreferrer">Open reference</a>}</p>)}</details>
        </li>)}
      </ul>
    </section>
    <section className="material-workbench stack" aria-label="Composition" onDragOver={event => event.preventDefault()}
      onDrop={event => drop(event, rows.length - 1)}>
      <div className="section-heading"><h3>Blend</h3><output aria-live="polite">{blendTotal(rows).toFixed(2)}%</output></div>
      {!rows.length && <EmptyState>Add or drag a fiber from the library.</EmptyState>}
      <ol className="material-blend-list">
        {rows.map((row, i) => {
          const name = byId.get(row.fiberId)?.name ?? row.fiberId
          return <li key={row.fiberId} onDragOver={event => event.preventDefault()}
            onDrop={event => { event.stopPropagation(); drop(event, i) }}>
            <div className="section-heading"><strong>{name}</strong>
              <span className="material-drag" draggable aria-hidden="true" onDragStart={event => {
                drag.current = { from: i }; event.dataTransfer.setData('text/plain', name)
              }} onDragEnd={() => { drag.current = null }}>↕</span></div>
            <div className="material-fiber-inputs">
              <label>{name} percentage<input inputMode="decimal" value={row.pct} maxLength={6}
                disabled={row.locked} onChange={event => update(i, { pct: event.target.value })} /></label>
              <label>{name} slider<input type="range" min="0.01" max="100" step="0.01" disabled={row.locked}
                value={Math.min(100, Math.max(0.01, Number(row.pct) || 0.01))}
                onChange={event => update(i, { pct: event.target.value })} /></label>
            </div>
            <div className="actions">
              <label><input type="checkbox" checked={row.locked} onChange={event => update(i, { locked: event.target.checked })} /> Lock {name}</label>
              <Button variant="quiet" aria-label={'Move ' + name + ' up'} disabled={i === 0} onClick={() => reorder(i, i - 1)}>↑</Button>
              <Button variant="quiet" aria-label={'Move ' + name + ' down'} disabled={i === rows.length - 1} onClick={() => reorder(i, i + 1)}>↓</Button>
              <Button variant="quiet" aria-label={'Remove ' + name} onClick={() => changeRows(previous => previous.filter((_, index) => index !== i))}>Remove</Button>
            </div>
          </li>
        })}
      </ol>
      <p role="status">{issue || 'Composition is complete.'}</p>
      {notice && <ErrorState error={notice} />}
      <Button variant="quiet" disabled={!rows.some(row => !row.locked)} onClick={() => {
        try { const next = normalizeBlend(rows); changeRows(() => next) }
        catch (error) { setNotice(error.message) }
      }}>Normalize unlocked fibers</Button>
      <div className="material-form-grid">
        <label>Target GSM (g/m²)<input inputMode="decimal" maxLength={12} value={draft.targetGsm}
          onChange={event => edit({ targetGsm: event.target.value })} /></label>
        <label>Intended use<input maxLength={100} value={draft.use} onChange={event => edit({ use: event.target.value })} /></label>
        <label>Width (mm, local draft)<input inputMode="decimal" maxLength={12} value={draft.widthMm}
          onChange={event => edit({ widthMm: event.target.value })} /></label>
        <label>Finish (local draft)<input maxLength={100} value={draft.finish} onChange={event => edit({ finish: event.target.value })} /></label>
      </div>
      {draft.catalogOrigin && <details>
        <summary>{catalogBlendChanged ? 'Modified blend · Original catalog evidence' : 'Original catalog evidence'}</summary>
        {catalogBlendChanged && <p>The current blend differs from the original catalog composition shown below.</p>}
        <p>{draft.catalogOrigin.composition.map(row => row.fiberId + ' ' + row.pct + '%').join(', ')}</p>
        <p>Data version {draft.catalogOrigin.dataVersion}</p>
        <SourceBadge source={draft.catalogOrigin.source} />{' '}
        {draft.catalogOrigin.source.url && <a href={draft.catalogOrigin.source.url} target="_blank" rel="noreferrer">Open original source</a>}
      </details>}
      {draft.labelOrigin && <details><summary>Original reviewed label</summary>
        <p>{draft.labelOrigin.sourceRef}</p>
        <p>{draft.labelOrigin.composition.map(row => row.fiberId + ' ' + row.pct + '%').join(', ')}</p>
      </details>}
    </section>
    <TechnicalSamples fibers={allowed} />
  </div>
}

function TechnicalSamples({ fibers }) {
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
  return <section className="material-workbench material-span stack" aria-label="Sample archive">
    <h3>Technical samples</h3>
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
}
