import { useId, useMemo, useState } from 'react'
import { api } from '../../services/apiClient.js'
import { Button, EmptyState, ErrorState, Field } from '../../ui/index.jsx'
import { cutConstraints, cutMetrics, GRAINS, MAX_QUANTITY, pieceQuantity, pieceShape, placementAllowed, planCut, segmentCoverage,
  validatePieces } from './lib/geometry.js'
import { cutPlanSvg } from './lib/report.js'
import { parseOutline, PLANS_OUTLINES } from './lib/support.js'

const blank = { id: '', wMm: '', hMm: '', rotate90: true, grain: 'any', quantity: '1', outline: '' }
const copiesOf = pieces => pieces.reduce((sum, piece) => sum + pieceQuantity(piece), 0)
const round = value => Math.round(value * 10) / 10

/** Builds the geometry the planner sees. Without calibration the ROI is used in pixels as a schematic only. */
function workspace(inspection) {
  if (!inspection?.roi) return null
  const coverage = inspection.pixelsPerMm && inspection.segment.widthMm > 0 && inspection.segment.lengthMm > 0 ? segmentCoverage(inspection) : null
  if (coverage?.full) return { kind: 'calibrated', unit: 'mm', inspection }
  return {
    kind: 'schematic', unit: 'px',
    inspection: { ...inspection, pixelsPerMm: 1, segment: { widthMm: inspection.roi.w, lengthMm: inspection.roi.h, startMm: 0 } },
  }
}

export default function GhostCut({ inspection, serverReady, user, plan, onPlan }) {
  const id = useId()
  const [pieces, setPieces] = useState([])
  const [draft, setDraft] = useState(blank)
  const [marginMm, setMarginMm] = useState('10')
  const [stored, setLayout] = useState(null)
  const [message, setMessage] = useState('')
  const [error, setError] = useState(null)
  const [busy, setBusy] = useState(false)
  const space = workspace(inspection)
  const margin = Number(marginMm)
  const constraints = useMemo(() => {
    if (!space) return null
    try {
      return cutConstraints(space.inspection, space.kind === 'calibrated' ? margin : 0)
    } catch {
      return null
    }
  }, [space, margin])

  // A layout only holds for the fabric, defects and pieces it was computed from, and a server plan for its own inspection.
  const basis = JSON.stringify([space?.kind, constraints, pieces])
  const layout = stored?.basis === basis && (!stored.inspectionId || stored.inspectionId === inspection.id) ? stored : null
  const stale = Boolean(stored && !layout)

  function addPiece(event) {
    event.preventDefault()
    const piece = { id: draft.id.trim(), wMm: Number(draft.wMm), hMm: Number(draft.hMm), rotate90: draft.grain === 'crosswise' || draft.rotate90, grain: draft.grain }
    const quantity = Number(draft.quantity)
    try {
      // Plain single pieces keep the original payload.
      if (quantity !== 1) piece.quantity = quantity
      if (draft.outline.trim()) Object.assign(piece, parseOutline(draft.outline))
    } catch (problem) {
      return setMessage(problem.message)
    }
    if (!piece.id || piece.id.length > 120 || pieces.some(item => item.id === piece.id)) return setMessage('Give each piece a unique name.')
    if (!(piece.wMm > 0) || !(piece.hMm > 0)) return setMessage('Enter a positive width and height.')
    try {
      validatePieces([...pieces, piece])
    } catch (problem) {
      return setMessage(problem.message)
    }
    setPieces(value => [...value, piece])
    setDraft(blank)
    setLayout(null)
    onPlan(null)
    setMessage('Added ' + piece.id + '.')
  }

  function show(result, source) {
    const metrics = cutMetrics(result, pieces, { widthMm: constraints.widthMm, lengthMm: constraints.lengthMm })
    const summary = `${result.positions.length}/${copiesOf(pieces)} placed · full sheet ${metrics.fullSheet.utilizationPct.toFixed(1)}% used, ` +
      `${metrics.fullSheet.wastePct.toFixed(1)}% waste · used length ${metrics.usedLengthMm.toFixed(0)} ${space.unit}: ` +
      `${metrics.usedLength.utilizationPct.toFixed(1)}%` + (result.unplaced.length ? ' · unplaced: ' + result.unplaced.join(', ') : '')
    setLayout({ basis, summary, inspectionId: result.inspectionId, source, positions: result.positions, unplaced: result.unplaced,
      algorithmVersion: result.algorithmVersion })
    setMessage(summary)
  }

  async function planOnServer() {
    setBusy(true)
    setError(null)
    try {
      const result = await api('/cut-plans', { method: 'POST', body: { inspectionId: inspection.id, pieces, marginMm: margin } })
      onPlan(result)
      show(result, 'server')
    } catch (problem) {
      setError(problem)
    } finally {
      setBusy(false)
    }
  }

  function preview() {
    setError(null)
    try {
      const result = planCut(space.inspection, { pieces, marginMm: space.kind === 'calibrated' ? margin : 0 })
      onPlan(null)
      show(result, space.kind === 'calibrated' ? 'preview' : 'schematic')
    } catch (problem) {
      setError(problem)
    }
  }

  /** Copies of one piece share its ID, so each is named by its place in the list. */
  function boxesOf(positions) {
    const seen = {}
    return positions.map(position => {
      const piece = pieces.find(item => item.id === position.pieceId)
      seen[piece.id] = (seen[piece.id] ?? 0) + 1
      return { ...pieceShape(piece, position), id: pieceQuantity(piece) > 1 ? piece.id + ' #' + seen[piece.id] : piece.id }
    })
  }

  /** Manual move or rotation of one copy, validated with the same rules as the planner. */
  function move(index, change) {
    const current = layout.positions[index]
    const next = { ...current, ...change(current) }
    const piece = pieces.find(item => item.id === current.pieceId)
    const all = boxesOf(layout.positions)
    const name = all[index].id
    if (!placementAllowed(next, piece, { ...constraints, placed: all.filter((_, other) => other !== index) })) {
      setMessage(`${name} cannot go there: it would leave the fabric, touch a defect clearance or overlap a piece.`)
      return false
    }
    setLayout(value => ({ ...value, source: value.source === 'server' ? 'adjusted' : value.source,
      positions: value.positions.map((position, other) => other === index ? next : position) }))
    setMessage(`${name} at ${round(next.xMm)}, ${round(next.yMm)} ${space.unit}, ${next.rotationDeg}°.`)
    return true
  }

  function keyMove(event, index) {
    const step = event.shiftKey ? 1 : 10
    const deltas = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }
    if (deltas[event.key]) {
      event.preventDefault()
      const [dx, dy] = deltas[event.key]
      move(index, current => ({ xMm: current.xMm + dx, yMm: current.yMm + dy }))
    } else if (event.key === 'r' || event.key === 'R') {
      event.preventDefault()
      move(index, current => ({ rotationDeg: current.rotationDeg === 0 ? 90 : 0 }))
    }
  }

  function startDrag(event, index) {
    const svg = event.currentTarget.ownerSVGElement
    const matrix = svg.getScreenCTM().inverse()
    const at = e => new DOMPoint(e.clientX, e.clientY).matrixTransform(matrix)
    const origin = at(event)
    const start = layout.positions[index]
    const target = event.currentTarget
    target.setPointerCapture(event.pointerId)
    target.onpointerup = up => {
      target.onpointerup = null
      const end = at(up)
      move(index, () => ({ xMm: Math.round(start.xMm + end.x - origin.x), yMm: Math.round(start.yMm + end.y - origin.y) }))
    }
  }

  function downloadSvg() {
    const text = cutPlanSvg({ widthMm: constraints.widthMm, lengthMm: constraints.lengthMm, blocked: constraints.blocked,
      boxes: boxesOf(layout.positions), title: 'WALDORF Ghost Cut ' + layout.source })
    const url = URL.createObjectURL(new Blob([text], { type: 'image/svg+xml' }))
    const link = document.createElement('a')
    link.href = url
    link.download = 'ghost-cut-' + layout.source + '.svg'
    link.click()
    URL.revokeObjectURL(url)
  }

  const boxes = layout ? boxesOf(layout.positions) : []
  const sourceLabel = { server: 'Server plan (saved)', adjusted: 'Server plan with manual adjustments (local)',
    preview: 'Local preview — save and plan on the server for the stored result', schematic: 'Schematic only: uncalibrated, units are image pixels' }

  return <section aria-labelledby={id + 'title'} className="section-rule stack">
    <h2 id={id + 'title'}>Ghost Cut</h2>
    <p>Pieces are placed first-fit (largest area first, then name) away from approved defects plus a clearance.
      The piece height is its grain line. This is a comparison aid, not optimal nesting or a savings guarantee.</p>
    {space?.kind === 'schematic' && <p className="lt-warning">No calibrated full-width segment: only a schematic layout in pixels is possible.</p>}
    <form className="lt-piece-form" onSubmit={addPiece}>
      <Field label="Piece name" id={id + 'pid'}><input id={id + 'pid'} maxLength={120} value={draft.id} onChange={event => setDraft(value => ({ ...value, id: event.target.value }))} /></Field>
      <Field label={'Width (' + (space?.unit ?? 'mm') + ')'} id={id + 'pw'}><input id={id + 'pw'} type="number" min="1" step="1" value={draft.wMm}
        onChange={event => setDraft(value => ({ ...value, wMm: event.target.value }))} /></Field>
      <Field label={'Height along grain (' + (space?.unit ?? 'mm') + ')'} id={id + 'ph'}><input id={id + 'ph'} type="number" min="1" step="1" value={draft.hMm}
        onChange={event => setDraft(value => ({ ...value, hMm: event.target.value }))} /></Field>
      <Field label="Grain" id={id + 'pg'}><select id={id + 'pg'} value={draft.grain} onChange={event => setDraft(value => ({ ...value, grain: event.target.value }))}>
        {GRAINS.map(grain => <option key={grain} value={grain}>{grain}</option>)}</select></Field>
      {PLANS_OUTLINES && <>
        <Field label="Quantity" id={id + 'pq'}><input id={id + 'pq'} type="number" min="1" max={MAX_QUANTITY} step="1" value={draft.quantity}
          onChange={event => setDraft(value => ({ ...value, quantity: event.target.value }))} /></Field>
        <Field label={'Outline points x,y (optional, ' + (space?.unit ?? 'mm') + '; replaces the size)'} id={id + 'po'}><input id={id + 'po'} maxLength={2000}
          placeholder="0,0 300,0 0,400" value={draft.outline} onChange={event => setDraft(value => ({ ...value, outline: event.target.value }))} /></Field>
      </>}
      <label className="lt-check"><input type="checkbox" checked={draft.grain === 'crosswise' || draft.rotate90} disabled={draft.grain !== 'any'}
        onChange={event => setDraft(value => ({ ...value, rotate90: event.target.checked }))} />Allow 90° rotation</label>
      <Button type="submit" variant="quiet">Add piece</Button>
    </form>
    {pieces.length ? <ul className="lt-pieces">{pieces.map(piece => <li key={piece.id}>
      <span>{piece.id} · {round(piece.wMm)} × {round(piece.hMm)} · {piece.grain}{piece.rotate90 ? ' · may rotate' : ''}
        {pieceQuantity(piece) > 1 ? ' · × ' + piece.quantity : ''}{piece.polygonMm ? ' · outline with ' + piece.polygonMm.length + ' points' : ''}</span>
      <Button variant="text" aria-label={'Remove ' + piece.id} onClick={() => { setPieces(value => value.filter(item => item.id !== piece.id)); setLayout(null); onPlan(null) }}>Remove</Button>
    </li>)}</ul> : <EmptyState>No pieces yet. Add the first pattern piece with its size along the grain.</EmptyState>}
    <div className="actions">
      <Field label="Defect clearance (mm)" id={id + 'margin'}><input id={id + 'margin'} type="number" min="0" max="500" step="1" value={marginMm}
        onChange={event => { setMarginMm(event.target.value); setLayout(null); onPlan(null) }} /></Field>
      <Button variant="quiet" onClick={preview} disabled={!pieces.length || !constraints}>Local preview</Button>
      <Button onClick={planOnServer} disabled={!pieces.length || !serverReady || !user || busy || space?.kind !== 'calibrated'}>
        {busy ? 'Planning…' : 'Plan on server'}</Button>
    </div>
    {!serverReady && <p>Server planning needs a saved, fully reviewed, calibrated full-width inspection.</p>}
    {error && <ErrorState error={error} />}
    <p aria-live="polite" className="lt-status">{stale && 'The inspection or the piece list changed. Plan the cut again. '}{stale && message === stored.summary ? '' : message}</p>
    {layout && constraints && <figure className="lt-cut">
      <figcaption>{sourceLabel[layout.source]} · {layout.algorithmVersion} · focus a piece and use arrow keys (Shift = 1 {space.unit}) or R to rotate; drag with a pointer.</figcaption>
      <svg viewBox={`0 0 ${constraints.widthMm} ${constraints.lengthMm}`} role="group" aria-label="Cut layout">
        <rect x="0" y="0" width={constraints.widthMm} height={constraints.lengthMm} className="lt-cut-fabric" />
        {constraints.blocked.map(box => <rect key={box.defectId} x={box.x} y={box.y} width={box.w} height={box.h} className="lt-cut-defect">
          <title>Defect {box.defectId} with clearance</title></rect>)}
        {boxes.map((box, index) => <g key={box.id} tabIndex={0} role="button" className="lt-cut-piece" aria-label={`${box.id} at ${round(box.x)}, ${round(box.y)} ${space.unit}`}
          onKeyDown={event => keyMove(event, index)} onPointerDown={event => startDrag(event, index)}>
          {box.points ? <polygon points={box.points.map(([x, y]) => (box.x + x) + ',' + (box.y + y)).join(' ')} />
            : <rect x={box.x} y={box.y} width={box.w} height={box.h} />}
          <text x={box.x + box.w / 2} y={box.y + box.h / 2} fontSize={Math.max(8, Math.min(box.w, box.h) / 5)} textAnchor="middle">{box.id}</text>
        </g>)}
      </svg>
      {layout.unplaced.length > 0 && <p>Unplaced: {layout.unplaced.join(', ')}</p>}
      <div className="actions">
        <Button variant="quiet" onClick={downloadSvg}>Download SVG</Button>
        {plan && layout.source === 'adjusted' && <Button variant="quiet" onClick={() => show(plan, 'server')}>Reset to server plan</Button>}
      </div>
    </figure>}
  </section>
}
