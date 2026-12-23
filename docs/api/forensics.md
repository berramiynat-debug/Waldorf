# Forensics API and handoff (Loomtrace, scoring, Ghost Cut)

Owner: Çağlar · branch `feat/caglar-forensics-vision` · base `dev/integration` e87cb51 · contracts `@waldorf/contracts` (`packages/contracts/src/forensics.js`, unchanged).

This file is also the module handoff (spec §5 `docs/handoffs/CAGLAR.md`; see the path note in `docs/team/requests/caglar.md`).

## Run and test

```text
npm ci
npm run check                                   # lint, all tests, build, contracts
npx vitest run server/src/modules/forensics     # API + scoring + cutting (in-memory replica set)
npx vitest run client/src/features              # detector, parity, vision
```

No environment variable is needed by this module. Optional client variable: `VITE_TESSDATA_URL` (Label Decoder language data).

## Routes (`/api/v1`, mounted by Foundation `server/src/app.js`)

Envelopes `{ data, meta }`; errors `{ error: { code, message, details, requestId } }`. All inspection and cut-plan routes need `Authorization: Bearer <token>`; another user's ID answers 404.

| Method | Path | Body → result |
| --- | --- | --- |
| GET | `/inspection-profiles/:id` | public, read-only → `InspectionProfile` (below); 422 `PROFILE_UNAVAILABLE` / `UNKNOWN_PROFILE` |
| GET | `/inspections?page=&limit=` | own `Inspection[]`, newest first |
| POST | `/inspections` | `InspectionInput` → 201 `Inspection` (`result: null`) |
| GET | `/inspections/:id` | `Inspection` |
| PATCH | `/inspections/:id` | partial `InspectionInput` → `Inspection`, clears `result`/`profileVersion`. Loomtrace sends `?revision=0` or, for DTOs without a revision, `?updatedAt=<encoded ISO timestamp>`. 409 `CONFLICT` on stale edits or `REFERENCED` while cut plans exist. |
| DELETE | `/inspections/:id` | 204; 409 `REFERENCED` while cut plans exist |
| POST | `/inspections/:id/score` | `{ profileVersion, revision?, updatedAt? }` → `Inspection` with server `result` (30/min). A stale version returns 409 `CONFLICT` without writing a score. |
| GET | `/cut-plans?inspectionId=` | own `CutPlan[]` |
| POST | `/cut-plans` | `CutPlanInput` → 201 `CutPlan`, recomputed on the server (30/min) |
| GET / DELETE | `/cut-plans/:id` | `CutPlan` / 204 |

The client never sends scores, owners or positions: unknown keys are 400 (strict schemas), and the server recomputes everything from stored geometry.

### Example (synthetic, test-only IDs and values)

```json
POST /api/v1/inspections
{ "rollId": "TEST-ROLL-Ç1", "imageSize": { "w": 2200, "h": 4100 },
  "roi": { "x": 100, "y": 50, "w": 2000, "h": 4000 }, "reference": { "x": 120, "y": 60, "w": 64, "h": 64 },
  "pixelsPerMm": 2, "segment": { "widthMm": 1000, "lengthMm": 2000, "startMm": 0 },
  "candidates": [{ "id": "c1", "boxPx": { "x": 500, "y": 250, "w": 40, "h": 40 }, "areaPx": 900, "typeHint": "stain", "deviation": 7.5 }],
  "confirmed": [{ "id": "c1", "boxPx": { "x": 500, "y": 250, "w": 40, "h": 40 }, "type": "hole", "status": "approved" }] }

POST /api/v1/inspections/<id>/score   { "profileVersion": "four-point-ignou-v1" }
→ "result": { "rawPoints": 2, "cappedPoints": 2, "areaYd2": 2.392, "score100": 83.61, "grade": "above-review-threshold" }
```

## Validation and failure states

- 422 `VALIDATION_ERROR`/`INVALID_VALUE`: ROI/reference outside the image, boxes outside the ROI, duplicate IDs, unknown defect type (`stain`, `yarn-anomaly`, `hole`, `other`), image side > 20 000 px, > 500 candidates.
- 422 `UNSUPPORTED_REFERENCE`: reference < 16 × 16 px.
- 409 `SEGMENT_OVERLAP`: same owner and roll, overlapping `[startMm, startMm + lengthMm)` (transaction + per-roll lock).
- Scoring: 422 `PROFILE_UNAVAILABLE` (no valid stored profile → formal scoring blocked, detection still works), `UNKNOWN_PROFILE`, `UNCALIBRATED`, `PARTIAL_SEGMENT` (ROI ≠ declared width/length within 3 %), `REVIEW_INCOMPLETE`; 409 `CONFLICT` if the inspection changed while scoring.

## Detector (browser worker, `lib/detect.js`)

`detectDefects({ rgba, width, height, roi, reference, threshold = 3, minArea = 10, scaleX, scaleY, flattenRadius = 0, chroma = false, photoMode = false })` → `{ candidates, mask, heat, warnings }`. Robust z of luma, 3 × 3 texture and gradient against the sound reference; optional shading correction (luma minus its local mean over a (2r + 1)² window, r ≤ 128) and opponent colour channels (R − G, (R + G)/2 − B). Defaults reproduce the original detector. When the shared contract has `InspectionInput.detector` (Platform branch), the settings of the last scan are saved with the inspection and printed in the PDF: `{ algorithmVersion, threshold, minArea, analysisScale }`. The optional aids have no field of their own, so the version names them, e.g. `loomtrace-robust-z-v1+flat24+chroma`. `Inspection.revision` starts at 0 and grows by one with each PATCH; scoring does not change it.

`photoMode: true` (UI "Photo mode (local contrast)", off by default; colour channels start on in this mode) is stored as `loomtrace-local-v2[+flatN][+chroma]`. Luma and the optional colour channels are averaged over 3 × 3 pixels, then a pixel counts only where it differs in the same direction from both sides at radius max(16, long side / 24) preview px, horizontally or vertically. The scale is max(channel floor 5 or 4, reference MAD, ROI 90th percentile / 2.25). Gradient and texture are not used for detection in this mode. A region is kept only if its RMS z over max(support, area) pixels reaches 2 × threshold, or its peak reaches 6 × threshold, with support = min(200, ROI area / 1200). This removes small isolated peaks, but also faint broad stains, and a defect covering more than about 10 % of the ROI raises the noise floor. `REFERENCE_MISMATCH` is added when the reference texture differs by more than 3 × from most of the ROI. Operator review is still required.

Both modes throw a `RangeError` for invalid dimensions or settings (`photoMode` and `chroma` must be booleans), for pixels with alpha < 250 in or near the ROI or reference (1 px or the shading radius in the original mode, the local radius + 1 + shading radius in Photo mode), for a flat reference, and for an ROI that has a single RGB value. Opening a saved inspection restores the stored scan settings (`restoreDetectorSettings`), so a re-scan uses them. Its stored candidates and decisions stay valid when the original photo is loaded, until a region changes or a new scan runs.

## Inspection profile (source-defined, V3/V4)

Read-only from Berra's `sourceManifests.inspectionProfile` through the shared Mongoose connection (`services/profile.js`), validated by `normalizeProfile`: breakpoints strictly ascending, `lengthPoints.length = breakpoints + 1`, positive units, HTTPS source. Several manifests with the same ID must agree. Current profile:

`four-point-ignou-v1` — IGNOU Unit 18 Table 18.1 (educational). Lengths ≤ 76.2 / 152.4 / 228.6 mm → 1 / 2 / 3 points, longer 4; holes ≤ 25.4 mm → 2, larger 4; cap 4 per 914.4 mm linear yard; normalized to 100 yd²; review threshold 40.

- Upper breakpoints are inclusive (76.2 mm → 1 point, 76.3 mm → 2).
- `areaYd2 = widthMm × lengthMm / 914.4²`; `score100 = cappedPoints / areaYd2 × reportAreaYd2`.
- Strip of a defect = `floor((startMm + (box.y − roi.y) / pixelsPerMm) / linearYardMm)`. A defect crossing a strip boundary is counted once, in the strip of its start (the source table does not define this; recorded in reports).
- The profile defines a review threshold, not A/B bands: `grade` is `within-review-threshold` or `above-review-threshold`. No certification claim.
- A partial segment (ROI shorter or narrower than declared) gets no normalized score (422 `PARTIAL_SEGMENT`).

## Ghost Cut (`ghost-cut-first-fit-v2`, V5)

Rectangles and simple polygons. Pieces sorted by true area descending, then ID; first-fit row-major scan from the roll start (smallest y, then x) on a bounded grid (≤ 60 000 positions per piece). Approved defects inflated by `marginMm` (0–500) are forbidden; overlap with placed pieces is forbidden (AABB for rectangles, outline against outline for polygons); edges may touch. `lengthwise` → 0° only, `crosswise` → 90° only (needs `rotate90`), `any` → 0° then 90° if `rotate90`. Server `utilization` = placed area ÷ segment area (0–1). The client also shows full-sheet waste and used-length utilization (`cutMetrics`). Not optimal nesting; no savings, cost or carbon figures.

Optional fields, used when the shared contract has them (Platform branch) and hidden in the UI otherwise:

- `quantity` 1–50, at most 100 copies per plan. Copies share the piece ID: `positions` holds one entry per placed copy, `unplaced` repeats the ID once per copy that did not fit.
- `polygonMm` 3–64 points, y down, starting at 0, 0, with a bounding box equal to `wMm` × `hMm` (0.01 mm tolerance). Concave shapes are fine; outlines that cross or touch themselves are refused (422 `INVALID_POLYGON`). 90° is a quarter turn, never a mirror image. Utilization uses the outline area.
- Outline comparisons have a fixed, counted limit; beyond it the plan is refused (422 `PLAN_TOO_COMPLEX`) instead of blocking the server.

v2 gives the same layout as v1 for single rectangles.

## Exported ports (import paths and signatures)

| Port | Signature |
| --- | --- |
| `server/src/modules/forensics/services/scoring.js` | `scoreInspection(input, profile) → {rawPoints, cappedPoints, areaYd2, score100, grade} \| null`; `normalizeProfile(raw)`; `defectPoints(type, lengthMm, profile)`; `segmentCoverage(input)`; `calibratePixelsPerMm(px, mm, samePlane)`; `checkPerspective(a, b)` |
| `server/src/modules/forensics/services/profile.js` | `loadInspectionProfile(id) → Promise<InspectionProfile>` (read-only) |
| `server/src/modules/forensics/services/cutting.js` | `planCut(inspection, {pieces, marginMm})`, `placementAllowed(position, piece, constraints)` (leave the moved copy out of `constraints.placed`), `cutConstraints(inspection, marginMm)`, `pieceShape(piece, position)`, `pieceArea(piece)` |
| `server/src/modules/forensics/services/inspections.js` | owner-scoped `listInspections/getInspection/createInspection/updateInspection/deleteInspection/scoreStoredInspection(…, ctx)` and cut-plan equivalents; `ctx = {userId, role, requestId}` — usable by Dorota tools and Passport |
| `client/src/features/forensics/lib/geometry.js` | browser copy of scoring + cutting (+ `defectRows`, `cutMetrics`); parity-tested |
| `client/src/features/forensics/routes.jsx` | `/forensics` route (lazy Loomtrace) |

## Incoming / outgoing dependencies

- In: Berra Foundation (auth, `api()`, `ok`, `ApiError`, rate limits, Mongoose connection), Berra `sourceManifests.inspectionProfile`, Berra `/fonts/NotoSans-Regular.ttf` (PDF; on `feat/berra-platform`), shared UI kit.
- Out: inspection/cut-plan DTOs and services for Berra Passport/Wardrobe (linked through `references` on `feat/berra-platform`) and Deniz's Dorota registry (`getOwnedInspection`, `getOwnedCuttingPlan` from `fb992a8`). Vision hand-offs to Cemre: see `vision.md`.

## Local photo verification on reopen

When an operator creates an inspection, Loomtrace keeps the original file's SHA-256 digest in memory and tries to retain it in the current tab's session storage. The lookup uses the owner and inspection IDs, with the revision (when present) and server update time checked on read. Only a successful edit in that tab carries the known digest forward. Scoring never writes a photo association. A file selected after reopening cannot establish or replace this association. No file bytes, EXIF or digest are sent to the server.

Loomtrace sends the saved `updatedAt` string unchanged and includes the numeric `revision` whenever available, including zero. The server checks both supplied values against the owner's record before computing the score and checks the stored version again during the atomic write. Older callers that omit both fields still request a score for the latest stored version. They have no protection against edits that precede the request. The UI checks the returned owner, ID, revision and timestamp before using a score or exporting a PDF. On a scoring conflict, reopen the latest row in **Saved inspections** and review its decisions before retrying.

Reloading a file requires both the original dimensions and the same file digest. A mismatch or a missing association blocks attaching the photo, scoring and PDF export until the operator selects the verified original, chooses **Continue without photo** or starts a new inspection. The PDF builder checks the file again and omits both crops and the hash for a report without evidence. An original file edited or re-encoded elsewhere can have a different digest.

When browser storage is unavailable, the open inspection can still use its in-memory digest. After the tab session ends, for older records or when SHA-256 is unavailable, the operator can use a photo-free report. This client-side check prevents accidental substitutions. It provides no independent proof of authenticity or cross-device verification.
