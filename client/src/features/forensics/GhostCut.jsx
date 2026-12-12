import { useId, useMemo, useState } from 'react'
import { api } from '../../services/apiClient.js'
import { Button, EmptyState, ErrorState, Field, Panel } from '../../ui/index.jsx'
import { cutConstraints, cutMetrics, GRAINS, MAX_PIECES, pieceSize, placementAllowed, planCut, segmentCoverage } from './lib/geometry.js'
import { cutPlanSvg } from './lib/report.js'

const blank = { id: '', wMm: '', hMm: '', rotate90: true, grain: 'any' }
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
  const [layout, setLayout] = useState(null)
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

  function addPiece(event) {
    event.preventDefault()
    const piece = { id: draft.id.trim(), wMm: Number(draft.wMm), hMm: Number(draft.hMm), rotate90: draft.grain === 'crosswise' || draft.rotate90, grain: draft.grain }
    if (!piece.id || piece.id.length > 120 || pieces.some(item => item.id === piece.id)) return setMessage('Give each piece a unique name.')
    if (!(piece.wMm > 0) || !(piece.hMm > 0)) return setMessage('Enter a positive width and height.')
    if (pieces.length >= MAX_PIECES) return setMessage('Up to ' + MAX_PIECES + ' pieces.')
    setPieces(value => [...value, piece])
    setDraft(blank)
    setLayout(null)
    onPlan(null)
    setMessage('Added ' + piece.id + '.')
  }

  function show(result, source) {
    setLayout({ source, positions: result.positions, unplaced: result.unplaced, algorithmVersion: result.algorithmVersion })
    const metrics = cutMetrics(result, pieces, { widthMm: constraints.widthMm, lengthMm: constraints.lengthMm })
    setMessage(`${result.positions.length}/${pieces.length} placed · full sheet ${metrics.fullSheet.utilizationPct.toFixed(1)}% used, ` +
      `${metrics.fullSheet.wastePct.toFixed(1)}% waste · used length ${metrics.usedLengthMm.toFixed(0)} ${space.unit}: ` +
      `${metrics.usedLength.utilizationPct.toFixed(1)}%` + (result.unplaced.length ? ' · unplaced: ' + result.unplaced.join(', ') : ''))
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

  function boxesOf(positions) {
    return positions.map(position => {
      const piece = pieces.find(item => item.id === position.pieceId)
      return { id: piece.id, x: position.xMm, y: position.yMm, ...pieceSize(piece, position.rotationDeg) }
    })
  }

  /** Manual move or rotation, validated with the same AABB rules as the planner. */
  function move(pieceId, change) {
    const current = layout.positions.find(position => position.pieceId === pieceId)
    const next = { ...current, ...change(current) }
    const piece = pieces.find(item => item.id === pieceId)
    const others = boxesOf(layout.positions.filter(position => position.pieceId !== pieceId)).map(box => ({ ...box, pieceId: box.id }))
    if (!placementAllowed(next, piece, { ...constraints, placed: others })) {
      setMessage(`${pieceId} cannot go there: it would leave the fabric, touch a defect clearance or overlap a piece.`)
      return false
    }
    setLayout(value => ({ ...value, source: value.source === 'server' ? 'adjusted' : value.source,
      positions: value.positions.map(position => position.pieceId === pieceId ? next : position) }))
    setMessage(`${pieceId} at ${round(next.xMm)}, ${round(next.yMm)} ${space.unit}, ${next.rotationDeg}°.`)
    return true
  }

  function keyMove(event, pieceId) {
    const step = event.shiftKey ? 1 : 10
    const deltas = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }
    if (deltas[event.key]) {
      event.preventDefault()
      const [dx, dy] = deltas[event.key]
      move(pieceId, current => ({ xMm: current.xMm + dx, yMm: current.yMm + dy }))
    } else if (event.key === 'r' || event.key === 'R') {
      event.preventDefault()
      move(pieceId, current => ({ rotationDeg: current.rotationDeg === 0 ? 90 : 0 }))
    }
  }

  function startDrag(event, pieceId) {
    const svg = event.currentTarget.ownerSVGElement
    const matrix = svg.getScreenCTM().inverse()
    const at = e => new DOMPoint(e.clientX, e.clientY).matrixTransform(matrix)
    const origin = at(event)
    const start = layout.positions.find(position => position.pieceId === pieceId)
    const target = event.currentTarget
    target.setPointerCapture(event.pointerId)
    target.onpointerup = up => {
      target.onpointerup = null
      const end = at(up)
      move(pieceId, () => ({ xMm: Math.round(start.xMm + end.x - origin.x), yMm: Math.round(start.yMm + end.y - origin.y) }))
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

  return <Panel aria-labelledby={id + 'title'} className="lt-wide">
    <h2 id={id + 'title'}>7 · Ghost Cut</h2>
    <p>Rectangular pieces are placed first-fit (largest area first, then name) away from approved defects plus a clearance.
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
      <label className="lt-check"><input type="checkbox" checked={draft.grain === 'crosswise' || draft.rotate90} disabled={draft.grain !== 'any'}
        onChange={event => setDraft(value => ({ ...value, rotate90: event.target.checked }))} />Allow 90° rotation</label>
      <Button type="submit" variant="quiet">Add piece</Button>
    </form>
    {pieces.length ? <ul className="lt-pieces">{pieces.map(piece => <li key={piece.id}>
      <span className="lt-mono">{piece.id} · {piece.wMm} × {piece.hMm} · {piece.grain}{piece.rotate90 ? ' · may rotate' : ''}</span>
      <Button variant="quiet" onClick={() => { setPieces(value => value.filter(item => item.id !== piece.id)); setLayout(null); onPlan(null) }}>Remove</Button>
    </li>)}</ul> : <EmptyState>No pieces yet.</EmptyState>}
    <div className="actions">
      <Field label="Defect clearance (mm)" id={id + 'margin'}><input id={id + 'margin'} type="number" min="0" max="500" step="1" value={marginMm}
        onChange={event => { setMarginMm(event.target.value); setLayout(null); onPlan(null) }} /></Field>
      <Button variant="quiet" onClick={preview} disabled={!pieces.length || !constraints}>Local preview</Button>
      <Button onClick={planOnServer} disabled={!pieces.length || !serverReady || !user || busy || space?.kind !== 'calibrated'}>
        {busy ? 'Planning…' : 'Plan on server'}</Button>
    </div>
    {!serverReady && <p className="lt-mono">Server planning needs a saved, fully reviewed, calibrated full-width inspection.</p>}
    {error && <ErrorState error={error} />}
    <p aria-live="polite" className="lt-status">{message}</p>
    {layout && constraints && <figure className="lt-cut">
      <figcaption>{sourceLabel[layout.source]} · {layout.algorithmVersion} · focus a piece and use arrow keys (Shift = 1 {space.unit}) or R to rotate; drag with a pointer.</figcaption>
      <svg viewBox={`0 0 ${constraints.widthMm} ${constraints.lengthMm}`} role="group" aria-label="Cut layout">
        <rect x="0" y="0" width={constraints.widthMm} height={constraints.lengthMm} className="lt-cut-fabric" />
        {constraints.blocked.map(box => <rect key={box.defectId} x={box.x} y={box.y} width={box.w} height={box.h} className="lt-cut-defect">
          <title>Defect {box.defectId} with clearance</title></rect>)}
        {boxes.map(box => <g key={box.id} tabIndex={0} role="button" className="lt-cut-piece" aria-label={`${box.id} at ${round(box.x)}, ${round(box.y)} ${space.unit}`}
          onKeyDown={event => keyMove(event, box.id)} onPointerDown={event => startDrag(event, box.id)}>
          <rect x={box.x} y={box.y} width={box.w} height={box.h} />
          <text x={box.x + box.w / 2} y={box.y + box.h / 2} fontSize={Math.max(8, Math.min(box.w, box.h) / 5)} textAnchor="middle">{box.id}</text>
        </g>)}
      </svg>
      {layout.unplaced.length > 0 && <p>Unplaced: {layout.unplaced.join(', ')}</p>}
      <div className="actions">
        <Button variant="quiet" onClick={downloadSvg}>Download SVG</Button>
        {plan && layout.source === 'adjusted' && <Button variant="quiet" onClick={() => show(plan, 'server')}>Reset to server plan</Button>}
      </div>
    </figure>}
  </Panel>
}
