// Ghost Cut (Rev.04 K03, WALDORF 6.0 p.26): deterministic first-fit placement of rectangular pieces
// around approved, calibrated defect boxes. Not optimal nesting and no savings guarantee.
import { inside, ScoringError } from './scoring.js'

export const ALGORITHM_VERSION = 'ghost-cut-first-fit-v1'
export const GRAINS = Object.freeze(['any', 'lengthwise', 'crosswise'])
export const MAX_PIECES = 100
export const MAX_MARGIN_MM = 500
const MAX_GRID_POSITIONS = 60_000

export function intersects(a, b) {
  return a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y
}

/**
 * Piece size for a rotation. Grain: the piece height (hMm) is its grain line.
 * lengthwise -> grain along roll length (rotation 0 only); crosswise -> across the roll (rotation 90 only).
 */
export function pieceSize(piece, rotationDeg) {
  if (rotationDeg === 0 && piece.grain !== 'crosswise') return { w: piece.wMm, h: piece.hMm }
  if (rotationDeg === 90 && piece.rotate90 && piece.grain !== 'lengthwise') return { w: piece.hMm, h: piece.wMm }
  return null
}

/** Shared validator for automatic and manual placement. `placed` holds boxes of other pieces. */
export function placementAllowed(position, piece, { widthMm, lengthMm, blocked, placed }) {
  const size = pieceSize(piece, position.rotationDeg)
  if (!size) return false
  const box = { x: position.xMm, y: position.yMm, ...size }
  return Number.isFinite(box.x) && Number.isFinite(box.y) && box.x >= 0 && box.y >= 0 &&
    box.x + box.w <= widthMm && box.y + box.h <= lengthMm &&
    !blocked.some(obstacle => intersects(box, obstacle)) &&
    !placed.some(other => other.pieceId !== piece.id && intersects(box, other))
}

export function validatePieces(pieces) {
  if (!Array.isArray(pieces) || pieces.length < 1 || pieces.length > MAX_PIECES) {
    throw new ScoringError('INVALID_PIECES', 'Use between 1 and ' + MAX_PIECES + ' pieces.')
  }
  const ids = new Set()
  for (const piece of pieces) {
    if (typeof piece.id !== 'string' || !piece.id || ids.has(piece.id) || typeof piece.rotate90 !== 'boolean' ||
      ![piece.wMm, piece.hMm].every(value => Number.isFinite(value) && value > 0) || !GRAINS.includes(piece.grain)) {
      throw new ScoringError('INVALID_PIECES', 'Each piece needs a unique ID, positive size and grain any, lengthwise or crosswise.')
    }
    if (piece.grain === 'crosswise' && !piece.rotate90) {
      throw new ScoringError('INVALID_PIECES', 'A crosswise piece must allow 90° rotation.')
    }
    ids.add(piece.id)
  }
}

/**
 * Maps approved defect boxes (original image px) to segment mm, relative to the ROI top-left corner,
 * and inflates them by the safety margin.
 */
export function cutConstraints(inspection, marginMm) {
  const { pixelsPerMm, roi, segment, confirmed } = inspection
  if (!(pixelsPerMm > 0) || !(segment?.widthMm > 0) || !(segment?.lengthMm > 0)) {
    throw new ScoringError('UNCALIBRATED', 'Ghost Cut needs a calibrated full-width segment.')
  }
  if (!Number.isFinite(marginMm) || marginMm < 0 || marginMm > MAX_MARGIN_MM) {
    throw new ScoringError('INVALID_MARGIN', 'Use a defect clearance between 0 and ' + MAX_MARGIN_MM + ' mm.')
  }
  const blocked = confirmed.filter(defect => defect.status === 'approved').map(({ id, boxPx }) => {
    if (!inside(boxPx, roi)) throw new ScoringError('BOX_OUTSIDE_ROI', 'Defect box lies outside the inspected region.')
    return {
      defectId: id,
      x: (boxPx.x - roi.x) / pixelsPerMm - marginMm,
      y: (boxPx.y - roi.y) / pixelsPerMm - marginMm,
      w: boxPx.w / pixelsPerMm + 2 * marginMm,
      h: boxPx.h / pixelsPerMm + 2 * marginMm,
    }
  })
  return { widthMm: segment.widthMm, lengthMm: segment.lengthMm, blocked, placed: [] }
}

/** Grid step grows with the segment so every search stays bounded (at most ~60k positions per piece). */
export function gridStep(widthMm, lengthMm) {
  return Math.max(5, Math.ceil(Math.sqrt(widthMm * lengthMm / MAX_GRID_POSITIONS)))
}

export function planCut(inspection, { pieces, marginMm }) {
  validatePieces(pieces)
  const constraints = cutConstraints(inspection, marginMm)
  const { widthMm, lengthMm, placed } = constraints
  const step = gridStep(widthMm, lengthMm)
  // Descending area, then stable ID, keeps the output deterministic for identical input.
  const ordered = [...pieces].sort((a, b) => b.wMm * b.hMm - a.wMm * a.hMm || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
  const positions = []
  const unplaced = []
  for (const piece of ordered) {
    let match = null
    search: for (let y = 0; y < lengthMm; y += step) {
      for (let x = 0; x < widthMm; x += step) {
        for (const rotationDeg of [0, 90]) {
          const position = { pieceId: piece.id, xMm: x, yMm: y, rotationDeg }
          if (placementAllowed(position, piece, constraints)) {
            match = position
            break search
          }
        }
      }
    }
    if (!match) {
      unplaced.push(piece.id)
      continue
    }
    positions.push(match)
    placed.push({ pieceId: piece.id, x: match.xMm, y: match.yMm, ...pieceSize(piece, match.rotationDeg) })
  }
  const usedArea = placed.reduce((total, box) => total + box.w * box.h, 0)
  return { positions, unplaced, utilization: usedArea / (widthMm * lengthMm), algorithmVersion: ALGORITHM_VERSION, gridMm: step }
}
