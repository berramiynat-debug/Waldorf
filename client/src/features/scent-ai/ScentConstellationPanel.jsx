import { useEffect, useMemo, useRef, useState } from 'react'
import { apiEnvelope } from '../../services/apiClient.js'
import { Button, EmptyState, ErrorState, Field, LoadingState } from '../../ui/index.jsx'

const LAYER_OPTIONS = [
  { value: 'all', label: 'All layers' },
  { value: 'top', label: 'Top' },
  { value: 'heart', label: 'Heart' },
  { value: 'base', label: 'Base' },
]

function endpointId(value) {
  if (typeof value === 'string') return value
  if (value && typeof value === 'object') return String(value.id ?? value.noteId ?? value.slug ?? '')
  return ''
}

function toNumber(value, fallback = 0) {
  const number = typeof value === 'string' ? Number(value) : value
  return typeof number === 'number' && Number.isFinite(number) ? number : fallback
}

function formatScore(value) {
  if (value === null || value === undefined) return '—'
  const number = toNumber(value, NaN)
  if (!Number.isFinite(number)) return String(value)
  return number.toFixed(3).replace(/0+$/, '').replace(/\.$/, '')
}

function normalizeNode(rawNode, idFallback = '') {
  if (typeof rawNode === 'string') return { id: rawNode, name: rawNode, family: '', layers: [], count: null }
  const id = String(rawNode?.id ?? rawNode?.noteId ?? rawNode?.slug ?? idFallback)
  const rawLayers = rawNode?.layer ?? rawNode?.layers
  const layers = Array.isArray(rawLayers) ? rawLayers.map(String)
    : rawLayers ? [String(rawLayers)] : []
  return {
    id,
    name: rawNode?.name ?? rawNode?.label ?? id,
    family: rawNode?.family ?? rawNode?.olfactoryFamily ?? rawNode?.category ?? '',
    layers,
    count: rawNode?.count ?? rawNode?.frequency ?? null,
  }
}

function extractRelations(payload) {
  const data = payload?.data ?? payload ?? {}
  const meta = payload?.meta ?? data?.meta ?? {}
  const rawNodes = Array.isArray(data?.nodes) ? data.nodes
    : Array.isArray(data?.items) ? data.items : []
  const rawEdges = Array.isArray(data?.edges) ? data.edges
    : Array.isArray(data?.links) ? data.links
      : Array.isArray(data?.relations) ? data.relations : []

  const nodeMap = new Map()
  for (const rawNode of rawNodes) {
    const node = normalizeNode(rawNode)
    if (node.id) nodeMap.set(node.id, node)
  }
  for (const rawEdge of rawEdges) {
    const source = endpointId(rawEdge?.source ?? rawEdge?.from ?? rawEdge?.a ?? rawEdge?.noteA ?? rawEdge?.left)
    const target = endpointId(rawEdge?.target ?? rawEdge?.to ?? rawEdge?.b ?? rawEdge?.noteB ?? rawEdge?.right)
    if (source && !nodeMap.has(source)) nodeMap.set(source, normalizeNode({ id: source }))
    if (target && !nodeMap.has(target)) nodeMap.set(target, normalizeNode({ id: target }))
  }

  const edges = []
  rawEdges.forEach((rawEdge, index) => {
    const source = endpointId(rawEdge?.source ?? rawEdge?.from ?? rawEdge?.a ?? rawEdge?.noteA ?? rawEdge?.left)
    const target = endpointId(rawEdge?.target ?? rawEdge?.to ?? rawEdge?.b ?? rawEdge?.noteB ?? rawEdge?.right)
    if (!source || !target || source === target) return
    const support = toNumber(
      rawEdge?.support ?? rawEdge?.coOccurrence ?? rawEdge?.cooccurrence ?? rawEdge?.count ??
      rawEdge?.coOccurrenceCount ?? rawEdge?.weight, 0,
    )
    const jaccard = rawEdge?.jaccard ?? rawEdge?.jaccardScore ?? rawEdge?.jaccardIndex ??
      rawEdge?.normalizedScore ?? rawEdge?.similarity ?? null
    edges.push({
      id: String(rawEdge?.id ?? source + '--' + target + '--' + index),
      source,
      target,
      support,
      jaccard: jaccard === null || jaccard === undefined ? null : toNumber(jaccard, null),
    })
  })

  const nodes = [...nodeMap.values()]
  return {
    nodes,
    edges,
    datasetVersion: data?.datasetVersion ?? meta?.datasetVersion ?? 'unknown',
    sampleSize: data?.sampleSize ?? meta?.sampleSize ?? null,
    unknownLayerCount: data?.unknownLayerCount ?? meta?.unknownLayerCount ?? null,
    truncated: Boolean(data?.truncated ?? meta?.truncated ?? false),
  }
}

/**
 * Notes stand in two arcs with their names outside, one name to a row, so no two names can touch.
 * The focused note stands in the middle. All sizes are screen pixels.
 */
function layoutNodes(nodes, width, focusedId) {
  const others = nodes.filter(node => node.id !== focusedId)
  const row = width < 640 ? 44 : 30
  const perSide = Math.ceil(others.length / 2)
  const height = Math.max(280, (perSide + 1) * row)
  const reach = width / 2 - Math.min(190, width * 0.33)
  const positions = new Map()
  others.forEach((node, index) => {
    const right = index < perSide
    const count = right ? perSide : others.length - perSide
    const at = right ? index : index - perSide
    const y = height / 2 + (at - (count - 1) / 2) * row
    const x = reach * Math.sqrt(1 - (0.9 * (y - height / 2) / (height / 2)) ** 2)
    const room = Math.floor((width / 2 - x - 22) / 8)
    positions.set(node.id, { x: width / 2 + (right ? x : -x), y, side: right ? 1 : -1, row,
      label: node.name.length > room ? node.name.slice(0, room - 1) + '…' : node.name })
  })
  const focused = nodes.find(node => node.id === focusedId)
  if (focused) positions.set(focused.id, { x: width / 2, y: height / 2, side: 0, row, label: focused.name })
  return { positions, height }
}

export default function ScentConstellationPanel() {
  const [controls, setControls] = useState({ layer: 'all', family: '', q: '', minSupport: 1, normalized: true })
  const [appliedText, setAppliedText] = useState({ family: '', q: '' })
  const [reloadKey, setReloadKey] = useState(0)
  const [state, setState] = useState({
    loading: true, error: null, nodes: [], edges: [],
    datasetVersion: 'unknown', sampleSize: null, unknownLayerCount: null, truncated: false,
  })
  const [view, setView] = useState('graph')
  const [zoom, setZoom] = useState(1)
  const [pan, setPan] = useState({ x: 0, y: 0 })
  const [focusedId, setFocusedId] = useState(null)
  const [dragging, setDragging] = useState(false)
  const dragRef = useRef(null)
  const [shell, setShell] = useState(null)
  const [width, setWidth] = useState(700)

  useEffect(() => {
    if (!shell) return
    const observer = new ResizeObserver(([entry]) => setWidth(Math.max(280, Math.round(entry.contentRect.width))))
    observer.observe(shell)
    return () => observer.disconnect()
  }, [shell])

  useEffect(() => {
    const timer = setTimeout(() => {
      setAppliedText(previous => (
        previous.family === controls.family && previous.q === controls.q
          ? previous
          : { family: controls.family, q: controls.q }
      ))
    }, 250)
    return () => clearTimeout(timer)
  }, [controls.family, controls.q])

  useEffect(() => {
    const controller = new AbortController()
    const params = new URLSearchParams()
    params.set('layer', controls.layer)
    if (appliedText.family.trim()) params.set('family', appliedText.family.trim())
    if (appliedText.q.trim()) params.set('q', appliedText.q.trim())
    const minSupport = Math.max(1, Math.round(Number(controls.minSupport) || 1))
    params.set('minSupport', String(minSupport))
    params.set('normalized', controls.normalized ? 'true' : 'false')
    setState(previous => ({ ...previous, loading: true, error: null }))
    // Sample size, dataset version and truncation travel in the envelope's meta.
    apiEnvelope('/notes/relations?' + params.toString(), { signal: controller.signal })
      .then(payload => {
        if (controller.signal.aborted) return
        const extracted = extractRelations(payload)
        setState({ loading: false, error: null, ...extracted })
        setFocusedId(previous => previous && extracted.nodes.some(node => node.id === previous) ? previous : null)
      })
      .catch(error => {
        if (controller.signal.aborted) return
        setState(previous => ({ ...previous, loading: false, error }))
      })
    return () => controller.abort()
  }, [controls.layer, controls.minSupport, controls.normalized, appliedText, reloadKey])

  const { nodes, edges, loading, error, datasetVersion, sampleSize, unknownLayerCount, truncated } = state

  const nodeMap = useMemo(() => new Map(nodes.map(node => [node.id, node])), [nodes])
  const adjacency = useMemo(() => {
    const map = new Map()
    for (const node of nodes) map.set(node.id, new Set())
    for (const edge of edges) {
      map.get(edge.source)?.add(edge.target)
      map.get(edge.target)?.add(edge.source)
    }
    return map
  }, [nodes, edges])

  const focusedNode = focusedId ? nodeMap.get(focusedId) || null : null
  const neighborhood = useMemo(() => {
    if (!focusedNode) return null
    const ids = new Set([focusedNode.id, ...(adjacency.get(focusedNode.id) || [])])
    return {
      nodeIds: ids,
      nodes: nodes.filter(node => ids.has(node.id)),
      edges: edges.filter(edge => ids.has(edge.source) && ids.has(edge.target)),
    }
  }, [focusedNode, adjacency, nodes, edges])

  const visibleNodes = neighborhood ? neighborhood.nodes : nodes
  const visibleEdges = neighborhood ? neighborhood.edges : edges
  const { positions, height } = useMemo(() => layoutNodes(visibleNodes, width, focusedNode?.id), [visibleNodes, width, focusedNode])

  const focusedEdges = useMemo(() => {
    if (!focusedNode) return []
    return edges
      .filter(edge => edge.source === focusedNode.id || edge.target === focusedNode.id)
      .map(edge => ({
        edge,
        neighbor: nodeMap.get(edge.source === focusedNode.id ? edge.target : edge.source),
      }))
  }, [focusedNode, edges, nodeMap])

  const sortedVisibleEdges = useMemo(() => (
    [...visibleEdges].sort((a, b) => b.support - a.support || b.jaccard - a.jaccard)
  ), [visibleEdges])

  function updateControl(key, value) {
    setControls(previous => ({ ...previous, [key]: value }))
    if (key !== 'normalized' && key !== 'minSupport') {
      setFocusedId(null)
      setZoom(1)
      setPan({ x: 0, y: 0 })
    }
  }

  function clearFocus() {
    setFocusedId(null)
  }

  function focusNode(id) {
    setFocusedId(previous => (previous === id ? null : id))
  }

  function zoomBy(factor) {
    setZoom(previous => Math.min(2.5, Math.max(0.5, Math.round((previous * factor) * 100) / 100)))
  }

  function resetView() {
    setZoom(1)
    setPan({ x: 0, y: 0 })
  }

  function handlePointerDown(event) {
    if (event.target.closest?.('[data-node]')) return
    dragRef.current = { startX: event.clientX, startY: event.clientY, panX: pan.x, panY: pan.y }
    setDragging(true)
    event.currentTarget.setPointerCapture?.(event.pointerId)
  }

  function handlePointerMove(event) {
    if (!dragging || !dragRef.current) return
    setPan({ x: dragRef.current.panX + event.clientX - dragRef.current.startX, y: dragRef.current.panY + event.clientY - dragRef.current.startY })
  }

  function handlePointerUp(event) {
    if (!dragging) return
    setDragging(false)
    dragRef.current = null
    event.currentTarget.releasePointerCapture?.(event.pointerId)
  }

  const transform = `translate(${width / 2 + pan.x} ${height / 2 + pan.y}) scale(${zoom}) translate(${-width / 2} ${-height / 2})`
  const graph = view === 'graph'

  return <section aria-labelledby="constellation-title" className="stack">
    <div className="section-heading">
      <h2 id="constellation-title">Note co-occurrence graph</h2>
      <div className="scent-views" role="group" aria-label="Constellation view">
        <button type="button" aria-pressed={graph} onClick={() => setView('graph')}>Graph view</button>
        <button type="button" aria-pressed={!graph} onClick={() => setView('table')}>Table view</button>
      </div>
    </div>
    <p>Lines join notes that the catalog lists together in a layer. That is archival frequency only. It does not imply causation, compatibility or a recommended pairing.</p>

    <div className="constellation-controls">
      <Field label="Layer" id="constellation-layer">
        <select id="constellation-layer" value={controls.layer}
          onChange={event => updateControl('layer', event.target.value)}>
          {LAYER_OPTIONS.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}
        </select>
      </Field>
      <Field label="Family" id="constellation-family">
        <input id="constellation-family" type="search" value={controls.family} placeholder="e.g. citrus"
          onChange={event => updateControl('family', event.target.value)} />
      </Field>
      <Field label="Note search" id="constellation-q">
        <input id="constellation-q" type="search" value={controls.q} placeholder="Search notes…"
          onChange={event => updateControl('q', event.target.value)} />
      </Field>
      <Field label="Minimum support" id="constellation-min-support">
        <input id="constellation-min-support" type="number" min="1" max="1000" step="1"
          value={controls.minSupport}
          onChange={event => updateControl('minSupport', event.target.value === '' ? '' : Math.max(1, Number(event.target.value)))} />
      </Field>
      <label className="scent-check"><input type="checkbox" checked={controls.normalized}
        onChange={event => updateControl('normalized', event.target.checked)} />Normalized Jaccard</label>
    </div>

    {loading && <LoadingState>Loading note relations…</LoadingState>}
    {error && <ErrorState error={error} onRetry={() => setReloadKey(value => value + 1)} />}
    {truncated && <p role="status">The relation dataset was truncated for this query. Refine the filters to inspect a focused subset.</p>}
    {!loading && !error && nodes.length === 0 && <EmptyState>No note relations match these filters. Clear a filter or lower the minimum support.</EmptyState>}

    {!loading && !error && nodes.length > 0 && <div className="constellation-split">
      {graph ? <div className="stack">
        <div className="section-heading">
          <p role="status">{focusedNode
            ? 'Focused on ' + focusedNode.name + ': ' + visibleNodes.length + ' notes, ' + visibleEdges.length + ' links.'
            : 'Select a note to see only its direct links.'}</p>
          <div className="actions" role="group" aria-label="Graph zoom controls">
            <Button variant="text" onClick={() => zoomBy(0.8)}>Zoom out</Button>
            <span aria-live="polite">{Math.round(zoom * 100)}%</span>
            <Button variant="text" onClick={() => zoomBy(1.25)}>Zoom in</Button>
            <Button variant="text" onClick={resetView}>Reset view</Button>
          </div>
        </div>
        <div ref={setShell}>
          <svg className={'constellation-svg' + (dragging ? ' is-dragging' : '')} height={height}
            viewBox={'0 0 ' + width + ' ' + height} role="group" aria-label="Note co-occurrence constellation graph"
            onPointerDown={handlePointerDown} onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUp} onPointerCancel={handlePointerUp}>
            <rect width={width} height={height} fill="transparent" />
            <g transform={transform}>
              {visibleEdges.map(edge => {
                const from = positions.get(edge.source)
                const to = positions.get(edge.target)
                if (!from || !to) return null
                const strength = Math.max(0, Math.min(1, edge.jaccard ?? 0))
                const highlighted = focusedNode && (edge.source === focusedNode.id || edge.target === focusedNode.id)
                return <line key={edge.id} className={'constellation-edge' + (highlighted ? ' is-highlighted' : '')}
                  x1={from.x} y1={from.y} x2={to.x} y2={to.y} strokeWidth={1 + strength * 4}>
                  <title>{edge.source + ' ↔ ' + edge.target + ' · co-occurrence ' + edge.support + (edge.jaccard !== null ? ' · Jaccard ' + formatScore(edge.jaccard) : '')}</title>
                </line>
              })}
              {visibleNodes.map(node => {
                const position = positions.get(node.id)
                if (!position) return null
                const { side, row } = position
                const selected = side === 0
                const hit = selected ? { x: -80, width: 160 } : side > 0 ? { x: -12, width: width - position.x + 12 } : { x: -position.x, width: position.x + 12 }
                return <g key={node.id} data-node={node.id} className={'constellation-node' + (selected ? ' is-selected' : '')}
                  transform={'translate(' + position.x + ' ' + position.y + ')'}
                  role="button" tabIndex={0} aria-label={'Focus note ' + node.name} aria-pressed={selected}
                  onClick={() => focusNode(node.id)}
                  onKeyDown={event => {
                    if (event.key === 'Enter' || event.key === ' ') {
                      event.preventDefault()
                      focusNode(node.id)
                    }
                  }}>
                  <rect className="constellation-hit" {...hit} y={selected ? -34 : -row / 2} height={selected ? 48 : row} />
                  <circle r={selected ? 9 : 6} />
                  <text x={side * 14} y={selected ? -17 : 5} textAnchor={selected ? 'middle' : side > 0 ? 'start' : 'end'}>{position.label}</text>
                  <title>{node.name + (node.family ? ' · ' + node.family : '')}</title>
                </g>
              })}
            </g>
          </svg>
        </div>
      </div> : <div className="constellation-tables stack">
        <div className="table-scroll">
          <table>
            <caption>Constellation notes ({visibleNodes.length})</caption>
            <thead>
              <tr><th scope="col">Note</th><th scope="col">ID</th><th scope="col">Family</th><th scope="col">Layers</th><th scope="col">Connections</th></tr>
            </thead>
            <tbody>
              {visibleNodes.map(node => <tr key={node.id}>
                <th scope="row">{node.name}</th>
                <td className="machine">{node.id}</td>
                <td>{node.family || '—'}</td>
                <td>{node.layers.length ? node.layers.join(', ') : '—'}</td>
                <td>{adjacency.get(node.id)?.size ?? 0}</td>
              </tr>)}
            </tbody>
          </table>
        </div>
        <div className="table-scroll">
          <table>
            <caption>Constellation edges ({sortedVisibleEdges.length})</caption>
            <thead>
              <tr><th scope="col">Note A</th><th scope="col">Note B</th><th scope="col">Co-occurrence</th><th scope="col">Jaccard</th></tr>
            </thead>
            <tbody>
              {sortedVisibleEdges.length === 0
                ? <tr><td colSpan={4}>No linked edges for this view.</td></tr>
                : sortedVisibleEdges.map(edge => <tr key={edge.id}>
                  <td>{nodeMap.get(edge.source)?.name || edge.source}</td>
                  <td>{nodeMap.get(edge.target)?.name || edge.target}</td>
                  <td>{edge.support}</td>
                  <td>{formatScore(edge.jaccard)}</td>
                </tr>)}
            </tbody>
          </table>
        </div>
      </div>}

      {focusedNode && <div className="constellation-details stack" aria-live="polite">
        <h3>Selected note: {focusedNode.name}</h3>
        <p className="muted">{[focusedNode.family, focusedNode.layers.length && 'layers: ' + focusedNode.layers.join(', '),
          focusedEdges.length + ' direct co-occurrence ' + (focusedEdges.length === 1 ? 'link' : 'links')].filter(Boolean).join(' · ')}</p>
        {focusedEdges.length > 0 && <ul className="scent-rows">
          {focusedEdges.map(({ edge, neighbor }) => <li key={edge.id}>
            <span>{neighbor?.name || 'Unknown note'}</span>
            <span className="muted">support {edge.support} · Jaccard {formatScore(edge.jaccard)}</span>
          </li>)}
        </ul>}
        <div><Button variant="text" onClick={clearFocus}>Clear focus</Button></div>
      </div>}
    </div>}

    {!error && <dl className="scent-facts">
      <div><dt>Sample size</dt><dd>{sampleSize === null || sampleSize === undefined ? '—' : sampleSize}</dd></div>
      <div><dt>Unknown layer count</dt><dd>{unknownLayerCount === null || unknownLayerCount === undefined ? '—' : unknownLayerCount}</dd></div>
      <div><dt>Truncated</dt><dd>{truncated ? 'Yes' : 'No'}</dd></div>
      <div><dt>Dataset version</dt><dd>{datasetVersion}</dd></div>
    </dl>}
  </section>
}
