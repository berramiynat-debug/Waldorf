import { useEffect, useRef } from 'react'
import { Button, Segmented } from '../../ui/index.jsx'
import { DEFECT_TYPES } from './lib/geometry.js'
import { nextPending, pointsIfApproved } from './lib/review.js'

const TYPES = { stain: 'Stain', 'yarn-anomaly': 'Yarn anomaly', hole: 'Hole', other: 'Other' }
const DECISIONS = { pending: 'Not decided', approved: 'Approved', rejected: 'Rejected' }
const size = (box, scale) => [box.boxPx.w, box.boxPx.h].map(value => Math.round(value / scale)).join(' × ')

const VIEW = { w: 480, h: 300 }

/** The box with the cloth around it, cut from the photo in this browser. */
function CloseView({ photo, boxPx: { x, y, w, h }, label }) {
  const canvas = useRef(null)
  useEffect(() => {
    const [bx, by, bw, bh] = [x / photo.scaleX, y / photo.scaleY, w / photo.scaleX, h / photo.scaleY]
    const { width, height } = photo.canvas
    const wanted = Math.max(bw * 1.8, bh * 1.5 * VIEW.w / VIEW.h, 48)
    const scale = Math.min(1, width / wanted, height / (wanted * VIEW.h / VIEW.w))
    const [sw, sh] = [wanted * scale, wanted * scale * VIEW.h / VIEW.w]
    const sx = Math.max(0, Math.min(width - sw, bx + bw / 2 - sw / 2))
    const sy = Math.max(0, Math.min(height - sh, by + bh / 2 - sh / 2))
    canvas.current.getContext('2d').drawImage(photo.canvas, sx, sy, sw, sh, 0, 0, VIEW.w, VIEW.h)
  }, [photo, x, y, w, h])
  return <canvas ref={canvas} className="lt-crop" width={VIEW.w} height={VIEW.h} role="img" aria-label={label} />
}

/** One candidate at a time: a close view, its size and type, and the operator's decision. */
export default function CandidatePanel({ photo, boxes, current, pixelsPerMm, profile, onType, onDecide, onMove }) {
  const index = boxes.indexOf(current)
  const left = boxes.filter(box => box.status === 'pending').length
  const previous = boxes[index - 1]?.id
  const next = nextPending(boxes, current.id)
  const points = pointsIfApproved(current, pixelsPerMm, profile)
  return <>
    <div className="section-heading"><h3>Candidate {index + 1} of {boxes.length}</h3><span className="muted">{left} left</span></div>
    {photo ? <CloseView photo={photo} boxPx={current.boxPx} label={'Close view of candidate ' + (index + 1)} /> :
      <p className="lt-crop lt-crop-empty">Load the original photo to see a close view.</p>}
    <dl className="lt-facts">
      <div><dt>Size</dt><dd>{pixelsPerMm ? size(current, pixelsPerMm) + ' mm' : size(current, 1) + ' px'}</dd></div>
      <div><dt>If approved</dt><dd>{points === null ? 'Unavailable' : points + (points === 1 ? ' point' : ' points')}</dd></div>
      <div><dt>Decision</dt><dd>{DECISIONS[current.status]}</dd></div>
    </dl>
    <div><p className="muted" aria-hidden="true">Defect type</p>
      <Segmented label="Defect type" value={current.type} onChange={onType} options={DEFECT_TYPES.map(value => ({ value, label: TYPES[value] }))} /></div>
    <div className="lt-decide">
      <Button aria-keyshortcuts="A" onClick={() => onDecide('approved')}>Approve</Button>
      <Button variant="quiet" aria-keyshortcuts="R" onClick={() => onDecide('rejected')}>Reject</Button>
    </div>
    <div className="section-heading">
      {/* aria-disabled keeps the focus, and with it the shortcuts, when a button runs out of candidates. */}
      <Button variant="text" aria-disabled={!previous} onClick={() => previous && onMove(previous)}>Previous</Button>
      <Button variant="text" aria-disabled={!next} onClick={() => next && onMove(next)}>Skip</Button>
    </div>
    <p className="muted lt-keys">Keys: A approves, R rejects, arrow keys move between candidates.</p>
  </>
}
