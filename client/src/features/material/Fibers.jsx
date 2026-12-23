import { useRef, useState } from 'react'
import { Button, EmptyState, ErrorState, SourceBadge } from '../../ui/index.jsx'
import { blendTotal, checkBlend, matchesCatalogBlend, moveFiber, normalizeBlend, remainingShare, MAX_FIBERS } from './blend.js'
import { fiberLook } from './fiberCloth.js'

export const permittedFibers = library =>
  (library?.fibers ?? []).filter(row => row.sources.some(source => source.rights === 'allowed'))

/** One hundred warp threads, one for each percent. Shares with decimals end inside a thread. */
function ThreadBar({ rows }) {
  let start = 0
  const bands = rows.map(row => {
    const share = blendTotal([row])
    start += share
    return { id: row.fiberId, x: start - share, share }
  })
  return <svg className="blend-bar" viewBox="0 0 100 10" preserveAspectRatio="none" aria-hidden="true">
    {bands.map(band => <rect key={band.id} x={band.x} width={band.share} height="10" fill={fiberLook(band.id).color} />)}
    {Array.from({ length: Math.min(100, Math.ceil(start)) }, (_, i) =>
      <rect key={i} x={i + 0.62} width="0.38" height="10" fill="#211c22" opacity={i % 2 ? 0.34 : 0.2} />)}
  </svg>
}

export function Fibers({ draft, edit, library }) {
  const drag = useRef(null)
  const [query, setQuery] = useState('')
  const [notice, setNotice] = useState('')
  const [adding, setAdding] = useState(!draft.composition.length)
  const rows = draft.composition
  const allowed = permittedFibers(library)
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
      [...previous, { fiberId, pct: remainingShare(previous), locked: false }])
  }
  function update(index, changes) {
    changeRows(previous => previous.map((row, i) => i === index ? { ...row, ...changes } : row))
  }
  function step(index, amount) {
    update(index, { pct: String(Math.round((blendTotal([rows[index]]) + amount) * 100) / 100) })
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

  return <div className="stack" role="group" aria-label="Composition" onDragOver={event => event.preventDefault()}
    onDrop={event => drop(event, rows.length - 1)}>
    <ThreadBar rows={rows} />
    <ol className="blend-list">
      {rows.map((row, i) => {
        const name = byId.get(row.fiberId)?.name ?? row.fiberId
        const share = blendTotal([row])
        return <li key={row.fiberId} onDragOver={event => event.preventDefault()}
          onDrop={event => { event.stopPropagation(); drop(event, i) }}>
          <div className="blend-row">
            <span className="blend-chip" style={{ background: fiberLook(row.fiberId).color }} aria-hidden="true" />
            <strong draggable onDragStart={event => {
              drag.current = { from: i }; event.dataTransfer.setData('text/plain', name)
            }} onDragEnd={() => { drag.current = null }}>{name}</strong>
            <Button variant="quiet" className="blend-step" aria-label={'Decrease ' + name} disabled={row.locked || share <= 1}
              onClick={() => step(i, -1)}>−</Button>
            <span className="blend-share"><input aria-label={name + ' percentage'} inputMode="decimal" value={row.pct} maxLength={6}
              disabled={row.locked} onChange={event => update(i, { pct: event.target.value })} /><span aria-hidden="true">%</span></span>
            <Button variant="quiet" className="blend-step" aria-label={'Increase ' + name} disabled={row.locked || share >= 100}
              onClick={() => step(i, 1)}>+</Button>
          </div>
          <details className="blend-options"><summary>{row.locked ? 'Locked' : 'Options'}<span className="sr-only"> for {name}</span></summary>
            <label>{name} slider<input type="range" min="0.01" max="100" step="0.01" disabled={row.locked}
              value={Math.min(100, Math.max(0.01, Number(row.pct) || 0.01))}
              onChange={event => update(i, { pct: event.target.value })} /></label>
            <div className="actions">
              <label className="actions"><input type="checkbox" checked={row.locked}
                onChange={event => update(i, { locked: event.target.checked })} />Lock {name}</label>
              <Button variant="text" aria-label={'Move ' + name + ' up'} disabled={i === 0} onClick={() => reorder(i, i - 1)}>Move up</Button>
              <Button variant="text" aria-label={'Move ' + name + ' down'} disabled={i === rows.length - 1} onClick={() => reorder(i, i + 1)}>Move down</Button>
              <Button variant="danger" aria-label={'Remove ' + name} onClick={() => changeRows(previous => previous.filter((_, index) => index !== i))}>Remove</Button>
            </div>
          </details>
        </li>
      })}
    </ol>
    <p role="status" className="muted">{issue || 'Composition is complete.'}</p>
    {notice && <ErrorState error={notice} />}
    <div className="actions">
      <Button variant="text" aria-expanded={adding} onClick={() => setAdding(value => !value)}>Add a fiber</Button>
      <Button variant="text" disabled={!rows.some(row => !row.locked)} onClick={() => {
        try { const next = normalizeBlend(rows); changeRows(() => next) }
        catch (error) { setNotice(error.message) }
      }}>Normalize unlocked fibers</Button>
    </div>
    {adding && <section className="stack" aria-label="Fiber library">
      <label className="field">Find a fiber<input type="search" value={query} onChange={event => setQuery(event.target.value)} /></label>
      {library && !options.length && <EmptyState>No permitted fibers match this search. Try another name.</EmptyState>}
      <ul className="fiber-list">
        {options.map(item => <li key={item.id} draggable
          onDragStart={event => { drag.current = { fiberId: item.id }; event.dataTransfer.setData('text/plain', item.name) }}
          onDragEnd={() => { drag.current = null }}>
          <span className="blend-chip" style={{ background: fiberLook(item.id).color }} aria-hidden="true" />
          <span>{item.name} <span className="muted">{item.type}</span></span>
          <Button variant="text" aria-label={'Add ' + item.name} disabled={rows.some(row => row.fiberId === item.id) ||
            rows.length >= MAX_FIBERS} onClick={() => add(item.id)}>Add</Button>
          <details><summary>Source</summary>{item.sources.filter(source => source.rights === 'allowed').map(source =>
            <p key={source.provider + source.externalId}><SourceBadge source={source} />{' '}
              {source.url && <a href={source.url} target="_blank" rel="noreferrer">Open reference</a>}</p>)}</details>
        </li>)}
      </ul>
    </section>}
    <details><summary>Use, width and finish</summary>
      <div className="bench-grid">
        <label>Intended use<input maxLength={100} value={draft.use} onChange={event => edit({ use: event.target.value })} /></label>
        <label>Width (mm, local draft)<input inputMode="decimal" maxLength={12} value={draft.widthMm}
          onChange={event => edit({ widthMm: event.target.value })} /></label>
        <label>Finish (local draft)<input maxLength={100} value={draft.finish} onChange={event => edit({ finish: event.target.value })} /></label>
      </div>
    </details>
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
  </div>
}
