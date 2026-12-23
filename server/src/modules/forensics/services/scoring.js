// Four-point scoring for LOOMTRACE inspections (Rev.04 K02, Çağlar spec V4) driven by a source-defined profile.
// Pure functions: no database, no Express. The server recomputes every score from validated geometry.

export const MM_PER_INCH = 25.4
export const MM_PER_YARD = 914.4
// The ROI must match the declared full-width segment within this relative tolerance.
export const SEGMENT_TOLERANCE = 0.03

export const DEFECT_TYPES = Object.freeze(['stain', 'yarn-anomaly', 'hole', 'other'])

// Berra's sourceManifests.inspectionProfile (docs/database/SOURCE_MANIFEST.json on feat/berra-platform).
export const DEFAULT_PROFILE_ID = 'four-point-ignou-v1'
// Strip policy for a defect that crosses a linear-yard boundary: the source table does not define it, so the
// defect is counted once, in the strip that contains its start (top edge). Recorded in every report.
export const STRIP_POLICY = 'A defect is counted once, in the linear-yard strip that contains its start.'
export const GRADES = Object.freeze({ within: 'within-review-threshold', above: 'above-review-threshold' })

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

// Boxes and regions are scaled from preview pixels separately, so equal edges can differ by a rounding step.
const EDGE_TOLERANCE_PX = 1e-6

export function inside(box, bounds) {
  return Boolean(box) && Number.isFinite(box.x) && Number.isFinite(box.y) && positive(box.w) && positive(box.h) &&
    box.x >= bounds.x && box.y >= bounds.y &&
    box.x + box.w <= bounds.x + bounds.w + EDGE_TOLERANCE_PX && box.y + box.h <= bounds.y + bounds.h + EDGE_TOLERANCE_PX
}

export function validateBox(box, bounds) {
  if (!inside(box, bounds)) throw new ScoringError('BOX_OUTSIDE_ROI', 'Defect box lies outside the inspected region.')
}

/** Length of a confirmed box in mm: max(w, h) / pixelsPerMm. */
export function defectLengthMm(boxPx, pixelsPerMm) {
  return Math.max(boxPx.w, boxPx.h) / pixelsPerMm
}

const ascending = values => values.every((value, index) => index === 0 || value > values[index - 1])

/**
 * Validates a stored inspection profile and returns a frozen copy. Units are mm; lengthPoints has one entry
 * more than lengthBreakpointsMm; an upper breakpoint is inclusive (76.2 mm -> 1 point, 76.3 mm -> 2 points).
 */
export function normalizeProfile(raw) {
  const fail = () => { throw new ScoringError('INVALID_PROFILE', 'The stored inspection profile is invalid.') }
  if (!raw || typeof raw !== 'object' || typeof raw.id !== 'string' || !raw.id.trim()) fail()
  const { lengthBreakpointsMm: breaks, lengthPoints: points, holePoints } = raw
  const numbers = list => Array.isArray(list) && list.length > 0 && list.every(positive)
  if (!numbers(breaks) || !numbers(points) || !numbers(holePoints) || holePoints.length !== 2
    || points.length !== breaks.length + 1 || !ascending(breaks) || !ascending(points) || !ascending(holePoints)
    || ![raw.holeBreakpointMm, raw.linearYardMm, raw.capPerLinearYard, raw.reportAreaYd2, raw.reviewThreshold].every(positive)
    || !/^https:\/\//.test(raw.sourceUrl ?? '') || typeof raw.context !== 'string') fail()
  return Object.freeze({
    id: raw.id, sourceUrl: raw.sourceUrl, context: raw.context,
    lengthBreakpointsMm: Object.freeze([...breaks]), lengthPoints: Object.freeze([...points]),
    holeBreakpointMm: raw.holeBreakpointMm, holePoints: Object.freeze([...holePoints]),
    linearYardMm: raw.linearYardMm, capPerLinearYard: raw.capPerLinearYard,
    reportAreaYd2: raw.reportAreaYd2, reviewThreshold: raw.reviewThreshold,
  })
}

// Only collapse round-off from the scale, length and area divisions at a decision boundary.
// Never round measured lengths to display precision before scoring.
function atBoundary(value, limit) {
  return Math.abs(value - limit) <= 4 * Number.EPSILON * Math.abs(limit) ? limit : value
}

export function defectPoints(type, lengthMm, profile) {
  if (!positive(lengthMm)) throw new ScoringError('INVALID_GEOMETRY', 'Defect length must be positive.')
  const exceeds = limit => atBoundary(lengthMm, limit) > limit
  if (type === 'hole') return profile.holePoints[exceeds(profile.holeBreakpointMm) ? 1 : 0]
  return profile.lengthPoints[profile.lengthBreakpointsMm.filter(exceeds).length]
}

/** Linear-yard strip index of a confirmed box, counted from the roll start. */
export function stripIndex(boxPx, { roi, pixelsPerMm, segment }, profile) {
  const yards = (segment.startMm + (boxPx.y - roi.y) / pixelsPerMm) / profile.linearYardMm
  return Math.floor(atBoundary(yards, Math.round(yards)))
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
 * score100 = cappedPoints / areaYd2 * profile.reportAreaYd2, areaYd2 = widthMm * lengthMm / 914.4².
 * The profile defines a review threshold, not A/B bands, so grade is within/above that threshold only.
 * Returns null when the inspection is uncalibrated or covers only part of the declared segment.
 * Throws ScoringError for invalid geometry, a missing profile or incomplete operator review.
 */
export function scoreInspection(input, profile) {
  const { roi, pixelsPerMm, segment, confirmed, candidates = [], profileVersion } = input
  if (!profile || profileVersion !== profile.id) {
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
  if (!positive(areaYd2)) throw new ScoringError('INVALID_SEGMENT', 'The inspected area must be positive.')
  const strips = new Map()
  let rawPoints = 0
  for (const defect of confirmed) {
    if (defect.status !== 'approved') continue
    validateBox(defect.boxPx, roi)
    const points = defectPoints(defect.type, defectLengthMm(defect.boxPx, pixelsPerMm), profile)
    const strip = stripIndex(defect.boxPx, { roi, pixelsPerMm, segment }, profile)
    rawPoints += points
    strips.set(strip, (strips.get(strip) ?? 0) + points)
  }
  const cappedPoints = [...strips.values()].reduce((sum, points) => sum + Math.min(points, profile.capPerLinearYard), 0)
  const score100 = atBoundary(cappedPoints / areaYd2 * profile.reportAreaYd2, profile.reviewThreshold)
  const grade = score100 <= profile.reviewThreshold ? GRADES.within : GRADES.above
  return { rawPoints, cappedPoints, areaYd2, score100, grade }
}
