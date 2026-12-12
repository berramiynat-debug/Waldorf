// Four-point scoring for LOOMTRACE inspections (Rev.04 K02, WALDORF 6.0 p.25).
// Pure functions: no database, no Express. The server recomputes every score from validated geometry.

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
