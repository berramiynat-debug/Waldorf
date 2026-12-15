// Ghost Cut (Rev.04 K03, WALDORF 6.0 p.26): deterministic first-fit placement of rectangles and simple polygons
// around approved, calibrated defect boxes. Not optimal nesting and no savings guarantee.
import { inside, ScoringError } from './scoring.js'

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
