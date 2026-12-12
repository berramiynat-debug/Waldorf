# Evidence — Çağlar (Forensics, Vision)

Branch `feat/caglar-forensics-vision`, based on `dev/integration` e87cb51. Date 2026-12-13. Windows 11, Node 24 (engine warning; repo targets 22).

## Commands and results

| Command | Result |
| --- | --- |
| `npx vitest run server/src/modules/forensics` | 3 files, 26 tests passed (scoring, cutting, inspections API on a mongodb-memory-server replica set) |
| `npx vitest run client/src/features` | 3 files, 17 tests passed (detector, client/server parity, vision) |
| `npm run check` | exit 0 — lint clean, 7 files / 46 tests, build OK, contracts 3 tests |
| Local trial merge `feat/berra-platform` → `feat/cemre-material` → this branch, then `npm run check` | exit 0 — 13 files / 80 tests, build OK, contracts 6 tests. Not pushed. |

## Acceptance tests

| ID | Evidence |
| --- | --- |
| K-T01 detection | `detect.test.js`: synthetic fixture with two known boxes → TP 2, FP 0, FN 0, mean IoU > 0.6; threshold and minimum area change the result; boxes returned in original-image coordinates after downscaling; flat reference rejected |
| K-T02 calibration | `scoring.test.js`: pixel/mm from ruler, perspective check with a second ruler (> 3 % difference → refused) |
| K-T03 scoring | `scoring.test.js` + `parity.test.js`: point bands, hole rule, strip cap 4, score per 100 yd², grades; browser copy equals server output |
| K-T04 review / persistence | `inspections.test.js`: owner isolation, no image fields stored, score refused while review incomplete, PATCH clears result, 409 on overlapping segment |
| K-T05 partial segment | `inspections.test.js`: ROI shorter than declared segment → 422 `PARTIAL_SEGMENT`, no score |
| K-T06 Ghost Cut | `cutting.test.js`: no overlap, defect clearance respected, grain/rotation rules, deterministic order, unplaced list, utilization; server recompute in `POST /cut-plans` |
| K-T07 precision/recall | `lib/evaluate.js` (IoU ≥ 0.5 one-to-one matching) verified on synthetic data only. **BLOCKED** for real samples, see below |
| G-T05 label vectors | `vision.test.js`: Turkish prefix %, English suffix %, decimal comma, dotted capitals, lining/filling sections, 99 % invalid, review flag required |

## Browser check (built-in browser, `tests/support/test-server.js` + `npm run dev:client`)

- Registered a disposable test user on the local test server.
- Loomtrace with a generated 1200 × 900 synthetic fabric: scan found the dark spot and the pale line (2 candidates). Approved both, roll `SYNTH-ROLL-Ç01`, used calibrated ROI → saved → server score `1529.08 per 100 yd², reject` on 0.262 yd² (4 capped points). Quality table shows strip rowspan and server totals in the footer.
- PDF built in the page: 2 pages, Noto Sans embedded (only after Berra's font is merged).
- Ghost Cut on server: 2/4 pieces placed, 54.9 % utilization, `Kol` and `Yaka` unplaced; keyboard moves into a defect are refused, valid moves mark the plan as locally adjusted.
- Heatmap tinted normal texture; fixed by starting the overlay above z = 2.
- Label Decoder: Turkish text with 39 % corrected to 40 %, unknown `poliester` mapped manually, review ticked → `/fabric` received `{ kind: 'label', version 1, reviewed, cotton 60 / polyester 40 }` and Fabric Lab imported it.
- Chromatic Extraction: three-colour swatch → `#354C41 60 %`, `#BDA16E 30 %`, `#681F35 10 %`.
- Mirror: consent required; test server answered `FEATURE_UNAVAILABLE`, panel switched to manual mode.

## BLOCKED / open

- **OCR language data**: `tur.traineddata` / `eng.traineddata` are not in `client/public/tessdata` (Berra-owned path) and downloading them needs permission. Typed text works.
- **Real-sample precision/recall (K-T07)**: needs the FabricSpotDefect (CC BY 4.0) subset from Berra's manifest; download not yet permitted. No real-data accuracy is claimed.
- **Live Dorota smoke** for The Mirror: needs Deniz's deployed `extractStyle` proposal and a key; only error/manual paths were exercised.
- **PDF font** `/fonts/NotoSans-Regular.ttf` exists only on `feat/berra-platform`; without it the report falls back to Helvetica and Turkish characters may be lost.
- Browser check covered desktop width only; 360 px layout was not inspected.
