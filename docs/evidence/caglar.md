# Çağlar completion report — Forensics, Vision & Textile Quality

## 2026-12-20 — I06 cross-tab scoring review of `e2ae260`

Cemre reported a stale photo association. In two Chrome tabs signed in as the same test owner, A saved a calibrated synthetic 800 × 600 weave at revision 0. B opened it, changed the roll ID and saved revision 1. A then clicked **Score on server** without reopening. Before the fix, the request returned 200, stored a score on revision 1 and associated A's original digest with revision 1.

After the fix the same browser scenario returned 409 `CONFLICT`. A GET showed a null result, and A's stored digest and version stayed unchanged. A reopened revision 1 from the refreshed list and got 200 on a fresh score. Selecting A's old file then blocked photo export. The previous original-file, same-size replacement and photo-free PDF browser checks also passed. These runs used local Chrome, a disposable MongoDB replica set, a fixture profile and no external requests.

| Node 22.22.0 check | Result |
| --- | --- |
| `node node_modules/vitest/vitest.mjs run server/src/modules/forensics/tests/inspections.test.js client/src/features/forensics/tests/boundaries.test.js` | Before: 3 failed, 27 passed, 2 skipped. After: 30 passed, 2 skipped. |
| `npm run check` on the feature branch, base `e87cb51` | Lint and build passed, 158 tests passed, 2 skipped (detector and quantity require Platform contracts), 3 contract tests passed |
| `npm run check` in the local five-branch integration copy | Lint and build passed, 351 tests passed, 1 skipped, 13 contract tests passed |

Older API callers that omit both version fields still score the latest record. The updated Loomtrace client always sends the saved timestamp. Human re-review is pending.

## 2026-12-20 follow-up to 8fb894c — photo verification, review pending

The review request to Cemre was made on PR #2 at `8fb894c`. This follow-up also needs human review. The base at the time of testing was `e87cb51`. The other four feature heads were unchanged.

**I06 source photo regression.** In isolated Chrome, create a synthetic 800 × 600 weave, approve a hole, save, score, reload and open the original. Then substitute an unrelated solid blue PNG of the same size. Before the fix, the second PDF kept the inspection ID, approved candidate and 1720.43 points per 100 yd² but replaced the source digest and evidence. The UI regression failed. A separate unit test reached font loading instead of rejecting the mismatch (16 passed, 1 failed).

After the fix the original file restored the review. A substituted file disabled scoring and PDF export. Choosing **Continue without photo** allowed a report without evidence. Clearing the tab association and reopening also prevented unverified evidence. Text extraction from the three local PDFs confirmed the same test score and candidate, with the source digest present only on the verified report. Changing a region still requires a scan. See [the API notes](../api/forensics.md#local-photo-verification-on-reopen) for session limits.

**I02 photographed label — partial.** [Cryptic clothing label](https://commons.wikimedia.org/wiki/File:Cryptic_clothing_label.jpg) by 邰秉宥 (Wm Jas), [CC BY-SA 2.0](https://creativecommons.org/licenses/by-sa/2.0/), was tested locally in Chrome. The original file was kept outside Git. The app downscaled it and used monochrome OCR. Both local language files returned HTTP 200. The full image (mean confidence 37%) and a manual preview crop at x=350, y=222, w=282, h=82 (52%) both failed to read the 100% cotton composition exactly. The signed-out trial did not reach import. In the signed-in flow manual correction to the visible composition, row confirmation and final review produced 100% cotton in Fabric Lab. Transfer stayed disabled until both confirmations. This is manual recovery on one English photo. A photographed Turkish label and controlled textile captures remain unverified.

| Local Node 22.22.0 checks | Result |
| --- | --- |
| `node node_modules/vitest/vitest.mjs run client/src/features/forensics/tests/boundaries.test.js` | 19 passed |
| `node node_modules/vitest/vitest.mjs run client/src/features/forensics client/src/features/vision server/src/modules/forensics` | 152 passed, 2 skipped |
| `node node_modules/eslint/bin/eslint.js client/src/features/forensics` | Passed |
| Five-branch isolated copy, `npm run check` | Lint and build passed, 348 tests passed, 1 skipped, 13 contract tests passed |
| Five-branch copy, `PLAYWRIGHT_CHANNEL=chrome` and `node node_modules/@playwright/test/cli.js test tests/e2e/loomtrace.spec.js` with a separate output directory | One passed, including design passport download. Windows teardown stalled after the test. Stopping the two temporary servers produced a Vite shutdown error and Playwright exited 0. |

All database runs used local test replica sets. The combined check does not include the full browser suite. No new production, live Gemini, controlled capture or full release acceptance is claimed.

## 2026-12-20 Photo mode evaluation and reopen fix — PARTIAL

Pushed to feat/caglar-forensics-vision (PR #2) on top of ec526db, together with the 2026-12-18 local review changes below. No human approval is implied. No production DB, paid API or photo upload was used. Node 22.22.0, isolated MongoDB 8.0.12 test replica sets.

Photo mode (`loomtrace-local-v2`, see docs/api/forensics.md) is opt-in. The reference mode stays the default, and this work does not change its detections. The operator still approves every box.

Data, both CC BY 4.0: [FabriD v1](https://data.mendeley.com/datasets/vncdwps24r/1) (Tahmina Islam, Sabbir Ahmed, Ismam Ahmed, Nishat Mahzabin) and [BDFD9 v3](https://data.mendeley.com/datasets/z49cc7zvfc/3) (Prious Chandra Nath, Farhin Zahra, Aminul Islam, MD. Meraz Ahasan Shah, M. Saef Ullah Miah, M. Mostafizur Rahman). Both archive SHA-256 values match the published ones. The full BDFD9 archive (770 948 880 bytes) passes a ZIP CRC test, and all 142 test images and label counts match it.

Protocol: Chrome decode at most 1024 px, default ROI (5 %, 90 %) and reference (8 %, 15 %), z = 3, minimum area 10, one-to-one class-agnostic IoU ≥ 0.5 matching, all boxes. Settings were chosen on 120 FabriD train images taken in SHA-256 path order, excluding shots within ±10 s of any test shot. No image hash overlaps between calibration and test. Test images were not used for tuning. Zero decode errors.

| Set (TP/FP/FN) | Reference mode | Photo mode + colour |
| --- | --- | --- |
| Calibration, 120 FabriD train | 23/20 563/103 | 33/316/93 |
| FabriD test, 358 | 21/60 908/372 | 53/850/340 |
| BDFD9 test, 142 | 12/51 393/150 | 10/82/152 |
| Test total, 500 | 33/112 301/522 | 63/932/492 |
| Earlier FabricSpotDefect, 3 | 1/397/12 | 0/19/13 |

On the 500 test images, precision is 0.029 % → 6.33 %, recall 5.95 % → 11.35 % and F1 0.058 % → 8.13 %. Detector p50/p95 is 35.1/123.3 → 32.8/120.4 ms. Peak Node process RSS is 126.4 → 86.9 MiB, which is not browser memory.

Regressions and false alarms: BDFD9 TP fell from 12 to 10 (class 4: 3 → 0) and the three earlier images fell from 1 to 0. FabriD class 2 fell from 3 to 2. Of 88 FabriD test images with empty labels, 40 still raise at least one alarm (87 before), and an empty label does not prove the fabric is sound. Broad oil stains, faint lines, repeated needle holes and folds remain weak. One reason is that the region rule needs an RMS z of 2 × threshold or a peak of 6 × threshold. This is not final or industrial accuracy.

The UI fix was shown first with failing checks and then fixed. Before the fix, opening a saved inspection and loading its original photo hid the quality report and disabled scoring until a re-scan. The re-scan reset every detector box to pending, and the stored scan settings were not restored. `Loomtrace.jsx` now tracks whether the candidates belong to the current regions. `restoreDetectorSettings` restores the stored settings, and changing a region still requires a scan. The new support test first failed with `restoreDetectorSettings is not a function`. The browser flow failed on "report and scoring stay available" and "stored scan settings restored". Both pass after the fix, and the reopened PDF keeps the approved hole and the photo SHA-256. The detector source changed only in a comment, and the rerun gives identical per-image predictions on all four sets.

| Command (Node 22.22.0) | Observed |
| --- | --- |
| `node node_modules/vitest/vitest.mjs run client/src/features/forensics client/src/features/vision server/src/modules/forensics` | 149 passed, 2 skipped, in this repo and in the isolated foundation copy |
| ESLint on the owned paths, `git diff --check` | Clean |
| Combined clone `npm run check` | Lint and build passed, 345 passed, 1 skipped, 13 contracts passed |
| Combined clone local Chrome flow with the reopen steps | All steps passed, including the worker cancel, transparent rejection, score, Ghost Cut, PDF/SVG and 375 px width |

Next: improve faint, broad and small defects with a fresh calibration split and a new, unused blind split (for example BDFD9 train/valid), without tuning on the 500 test images. Controlled real capture remains BLOCKED until the labelled photos are supplied.

## 2026-12-18 local review after ec526db — PARTIAL

This section supersedes the earlier run summaries below for the local working copy. No publication or human approval is implied. The base remains e87cb51. In a separate clone the binary diffs against that base were applied in order 4f98027, 46bfe9b, ec526db, fb992a8, ccdf455, followed by the local owner changes. No production DB was used.

| Command or scenario | Observed |
| --- | --- |
| Node 22.24.0, npm 10.9.11, `npm ci`, `npm audit --audit-level=high`, `npm run lint`, `npm test`, `npm run build`, `npm run test:contracts`, `npm run check` | All exited 0, audit reported zero vulnerabilities. Initial combined run 330 passed, 1 skipped and 13 contracts passed. |
| Node 22.22.0 (.nvmrc), `npm run check` on final code | Foundation 146 passed, 2 Platform-only cases skipped, 3 contracts passed. Combined 339 passed, 1 absent-Platform Climate case skipped, 13 contracts passed. Both builds and lint passed. Local MongoDB 8.0.12 test replica sets. |
| `node node_modules/vitest/vitest.mjs run client/src/features/vision client/src/features/forensics server/src/modules/forensics` | Initial regression set 32 failed and 103 passed. Later separate failures included orphaned plan creation (201 with deletion 204), malformed OCR and a blank ROI. Final expanded combined suite 145 passed. |
| `npm run test:e2e` (Chrome) | 8 passed including Loomtrace and Passport. 1 failure in foundation.spec.js for guest Climate, redirected to Sign in. |
| `npx playwright test -c client/src/features/<module>/tests/playwright.config.js` | material 4/4, scent-ai 2/2, climate 3/4. Climate line 49 expects pending Platform even when integrated. Windows server teardown required local cleanup after tests. |

Scoring uses four machine epsilons relative to each profile limit, integer strip boundary and review threshold. The 79 px / 76.2 mm API case changed from 80 to 40 points per 100 yd². The 117 px stain and 13 px hole at 65 px / 127 mm score 3 and 2. The PDF rechecks the stored result. Optional revision checks protect stale editors when the contract exposes revision. Legacy requests without it only get protection against racing writes during the server operation. The plan insert, delete and edit paths share roll locks.

The 300 × 300 alternating red/blue result is exactly 50/50. Maximum observed absolute error among the specified periodic synthetic cases was 0.15 percentage points (5 colours). The test budget is 1 percentage point, about three times the worst-case standard error for 25,000 independent pair draws. It is a regression tolerance, not a guarantee for arbitrary crops. A 4000 × 4000 eight-colour case used 50,000 samples and took 16.49 ms for extraction in one local run.

Local Chrome, disposable records and synthetic images: both same-origin OCR language requests returned 200. Turkish shell and English lining read correctly. Manual correction, stale OCR cancellation, palette/label transfer and Mirror transfer with an injected runner passed. 429/503 manual editing worked. No design was saved during these transfers. The runner saw two image-bearing turns per successful proposal. Live Gemini and photographed labels remain BLOCKED. The generated two-page quality report contained Turkish operator text, one 21 mm hole, 2 points, 1720.43 per 100 yd² and one placed piece. SVG, keyboard, drag, reload and 375 px width were checked.

### K-T07 independent rerun

Same licensed test split and attribution as below, all three file hashes checked. No calibration on these images. Chrome decode at 1024 px long side, default ROI (5%, 5%, 90%, 90%) and reference (8%, 8%, 15%, 15%), z=3, minArea=10, IoU ≥0.5. This protocol differs from the earlier manual reference. WA0075, WA0068, WA0071 gave TP/FP/FN of 0/4/1, 1/245/5 and 0/148/6. Pooled precision 0.00251, recall 0.07692, F1 0.00487. Matched IoU 0.611. Detector time 260/82/50 ms and process RSS changes +14.04/+8.86/+5.30 MiB, single Node runs excluding decode, not peak memory. With radius 16 and chroma enabled the totals were 0/433/13. No default change. Controlled real capture remains BLOCKED. Transparent feature windows, flat references and blank ROIs now fail explicitly. Real-world accuracy remains poor.

## Earlier evidence and outstanding gates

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
