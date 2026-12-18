// Optional contract fields (scan settings, quantity, outline) are only offered when the shared schema accepts them,
// so this room works before and after the Platform contract change.
import { CutPlanInput, InspectionInput } from '@waldorf/contracts'

export const STORES_DETECTOR = 'detector' in InspectionInput.shape
const piece = CutPlanInput.shape.pieces.element.shape
export const PLANS_OUTLINES = 'quantity' in piece && 'polygonMm' in piece

/** Settings stored with an inspection. The optional aids have no field of their own, so the version names them. */
export function detectorSettings({ threshold, minArea, scaleX, scaleY, flattenRadius, chroma }) {
  return {
    algorithmVersion: 'loomtrace-robust-z-v1' + (flattenRadius ? '+flat' + flattenRadius : '') + (chroma ? '+chroma' : ''),
    threshold, minArea, analysisScale: Math.min(1, 1 / Math.max(scaleX, scaleY)),
  }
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
