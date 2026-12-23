// Browser copy of the server's pure LOOMTRACE geometry (server/src/modules/forensics/services/scoring.js and
// cutting.js). Browser code must not import server modules; tests/parity.test.js keeps both copies identical.
// The server always recomputes scores and cut plans; this copy drives previews and manual validation only.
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

// Ghost Cut (Rev.04 K03, WALDORF 6.0 p.26): deterministic first-fit placement of rectangles and simple polygons
// around approved, calibrated defect boxes. Not optimal nesting and no savings guarantee.

export const ALGORITHM_VERSION = 'ghost-cut-first-fit-v2'
export const GRAINS = Object.freeze(['any', 'lengthwise', 'crosswise'])
// Total copies in one plan, counting each piece's quantity.
export const MAX_PIECES = 100
export const MAX_QUANTITY = 50
export const MAX_POLYGON_POINTS = 64
export const MAX_MARGIN_MM = 500
const MAX_GRID_POSITIONS = 60_000
const POLYGON_TOLERANCE_MM = 0.01
// Counted, not timed, so the same input always gives the same answer. Keeps one plan from blocking the server.
const MAX_TRIANGLE_TESTS = 100_000_000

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

const cross = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0])
const signedArea = points => points.reduce((sum, point, index) => {
  const next = points[(index + 1) % points.length]
  return sum + point[0] * next[1] - next[0] * point[1]
}, 0) / 2

/** True cut area of one copy: the outline area for polygons, width × height otherwise. */
export function pieceArea(piece) {
  return piece.polygonMm ? Math.abs(signedArea(piece.polygonMm)) : piece.wMm * piece.hMm
}

export const pieceQuantity = piece => piece.quantity ?? 1

function edgesMeet(a, b, c, d) {
  const onEdge = (p, q, r) => Math.min(p[0], q[0]) <= r[0] && r[0] <= Math.max(p[0], q[0]) &&
    Math.min(p[1], q[1]) <= r[1] && r[1] <= Math.max(p[1], q[1])
  const [d1, d2, d3, d4] = [cross(c, d, a), cross(c, d, b), cross(a, b, c), cross(a, b, d)].map(Math.sign)
  return (d1 * d2 < 0 && d3 * d4 < 0) || (d1 === 0 && onEdge(c, d, a)) || (d2 === 0 && onEdge(c, d, b)) ||
    (d3 === 0 && onEdge(a, b, c)) || (d4 === 0 && onEdge(a, b, d))
}

/** Ear clipping. Returns null when the outline touches or crosses itself or has no area. */
function triangulate(points) {
  const count = points.length
  const area = signedArea(points)
  if (!(Math.abs(area) > 1e-6)) return null
  for (let i = 0; i < count; i++) {
    const [a, b, next] = [points[i], points[(i + 1) % count], points[(i + 2) % count]]
    if (a[0] === b[0] && a[1] === b[1]) return null
    // Neighbouring edges share one point only: an edge must not fold back over the previous one.
    if (cross(a, b, next) === 0 && (b[0] - a[0]) * (next[0] - b[0]) + (b[1] - a[1]) * (next[1] - b[1]) < 0) return null
    for (let j = i + 2; j < count; j++) {
      if (i === 0 && j === count - 1) continue
      if (edgesMeet(a, b, points[j], points[(j + 1) % count])) return null
    }
  }
  const rest = area > 0 ? [...points] : [...points].reverse()
  const triangles = []
  while (rest.length > 3) {
    const ear = rest.findIndex((b, index) => {
      const a = rest.at(index - 1)
      const c = rest[(index + 1) % rest.length]
      const turn = cross(a, b, c)
      if (turn <= 0) return turn === 0
      return !rest.some(p => p !== a && p !== b && p !== c && cross(a, b, p) >= 0 && cross(b, c, p) >= 0 && cross(c, a, p) >= 0)
    })
    if (ear < 0) return null
    const triangle = [rest.at(ear - 1), rest[ear], rest[(ear + 1) % rest.length]]
    if (cross(...triangle) > 0) triangles.push(triangle)
    rest.splice(ear, 1)
  }
  if (cross(...rest) > 0) triangles.push(rest)
  const covered = triangles.reduce((sum, triangle) => sum + signedArea(triangle), 0)
  return Math.abs(covered - Math.abs(area)) <= 1e-6 * Math.max(1, Math.abs(area)) ? triangles : null
}

function withBox(corners) {
  const [x, y] = [0, 1].map(axis => Math.min(...corners.map(point => point[axis])))
  return { corners, x, y, w: Math.max(...corners.map(point => point[0])) - x, h: Math.max(...corners.map(point => point[1])) - y }
}

// Quarter turn inside the piece box (clockwise on screen, where y points down): never a mirror image.
const turnPoint = (piece, [x, y]) => [piece.hMm - y, x]
const outlines = new WeakMap()

/** Outline and triangles of a polygon piece in its own box, cached because the planner asks for every grid position. */
function outline(piece, rotationDeg) {
  if (!piece.polygonMm) return null
  let cached = outlines.get(piece)
  if (!cached) {
    const triangles = triangulate(piece.polygonMm)
    if (!triangles) return null
    const turn = point => turnPoint(piece, point)
    cached = { 0: { points: piece.polygonMm, triangles: triangles.map(withBox) },
      90: { points: piece.polygonMm.map(turn), triangles: triangles.map(corners => withBox(corners.map(turn))) } }
    outlines.set(piece, cached)
  }
  return cached[rotationDeg]
}

/** Placed shape in segment mm: its box, plus the local outline for polygon pieces. Null if the rotation is not allowed. */
export function pieceShape(piece, position) {
  const size = pieceSize(piece, position.rotationDeg)
  if (!size) return null
  const shape = outline(piece, position.rotationDeg)
  return { pieceId: piece.id, x: position.xMm, y: position.yMm, ...size, ...(shape && { points: shape.points, triangles: shape.triangles }) }
}

const rectTriangles = ({ w, h }) => [withBox([[0, 0], [w, 0], [w, h]]), withBox([[0, 0], [w, h], [0, h]])]

function separated(a, b, dx, dy) {
  for (let i = 0; i < 3; i++) {
    const p = a[i]
    const q = a[(i + 1) % 3]
    const nx = q[1] - p[1]
    const ny = p[0] - q[0]
    // Triangles wind the same way, so everything inside lies on the negative side of each outward normal.
    const edge = nx * p[0] + ny * p[1]
    const slack = 1e-7 * (Math.abs(nx) + Math.abs(ny))
    if (b.every(point => nx * (point[0] + dx) + ny * (point[1] + dy) >= edge - slack)) return true
  }
  return false
}

/** Interiors overlap. Touching edges are allowed. Plain boxes keep the exact AABB rule. */
export function shapesOverlap(a, b, budget) {
  if (!intersects(a, b)) return false
  if (!a.triangles && !b.triangles) return true
  const dx = b.x - a.x
  const dy = b.y - a.y
  // Keep only the triangles that reach the other shape's box before comparing pairs.
  const near = (shape, other, x, y) => (shape.triangles ?? rectTriangles(shape)).filter(item => intersects(item, { x, y, w: other.w, h: other.h }))
  const first = near(a, b, dx, dy)
  const second = near(b, a, -dx, -dy)
  if (budget) {
    budget.left -= (a.triangles?.length ?? 2) + (b.triangles?.length ?? 2) + first.length * second.length
    if (budget.left < 0) {
      throw new ScoringError('PLAN_TOO_COMPLEX', 'This plan needs too many outline comparisons. Use fewer copies or simpler outlines.')
    }
  }
  return first.some(one => second.some(two =>
    one.x < two.x + dx + two.w && one.x + one.w > two.x + dx && one.y < two.y + dy + two.h && one.y + one.h > two.y + dy &&
    !separated(one.corners, two.corners, dx, dy) && !separated(two.corners, one.corners, -dx, -dy)))
}

/**
 * Shared validator for automatic and manual placement. `placed` holds the shapes of every other copy; copies of one
 * piece share its ID, so the caller leaves the moved copy out instead of matching by ID.
 */
export function placementAllowed(position, piece, { widthMm, lengthMm, blocked, placed, budget }) {
  if (!Number.isFinite(position.xMm) || !Number.isFinite(position.yMm) || position.xMm < 0 || position.yMm < 0) return false
  const size = pieceSize(piece, position.rotationDeg)
  if (!size || position.xMm + size.w > widthMm || position.yMm + size.h > lengthMm) return false
  const shape = pieceShape(piece, position)
  const hits = other => shapesOverlap(shape, other, budget)
  if (budget?.lastHit && hits(budget.lastHit)) return false
  const obstacle = blocked.find(hits) ?? placed.find(hits)
  if (budget) budget.lastHit = obstacle
  return !obstacle
}

function validatePolygon(piece) {
  const points = piece.polygonMm
  const fail = message => { throw new ScoringError('INVALID_POLYGON', piece.id + ': ' + message) }
  if (!Array.isArray(points) || points.length < 3 || points.length > MAX_POLYGON_POINTS ||
    !points.every(point => Array.isArray(point) && point.length === 2 && point.every(Number.isFinite))) {
    fail('an outline needs 3 to ' + MAX_POLYGON_POINTS + ' points.')
  }
  const near = (a, b) => Math.abs(a - b) <= POLYGON_TOLERANCE_MM
  const [xs, ys] = [0, 1].map(axis => points.map(point => point[axis]))
  if (!near(Math.min(...xs), 0) || !near(Math.min(...ys), 0) || !near(Math.max(...xs), piece.wMm) || !near(Math.max(...ys), piece.hMm)) {
    fail('the outline must start at 0, 0 and fill exactly the piece width and height.')
  }
  if (!outline(piece, 0)) fail('the outline must be a simple shape that does not cross or touch itself.')
}

export function validatePieces(pieces) {
  if (!Array.isArray(pieces) || pieces.length < 1 || pieces.length > MAX_PIECES) {
    throw new ScoringError('INVALID_PIECES', 'Use between 1 and ' + MAX_PIECES + ' pieces.')
  }
  const ids = new Set()
  let copies = 0
  for (const piece of pieces) {
    if (typeof piece.id !== 'string' || !piece.id || ids.has(piece.id) || typeof piece.rotate90 !== 'boolean' ||
      ![piece.wMm, piece.hMm].every(value => Number.isFinite(value) && value > 0) || !GRAINS.includes(piece.grain)) {
      throw new ScoringError('INVALID_PIECES', 'Each piece needs a unique ID, positive size and grain any, lengthwise or crosswise.')
    }
    if (piece.grain === 'crosswise' && !piece.rotate90) {
      throw new ScoringError('INVALID_PIECES', 'A crosswise piece must allow 90° rotation.')
    }
    const quantity = pieceQuantity(piece)
    if (!Number.isInteger(quantity) || quantity < 1 || quantity > MAX_QUANTITY) {
      throw new ScoringError('INVALID_PIECES', 'Use a quantity between 1 and ' + MAX_QUANTITY + '.')
    }
    copies += quantity
    if (copies > MAX_PIECES) throw new ScoringError('INVALID_PIECES', 'Use at most ' + MAX_PIECES + ' copies in one plan.')
    if (piece.polygonMm !== undefined) validatePolygon(piece)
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

/**
 * Plans every copy. Pieces go by descending true area, then ID. One row-major scan per piece is enough for all its
 * copies: obstacles only grow, so a position refused to one copy stays refused to the next. Copies share the piece ID in
 * `positions`, and `unplaced` repeats the ID once per copy that did not fit.
 */
export function planCut(inspection, { pieces, marginMm }) {
  validatePieces(pieces)
  const constraints = { ...cutConstraints(inspection, marginMm), budget: { left: MAX_TRIANGLE_TESTS } }
  const { widthMm, lengthMm, placed } = constraints
  const step = gridStep(widthMm, lengthMm)
  const ordered = [...pieces].sort((a, b) => pieceArea(b) - pieceArea(a) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
  const positions = []
  const unplaced = []
  let usedArea = 0
  for (const piece of ordered) {
    let missing = pieceQuantity(piece)
    search: for (let y = 0; y < lengthMm; y += step) {
      for (let x = 0; x < widthMm; x += step) {
        for (const rotationDeg of [0, 90]) {
          const position = { pieceId: piece.id, xMm: x, yMm: y, rotationDeg }
          if (!placementAllowed(position, piece, constraints)) continue
          positions.push(position)
          placed.push(pieceShape(piece, position))
          usedArea += pieceArea(piece)
          if (--missing === 0) break search
        }
      }
    }
    for (; missing > 0; missing--) unplaced.push(piece.id)
  }
  return { positions, unplaced, utilization: Math.min(1, usedArea / (widthMm * lengthMm)), algorithmVersion: ALGORITHM_VERSION, gridMm: step }
}

/** Per-defect evidence rows for the report table: length, profile points and roll strip of each approved defect. */
export function defectRows({ roi, pixelsPerMm, segment, confirmed }, profile) {
  return confirmed.filter(defect => defect.status === 'approved').map(defect => {
    const lengthMm = pixelsPerMm > 0 ? defectLengthMm(defect.boxPx, pixelsPerMm) : null
    const scored = lengthMm !== null && profile
    return {
      ...defect, lengthMm,
      points: scored ? defectPoints(defect.type, lengthMm, profile) : null,
      strip: scored ? stripIndex(defect.boxPx, { roi, pixelsPerMm, segment }, profile) : null,
    }
  }).sort((a, b) => (a.strip ?? 0) - (b.strip ?? 0) || a.boxPx.y - b.boxPx.y)
}

/**
 * Layout metrics for display and reports. Area is the true piece area (outline area for polygons).
 * Full-sheet utilization uses the whole segment; used-length utilization uses the fabric length up to the
 * farthest placed piece edge. waste = 100 − utilization (percent).
 */
export function cutMetrics(plan, pieces, segment) {
  const byId = new Map(pieces.map(piece => [piece.id, piece]))
  let area = 0
  let usedLengthMm = 0
  for (const position of plan.positions) {
    const piece = byId.get(position.pieceId)
    const size = pieceSize(piece, position.rotationDeg)
    area += pieceArea(piece)
    usedLengthMm = Math.max(usedLengthMm, position.yMm + size.h)
  }
  const sheet = segment.widthMm * segment.lengthMm
  const fullPct = 100 * area / sheet
  const usedPct = usedLengthMm ? 100 * area / (segment.widthMm * usedLengthMm) : 0
  return { placedAreaMm2: area, usedLengthMm, fullSheet: { utilizationPct: fullPct, wastePct: 100 - fullPct },
    usedLength: { utilizationPct: usedPct, wastePct: usedLengthMm ? 100 - usedPct : 0 } }
}
