// Browser copy of the server's pure LOOMTRACE geometry (server/src/modules/forensics/services).
// Browser code must not import server modules; tests/parity.test.js keeps both copies identical in behavior.
// The server always recomputes scores and cut plans; this copy drives previews and manual validation only.

export const MM_PER_INCH = 25.4
export const MM_PER_YARD = 914.4
// The ROI must match the declared full-width segment within this relative tolerance.
export const SEGMENT_TOLERANCE = 0.03

export const DEFECT_TYPES = Object.freeze(['stain', 'yarn-anomaly', 'hole', 'other'])

export const DEMO_PROFILE = Object.freeze({
  version: 'waldorf-demo-v1',
  source: 'WALDORF Rev.04 handbook p.28 and WALDORF 6.0 proposal p.25 (example business profile)',
  purchaserRules: 'Demo only: each defect at most 4 points, each linear-yard strip at most 4 points, ' +
    'a defect is assigned to the strip in which it starts. Long-defect and strip rules must be confirmed by the customer.',
  regularBreakpointsIn: Object.freeze([3, 6, 9]),
  holeBreakpointIn: 1,
  holePoints: Object.freeze({ small: 2, large: 4 }),
  capPerYard: 4,
  gradeA: 20,
  gradeB: 40,
  disclaimer: 'Demonstration profile. Not an ASTM or other official certification, and not a whole-roll grade ' +
    'unless the full roll was inspected.',
})

export const PROFILES = Object.freeze({ [DEMO_PROFILE.version]: DEMO_PROFILE })

export class ScoringError extends RangeError {
  constructor(code, message, details) {
    super(message)
    this.code = code
    this.details = details
  }
}

const positive = value => Number.isFinite(value) && value > 0

/** pixelsPerMm = measured pixel distance / known millimetres, e.g. 400 px / 100 mm = 4 px/mm. */
export function calibratePixelsPerMm(pixelDistance, millimetres, samePlane) {
  if (samePlane !== true || !positive(pixelDistance) || !positive(millimetres)) {
    throw new ScoringError('INVALID_CALIBRATION',
      'Calibration requires positive measurements and a confirmed same-plane reference.')
  }
  return pixelDistance / millimetres
}

/**
 * Optional perspective check: a second ruler measured along the other image axis must give the same scale.
 * Returns the averaged scale or throws when the two scales disagree by more than the tolerance.
 */
export function checkPerspective(primaryScale, secondaryScale, tolerance = SEGMENT_TOLERANCE) {
  if (!positive(primaryScale)) throw new ScoringError('INVALID_CALIBRATION', 'Calibrate the primary ruler first.')
  if (secondaryScale === null || secondaryScale === undefined) return primaryScale
  if (!positive(secondaryScale)) throw new ScoringError('INVALID_CALIBRATION', 'The second ruler is invalid.')
  if (Math.abs(primaryScale - secondaryScale) / primaryScale > tolerance) {
    throw new ScoringError('PERSPECTIVE_MISMATCH',
      'The two rulers give different scales. Re-take the photo with a flat, perpendicular camera.')
  }
  return (primaryScale + secondaryScale) / 2
}

export function inside(box, bounds) {
  return Boolean(box) && Number.isFinite(box.x) && Number.isFinite(box.y) && positive(box.w) && positive(box.h) &&
    box.x >= bounds.x && box.y >= bounds.y && box.x + box.w <= bounds.x + bounds.w && box.y + box.h <= bounds.y + bounds.h
}

export function validateBox(box, bounds) {
  if (!inside(box, bounds)) throw new ScoringError('BOX_OUTSIDE_ROI', 'Defect box lies outside the inspected region.')
}

/** Length of a confirmed box in mm: max(w, h) / pixelsPerMm. */
export function defectLengthMm(boxPx, pixelsPerMm) {
  return Math.max(boxPx.w, boxPx.h) / pixelsPerMm
}

export function defectPoints(type, lengthMm, profile = DEMO_PROFILE) {
  const lengthIn = lengthMm / MM_PER_INCH
  if (type === 'hole') return lengthIn <= profile.holeBreakpointIn ? profile.holePoints.small : profile.holePoints.large
  return 1 + profile.regularBreakpointsIn.filter(limit => lengthIn > limit).length
}

/**
 * Describes how much of the declared segment the ROI really covers. Only a ROI that spans the declared
 * full width and length (within tolerance) can produce a normalized segment score.
 */
export function segmentCoverage({ roi, pixelsPerMm, segment }) {
  if (!positive(pixelsPerMm)) return { calibrated: false, full: false, roiWidthMm: null, roiLengthMm: null }
  const roiWidthMm = roi.w / pixelsPerMm
  const roiLengthMm = roi.h / pixelsPerMm
  const close = (a, b) => Math.abs(a - b) / b <= SEGMENT_TOLERANCE
  return {
    calibrated: true, roiWidthMm, roiLengthMm,
    full: close(roiWidthMm, segment.widthMm) && close(roiLengthMm, segment.lengthMm),
  }
}

/** Every current candidate must carry an operator decision before any score or cut plan. */
export function reviewComplete({ candidates, confirmed }) {
  const decided = new Set(confirmed.map(item => item.id))
  return candidates.every(candidate => decided.has(candidate.id))
}

/**
 * scoreInspection(input, profile) -> {rawPoints, cappedPoints, areaYd2, score100, grade} | null
 * Returns null when the inspection is uncalibrated or covers only part of the declared segment.
 * Throws ScoringError for invalid geometry, unknown profile or incomplete operator review.
 */
export function scoreInspection(input, profile = DEMO_PROFILE) {
  const { roi, pixelsPerMm, segment, confirmed, candidates = [], profileVersion } = input
  if (!profile || profileVersion !== profile.version) {
    throw new ScoringError('UNKNOWN_PROFILE', 'Unknown scoring profile version.')
  }
  if (!roi || !positive(roi.w) || !positive(roi.h) || !Array.isArray(confirmed)) {
    throw new ScoringError('INVALID_GEOMETRY', 'A valid region and operator decisions are required.')
  }
  const { widthMm, lengthMm, startMm } = segment ?? {}
  if (!positive(widthMm) || !positive(lengthMm) || !Number.isFinite(startMm) || startMm < 0) {
    throw new ScoringError('INVALID_SEGMENT', 'The segment needs a positive width, length and a roll offset.')
  }
  if (!reviewComplete({ candidates, confirmed })) {
    throw new ScoringError('REVIEW_INCOMPLETE', 'Approve or reject every candidate before scoring.')
  }
  const coverage = segmentCoverage({ roi, pixelsPerMm, segment })
  if (!coverage.calibrated || !coverage.full) return null

  const areaYd2 = (widthMm / MM_PER_YARD) * (lengthMm / MM_PER_YARD)
  const strips = new Map()
  let rawPoints = 0
  for (const defect of confirmed) {
    if (defect.status !== 'approved') continue
    validateBox(defect.boxPx, roi)
    // The image y axis runs along the roll length; the ROI top edge is the segment start.
    const startAlongSegment = (defect.boxPx.y - roi.y) / pixelsPerMm
    const points = defectPoints(defect.type, defectLengthMm(defect.boxPx, pixelsPerMm), profile)
    // Demo policy: a long defect is attributed to the strip where it starts.
    const strip = Math.floor((startMm + startAlongSegment) / MM_PER_YARD)
    rawPoints += points
    strips.set(strip, (strips.get(strip) ?? 0) + points)
  }
  const cappedPoints = [...strips.values()].reduce((sum, points) => sum + Math.min(points, profile.capPerYard), 0)
  const score100 = 100 * cappedPoints / areaYd2
  const grade = score100 <= profile.gradeA ? 'A' : score100 <= profile.gradeB ? 'B' : 'reject'
  return { rawPoints, cappedPoints, areaYd2, score100, grade }
}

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

/** Per-defect evidence rows for the report table: length, profile points and roll strip of each approved defect. */
export function defectRows({ roi, pixelsPerMm, segment, confirmed }, profile = DEMO_PROFILE) {
  return confirmed.filter(defect => defect.status === 'approved').map(defect => {
    const lengthMm = pixelsPerMm > 0 ? defectLengthMm(defect.boxPx, pixelsPerMm) : null
    return {
      ...defect, lengthMm,
      points: lengthMm === null ? null : defectPoints(defect.type, lengthMm, profile),
      strip: lengthMm === null ? null : Math.floor((segment.startMm + (defect.boxPx.y - roi.y) / pixelsPerMm) / MM_PER_YARD),
    }
  }).sort((a, b) => (a.strip ?? 0) - (b.strip ?? 0) || a.boxPx.y - b.boxPx.y)
}
