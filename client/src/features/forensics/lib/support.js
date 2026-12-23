// Optional contract fields (scan settings, quantity, outline) are only offered when the shared schema accepts them,
// so this room works before and after the Platform contract change.
import { CutPlanInput, InspectionInput } from '@waldorf/contracts'
import { MAX_FLATTEN_RADIUS } from './detect.js'

export const STORES_DETECTOR = 'detector' in InspectionInput.shape
const piece = CutPlanInput.shape.pieces.element.shape
export const PLANS_OUTLINES = 'quantity' in piece && 'polygonMm' in piece

/** Settings stored with an inspection. The optional aids have no field of their own, so the version names them. */
export function detectorSettings({ threshold, minArea, scaleX, scaleY, flattenRadius, chroma, photoMode }) {
  return {
    algorithmVersion: (photoMode ? 'loomtrace-local-v2' : 'loomtrace-robust-z-v1')
      + (flattenRadius ? '+flat' + flattenRadius : '') + (chroma ? '+chroma' : ''),
    threshold, minArea, analysisScale: Math.min(1, 1 / Math.max(scaleX, scaleY)),
  }
}

const STORED_VERSION = /^loomtrace-(robust-z-v1|local-v2)(?:\+flat([1-9]\d*))?(\+chroma)?$/

/** Scan settings of a stored inspection, so a reopened one is re-scanned the same way. Null when they cannot be read. */
export function restoreDetectorSettings(detector) {
  const match = STORED_VERSION.exec(detector?.algorithmVersion ?? '')
  const flattenRadius = Number(match?.[2] ?? 0)
  if (!match || flattenRadius > MAX_FLATTEN_RADIUS || !(detector.threshold > 0)
    || !Number.isInteger(detector.minArea) || detector.minArea < 1) return null
  return { photoMode: match[1] === 'local-v2', flattenRadius, chroma: Boolean(match[3]),
    threshold: detector.threshold, minArea: detector.minArea }
}

/** Number of the next manual, merged or split box. Stored boxes keep their IDs, so a reopened inspection counts on. */
export function nextManualNumber(candidates) {
  return 1 + Math.max(0, ...candidates.map(({ id }) => Number(/^manual-(\d+)/.exec(id)?.[1] ?? 0)))
}

/**
 * Reads "x,y x,y …" (spaces, semicolons or new lines between points) and moves the outline to 0, 0.
 * The piece size is the outline's bounding box.
 */
export function parseOutline(text) {
  const parts = text.trim().split(/[\s;]+/).filter(Boolean)
  const points = parts.map(part => part.split(',').map(value => value === '' ? NaN : Number(value)))
  if (points.length < 3 || points.length > 64 || !points.every(point => point.length === 2 && point.every(Number.isFinite))) {
    throw new RangeError('Write the outline as 3 to 64 points, for example 0,0 300,0 0,400.')
  }
  const [x, y] = [0, 1].map(axis => Math.min(...points.map(point => point[axis])))
  const polygonMm = points.map(([px, py]) => [px - x, py - y])
  const [wMm, hMm] = [0, 1].map(axis => Math.max(...polygonMm.map(point => point[axis])))
  if (!(wMm > 0) || !(hMm > 0)) throw new RangeError('The outline needs a width and a height.')
  return { polygonMm, wMm, hMm }
}
