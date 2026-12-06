import { z } from 'zod'
import { Id, IsoDate, Name, Slug } from './base.js'
import { Owned } from './platform.js'

const nonnegative = z.number().nonnegative()
const positive = z.number().positive()
export const Rect = z.strictObject({ x: nonnegative, y: nonnegative, w: positive, h: positive })
export const InspectionInput = z.strictObject({
  rollId: Name, imageSize: z.strictObject({ w: z.int().positive(), h: z.int().positive() }),
  roi: Rect, reference: Rect, pixelsPerMm: positive.nullable(),
  segment: z.strictObject({ widthMm: positive, lengthMm: positive, startMm: nonnegative }),
  candidates: z.array(z.strictObject({ id: Name, boxPx: Rect, areaPx: positive, typeHint: Slug, deviation: nonnegative })),
  confirmed: z.array(z.strictObject({ id: Name, boxPx: Rect, type: Slug, status: z.enum(['approved', 'rejected']) })),
})
export const Inspection = InspectionInput.extend({
  ...Owned, profileVersion: Name.nullable(), createdAt: IsoDate, updatedAt: IsoDate,
  result: z.strictObject({
    rawPoints: nonnegative, cappedPoints: nonnegative, areaYd2: positive, score100: nonnegative, grade: Name,
  }).nullable(),
})
export const CutPlanInput = z.strictObject({
  inspectionId: Id, marginMm: nonnegative,
  pieces: z.array(z.strictObject({ id: Name, wMm: positive, hMm: positive, rotate90: z.boolean(), grain: Name })),
})
export const CutPlan = CutPlanInput.extend({
  ...Owned, positions: z.array(z.strictObject({ pieceId: Name, xMm: nonnegative, yMm: nonnegative,
    rotationDeg: z.union([z.literal(0), z.literal(90)]) })),
  unplaced: z.array(Name), utilization: z.number().min(0).max(1), algorithmVersion: Name,
})
