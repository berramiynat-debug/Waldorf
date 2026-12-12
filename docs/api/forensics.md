# Forensics API (Loomtrace, scoring, Ghost Cut)

Owner: Çağlar. Base path `/api/v1`. Every route needs `Authorization: Bearer <token>`; records are owner-scoped (another user's ID answers 404). Bodies and responses use `InspectionInput`, `Inspection`, `CutPlanInput` and `CutPlan` from `packages/contracts/src/forensics.js`. Envelopes are `{ data, meta }`; errors are `{ error: { code, message, details, requestId } }`.

Images never reach the server. Detection runs in a browser Web Worker; only geometry (pixel boxes, calibration, segment) and operator decisions are stored.

| Method | Path | Result |
| --- | --- | --- |
| GET | `/inspections` | Own inspections, newest first |
| POST | `/inspections` | 201 `Inspection`, `result: null` |
| GET | `/inspections/:id` | `Inspection` |
| PATCH | `/inspections/:id` | Full `InspectionInput`; clears `result`. 409 `REFERENCED` while cut plans exist |
| DELETE | `/inspections/:id` | 204. 409 `REFERENCED` while cut plans exist |
| POST | `/inspections/:id/score` | `Inspection` with server `result` (rate limited, 30/min) |
| GET | `/cut-plans?inspectionId=` | Own cut plans |
| POST | `/cut-plans` | 201 `CutPlan`, positions computed on the server (rate limited) |
| GET / DELETE | `/cut-plans/:id` | `CutPlan` / 204 |

## Validation (422 `VALIDATION_ERROR` unless noted)

- ROI, reference and boxes lie inside the image; candidate and confirmed boxes lie inside the ROI; IDs are unique; types are `stain`, `yarn-anomaly`, `hole`, `other`.
- Reference smaller than 16 px → 422 `UNSUPPORTED_REFERENCE`.
- Two inspections of the same `rollId` whose segments `[startMm, startMm+lengthMm)` overlap → 409 `SEGMENT_OVERLAP` (checked inside a transaction with a per-roll lock).

## Scoring (`waldorf-demo-v1`)

Four-point demonstration profile, not an ASTM certification. Defect length = longer box side ÷ `pixelsPerMm`. Points: ≤ 3 in → 1, ≤ 6 in → 2, ≤ 9 in → 3, longer → 4; holes ≤ 1 in → 2, larger → 4. Each defect is counted in the yard strip `floor(startMm + yCentre / 914.4)`; each strip is capped at 4 points. `areaYd2 = widthMm × lengthMm / 914.4²`; `score100 = cappedPoints × 100 / areaYd2`; grade A ≤ 20, B ≤ 40, otherwise `reject`.

Score refusals: 422 `UNKNOWN_PROFILE`, `UNCALIBRATED` (no `pixelsPerMm`), `PARTIAL_SEGMENT` (ROI ≠ declared full width/length within 3 %), `REVIEW_INCOMPLETE` (a candidate without decision). A concurrent PATCH makes the score write fail with 409 `CONFLICT`.

The pure function is exported as `scoreInspection(input, profile)` from `server/src/modules/forensics/services/scoring.js`.

## Ghost Cut (`ghost-cut-first-fit-v1`)

Requires a calibrated, full-width, fully reviewed inspection. Pieces (≤ 100) are sorted by area descending then ID and placed first-fit on a bounded grid (≤ 60 000 positions per piece). Approved defects, inflated by `marginMm` (0–500), are forbidden; pieces may not overlap or leave the fabric. `grain: lengthwise` keeps 0°, `crosswise` needs `rotate90` and uses 90°, `any` tries 0° then 90° when allowed. `utilization` = placed area ÷ segment area. Unplaced pieces are listed by ID. This is a comparison aid, not optimal nesting.
