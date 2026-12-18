# Çağlar completion report — Forensics, Vision & Textile Quality

Spec §5 `docs/CAGLAR_COMPLETION_REPORT.md`; kept here because CI ownership allows only my paths (see `docs/team/requests/caglar.md`).

Last updated 2026-12-18 (UTC run times below). Branch `feat/caglar-forensics-vision`, base `dev/integration` = Foundation `e87cb51c91c4a6dee922d55b48842d05bc49ce9d`. Windows 11, Node 24 (engine warning; repo targets 22). Binding inputs: `WALDORF_6_Master_Technical_Spec.md` (SHA-256 `04dc04d0…281b`, verified), `WALDORF_CAGLAR_Technical_Spec.md`, Rev.04 plan, WALDORF 6.0 proposal.

## Status lines

- `OWNER_SCOPE_STATUS=PARTIAL` — all owned features work and are tested, including real local OCR and a Playwright run; what Çağlar needed from Platform (OCR files, PDF font, contract fields, Passport link, E2E spec) is ready on `feat/berra-platform` and works in the trial merge. Open: merges, live Atlas and Gemini checks, and a weak real-photo detector result (K-T07 below).
- `FOUNDATION_STATUS=PASS` — built on published Foundation `e87cb51`; no shared file changed (`scripts/check-ownership.js` passes for this branch).
- `LIVE_DATA_PROVIDER_STATUS=BLOCKED` — no Atlas access from this machine (no `MONGODB_URI` used). The profile is read from `sourceManifests` in production; locally it was exercised only with a test fixture copied from Berra's `SOURCE_MANIFEST.json`. No Gemini call with a real key (see `COST_STATUS`).
- `TEAM_INTEGRATION_STATUS=PARTIAL` — local trial merge of all five branches (Berra `4f98027`, Cemre `46bfe9b`, Çağlar, Deniz `fb992a8`, Berkan `ccdf455`) passes `npm run check`. One shared browser check fails outside this module: `foundation.spec.js` opens `/climate` signed out, while Climate requires sign-in. Real merges are pending review.
- `COST_STATUS=PASS` — 0 TL; no paid action, account or real key. On 2026-12-15 a local test of Deniz's gateway was wired wrongly, so up to three requests with the placeholder key `fake-test-key` and synthetic text may have reached the Gemini endpoint; all failed. No user data, real photo or real key was sent. Later tests blocked all network access. Billing dashboards not inspected (unverified).
- `GIT_STATUS` — local commits on `feat/caglar-forensics-vision`; push/PR state is reported at the end of this file.

## Gates V0–V7

| Gate | Status | Proof |
| --- | --- | --- |
| V0 safe input / worker | PASS | `vision/image.js` magic bytes, SVG/spoofed MIME rejection, 10 MiB, header dimensions before decode (16 MP), EXIF orientation via `createImageBitmap`, SHA-256, stale-load guard; detector in a Web Worker with progress/cancel (`lib/scan.js`, `useScan.js`). Tests `vision/tests/intake.test.js`, `forensics/tests/detect.test.js` (cancellation). |
| V1 Mirror + Label Decoder | PARTIAL | Local Mirror measurements (`measure.js`) and consented Dorota option; Label Decoder parsing for TR/EN, both percent orders, trim/lining/filling, spans, conflicts, complete/partial/unknown, per-row confirmation. Real local OCR verified with downloaded `tur`+`eng` data (see "OCR run"); the same files (equal SHA-256) are now on `feat/berra-platform`. Mirror → Dorota `extractStyle` → Fabric Lab works end to end in the five-branch trial merge with a mocked AI response; no live Gemini call. |
| V2 Chromatic Extraction | PASS | `extractPaletteResult` Lab D65 k-means, K 2–12, ΔE76 merge, stable order, counts, method/version; tests single/two-equal/transparent/large/determinism; hand-off to Cemre verified in browser. |
| V3 Loomtrace detection | PARTIAL | Reference-based robust z (Y, texture, gradient; optional shading correction and colour channels), 3 × 3 opening/closing, 8-connected components, min area, original coordinates; operator approve/reject/merge/split/add/reclassify; only confirmed defects score. Optional operator aids (off by default): shading correction (local-mean luma removal, radius 0–128 px) and opponent colour channels. Tests: known regions (IoU), noise, edge clipping, touching vs separate, morphology, scaling, threshold, shading ramp, equal-luminance colour stain, invalid aid settings, unchanged defaults. Mapping to spec's local-window variant: see "Reconciliations". Real-photo K-T07 result is weak (see below). |
| V4 calibrated score + PDF | PARTIAL | Source profile `four-point-ignou-v1` from `sourceManifests` (read-only), boundary tests below/at/above, holes, cap, exact yard, empty list, partial segment, missing/invalid profile (422 `PROFILE_UNAVAILABLE`). PDF: 2 pages, page numbers, profile URL/breakpoints, calibration, per-defect table, limitations, embedded Noto Sans — **only with Berra's font** (missing font → explicit error, no broken Turkish). |
| V5 Ghost Cut | PARTIAL | Deterministic first-fit for rectangles with grain/rotation, clearance, no overlap, unplaced list, server recompute, manual drag/keys with the same validator, full-sheet vs used-length utilization and waste, SVG export. Quantities and simple polygons (concave allowed) work on server, UI, SVG and PDF once the Platform contract is present. PARTIAL until that branch is merged. |
| V6 integration / persistence | PARTIAL | Owner-scoped Mongo models via shared connection, strict DTOs, server recomputation, rate limits, 401/404/409/422 tests. Cemre hand-offs (palette, label) verified in the merged browser run. Scan settings and edit revision stored when the contract has the fields. Passport link verified in the trial merge (Berra's `loomtrace.spec.js`). Dorota reads owned inspections and cut plans through these services; another user's records return 404 (five-branch trial merge). |
| V7 tests / docs / PR | PARTIAL | Commands below; docs `docs/api/forensics.md` (API + handoff), `docs/api/vision.md`, `docs/course/caglar.md` (traceability), this report. PR state at end. |

## Commands and results

| UTC | Command | Result |
| --- | --- | --- |
| 2026-12-12 22:2x | `npx vitest run server/src/modules/forensics` | 3 files, 31 tests passed |
| 2026-12-12 22:2x | `npx vitest run client/src/features` | 4 files, 33 tests passed |
| 2026-12-12 22:28 | `npm run check` (this branch) | exit 0 — lint clean, 8 files / 67 tests, build OK, contracts 3/3 |
| 2026-12-12 22:30 | local trial merge `origin/feat/berra-platform` + `origin/feat/cemre-material` + this branch, `npm run check` | exit 0 — 14 files / 101 tests, build OK, contracts 6/6 (trial branch deleted, not pushed) |
| 2026-12-15 14:0x | `npm run check` (this branch, Foundation contract) | exit 0 — 9 files / 81 tests passed, 2 skipped (they need the Platform contract fields), contracts 3/3 |
| 2026-12-15 14:0x | trial merge, `npm run check` | exit 0 — 16 files / 123 tests, none skipped, contracts 8/8 |
| 2026-12-15 14:0x | trial merge, `PLAYWRIGHT_CHANNEL=msedge npm run test:e2e` | 9 passed, including the room titles and the Loomtrace → Passport spec |
| 2026-12-15 14:1x | local uncommitted spec in the trial merge: three triangle copies + one rectangle, server plan, keyboard move, SVG and PDF, layout at 1440 / 1100 / 375 px | 1 passed |
| 2026-12-15 23:2x | five-branch trial merge, `npm run check` | exit 0 — 28 files / 268 tests, contracts 13/13 |
| 2026-12-15 23:2x | five-branch trial merge, direct calls with all network access blocked | Dorota reads owned inspections and cut plans, refuses other users' records, sends nothing outside while `EXTERNAL_REQUESTS_ENABLED` is off, and returns an `extractStyle` proposal the Mirror reads |
| 2026-12-18 | five-branch trial merge with Cemre `46bfe9b`, `npm run check` | exit 0 — 28 files / 274 tests passed, 1 skipped, contracts 13/13 |
| 2026-12-18 | same, `PLAYWRIGHT_CHANNEL=msedge npm run test:e2e` + a local uncommitted Mirror → Fabric Lab spec | 10 passed, 1 failed (`/climate` signed out, see `TEAM_INTEGRATION_STATUS`); the Mirror pattern now reaches Fabric Lab whether or not the studio was open before |
| 2026-12-13 01:5x | `PLAYWRIGHT_CHANNEL=msedge npm run test:e2e` (installed Edge, no browser download) | 2 passed (Foundation specs) |
| 2026-12-13 20:2x | `npm run check` after detector aids | exit 0 — 8 files / 71 tests, build OK, contracts 3/3 |
| 2026-12-13 20:3x | local Loomtrace Playwright spec with shading 24 px + colour channels set in the UI | 1 passed |
| 2026-12-13 01:5x | local Loomtrace Playwright spec (uncommitted: `tests/e2e` is Berra's path; text in `docs/team/requests/caglar.md`) | 1 passed: register → upload synthetic PNG → draw ROI/reference → calibrate 2 px/mm → scan → approve all → save `E2E-ROLL-1` → score `1913.01, above-review-threshold` (4/4 points, 0.209 yd²) → reload shows the saved roll |

Live Atlas/provider smoke: not run (no access).

## OCR run (local, 2026-12-13)

Language data: `@tesseract.js-data/{tur,eng}/4.0.0_best_int` (Apache-2.0) from jsDelivr, SHA-256 tur `384ba0dc…8c04`, eng `45b4cb34…ff91`, served locally from `/tessdata` (untracked). Rendered test labels in the browser, `recognizeLabel` from `vision/ocr.js`:

- "ANA KUMAŞ: %60 PAMUK, %40 POLYESTER / ASTAR: %100 VİSKON / 30°C YIKAYINIZ": confidence 92 (lines 94/89/94), 1.8 s. Shell parsed as cotton 60 + polyester 40. Lining read as "4100 VİSKON" (OCR misread of "%100") → no lining row; the operator review step catches it.
- Same label photographed sideways: confidence 68, unreadable text. After rotate 270° + threshold 140 (`cropCanvas`): exact text, confidence 94.
- Cancel 50 ms after start: `AbortError: OCR cancelled.`

## K-T07 real-sample evaluation (FabricSpotDefect, 2026-12-13)

Data: Berra's `scripts/seed/prepare-forensics-fixtures.py` (range download ≤ 12 MB from the publisher, DOI 10.17632/6574nhzm8x.1, CC BY 4.0, Sumaya et al. 2024): the three smallest annotated photos of the original test split, 1 + 6 + 6 = 13 stain boxes. Annotation and image SHA-256 match Berra's `FORENSICS_TEST_MANIFEST.json`. Images are not committed.

Method: `detectDefects` at the app's analysis size (scale 0.954), minArea 10, operator ROI covering the garment and a 120 × 120 px intact reference chosen by viewing each photo; `evaluateDetections` greedy IoU matching.

| Photo | GT | z | Candidates | IoU ≥ 0.5 TP / precision / recall | IoU ≥ 0.1 TP / recall |
| --- | --- | --- | --- | --- | --- |
| WA0075 (1600 × 720) | 1 | 3 / 4 / 6 | 154 / 250 / 400 | 0 / 0 / 0 (all z) | 0 / 0 |
| WA0068 (720 × 1600) | 6 | 3 / 4 / 6 | 251 / 275 / 224 | 1 / 0.004 / 0.17 · 0 · 0 | 2 / 0.33 · 2 / 0.33 · 0 |
| WA0071 (720 × 1600) | 6 | 3 / 4 / 6 | 556 / 392 / 80 | 1 / 0.002 / 0.17 · 0 · 0 | 2 / 0.33 · 2 / 0.33 · 0 |

Detector aids added afterwards (same photos, ROI and references; totals over the 13 boxes):

| Setting (z, minArea 200) | Candidates | TP IoU ≥ 0.5 | TP IoU ≥ 0.1 |
| --- | --- | --- | --- |
| default, z 3 | 61 | 2 | 4 |
| default, z 4 | 68 | 0 | 4 |
| colour channels, z 4 | 69 | 2 | 7 |
| shading 24 px + colour, z 3 | 80 | 2 | 7 |
| shading 48 px, z 3 | 104 | 1 | 7 |

The aids raise loose-overlap recall from 4 to 7 of 13 at a similar candidate count, but strict matches stay at ≤ 2 and precision stays below 3 %. The full grid (radius 0/24/48 × colour × z 3/4/6 × minArea 10/200) was run; defaults were not changed to the best row, to avoid fitting three photos.

Result: **still fails on these photos.** They are hand-held garment photos with folds, shading, seams, buttons and background, not controlled flat captures, so folds and shading dominate the deviation map; the detector shows `REFERENCE_MISMATCH` in most runs, as designed. Faint stains are often below the fold contrast. Conclusion kept in the UI and docs: Loomtrace is an operator-assisted tool for controlled capture (flat fabric, even light, ruler); candidates are suggestions, and only operator-approved boxes are scored. No parameter was tuned to these three images (that would overfit 13 boxes). A fair K-T07 needs controlled photos or a larger labelled set.

## Browser scenario (built-in browser, local test API with in-memory DB)

Server: `tests/support/test-server.js` equivalent plus the TEST-ONLY profile fixture in the disposable database; client `npm run dev:client`. Synthetic generated images only.

1. Register/login test user → `/forensics`.
2. Upload generated 1200 × 900 PNG → calibrate (200 px / 100 mm, same plane) → scan: 2 candidates (dark spot, pale line) → approve.
3. Save (roll `SYNTH-ROLL-V7`) → score: `1529.08 per 100 yd², above-review-threshold (four-point-ignou-v1, threshold 40)`, 4 raw / 4 capped points, 0.262 yd².
4. Ghost Cut on server: 2/4 placed, full sheet 54.9 % used / 45.1 % waste, used length 400 mm 55.5 %, unplaced `Kol`, `Yaka`.
5. Reload page → open saved inspection: same result and table restored from the API.
6. PDF on this branch: explicit "font not installed" error. PDF on the trial merge: 2 pages, Noto Sans embedded, page numbers.
7. Trial merge, Discovery dialog: Chromatic → `#354C41 60 %`, `#BDA16E 30 %`, `#681F35 10 %` (kmeans-lab-d65-v1, 2 iterations); SVG upload rejected; Mirror measurements shown (mean `#63614D`, σ(Y′) 44.5, edges 2.0 %).
8. Label Decoder (typed TR text): shell 70 + 20 → `partial` + `UNMAPPED` (poliester not in library synonyms) → operator maps polyester, corrects 20 → 30, confirms rows and review → `complete` → `/fabric` received `{kind:'label', payload:{version:1, reviewed:true, composition:[cotton 70, polyester 30]}}`.
9. 375 px mobile: no horizontal page overflow; wide tables scroll inside their container.

Not covered: OCR on photographed real labels, keyboard-only walkthrough of every control (Ghost Cut arrow/R keys tested earlier).

## Reconciliations with the spec

- Detector: spec suggests local mean/std per window; the approved Rev.04 design compares each pixel with an operator-chosen sound reference using a robust z (median/MAD) over luma, local 3 × 3 std and gradient. Equivalent role (deviation score, threshold, morphology, components); kept and documented.
- Image limits: spec proposal 10 MiB / 16 MP adopted (was 12 MB / 30 MP). Analysis bound 1 048 576 px (≈ 1024²) instead of a 2048 long edge, to keep worker time low.
- Persistence: the Foundation `Inspection`/`CutPlan` contracts are the approved store; no DesignRecord duplication. Detector parameters, edit revision, polygons and quantities were requested from Berra, who added them as optional fields; this module detects them in the shared schema, so it works before and after that merge.
- Grade: the profile has a review threshold only, so no A/B bands are produced.
- Precision/recall: synthetic evaluation plus three real photos (K-T07, weak result). No accuracy claim on real fabric.
- Ghost Cut planning time (Node, local): 24–50 polygon copies with 10–30 defects took under 0.2 s; the heaviest accepted input stopped with `PLAN_TOO_COMPLEX` in about 0.4 s.
- Found while checking the rendered pages: the sticky photo covered the full-width panels below it, and the PDF font has no "→" or "≤" glyph. Both fixed.

## Data and DB scope

- Reads: `sourceManifests` (projection `inspectionProfile`, ≤ 5 docs) in production; own `inspections`, `cutplans`, `forensicsrolllocks`.
- Writes: only own inspection/cut-plan documents and roll locks. Tests and browser runs used disposable in-memory databases.
- Images and label text are never sent to the server.

## Missing access (names only) and owner actions

- `MONGODB_URI` (Berra/Atlas owner): needed only for a live read of `sourceManifests`.
- Gemini: a free-tier key in the server environment (deployment owner) for one live Mirror check.

## Git

- Base: `dev/integration` `e87cb51c91c4a6dee922d55b48842d05bc49ce9d`.
- Branch `feat/caglar-forensics-vision` pushed to `origin` on 2026-12-12 (UTC) with head `51d3016` before this note; this note is the following commit. No force push; no other branch touched.
- PR: https://github.com/berramiynat-debug/Waldorf/pull/2 (base `dev/integration`), opened with the GitHub CLI in WSL; GitHub CI passed for `6eb792f` (run 49035329878) and `d1a1c59` (run 49035880814): ownership, audit, check, E2E. `9a09a3a` passed too (run 49140009714). Later commits: see the PR checks.
- Merge order unchanged: Berra Foundation → Berra Platform → Cemre → Çağlar → Deniz → Berkan → Berra final.
