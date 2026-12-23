# Traceability — Çağlar (SE 3355)

Spec §5 `docs/traceability/CAGLAR.md`; kept here because CI ownership allows only my paths.

Course slides and the rubric file are **not present locally** (only the Rev.04 plan and the WALDORF 6.0 proposal), so slide-by-slide mapping is a missing verification artifact. The table maps the rubric items named in the master spec §9 and the Rev.04 plan to real files and tests.

| Requirement / topic | Where (file) | Evidence |
| --- | --- | --- |
| React components, props, state, hooks | `client/src/features/forensics/Loomtrace.jsx`, `GhostCut.jsx`, `QualityTable.jsx`, `useScan.js`; `vision/*Panel.jsx`, `ImagePicker.jsx` (`useCroppedImage`) | browser scenario in `docs/evidence/caglar.md` |
| Routing, lazy loading | `forensics/routes.jsx` (lazy `/forensics`); vision panels lazily mounted by Discovery | build output, browser run |
| Forms and validation | numeric/range inputs, labelled fields, disabled states (`Loomtrace.jsx`, `LabelDecoderPanel.jsx`); server Zod + geometry rules (`services/inspections.js`) | `inspections.test.js` 400/422 cases |
| Events, DOM, pointer and keyboard | canvas pointer drawing (`ImageStage.jsx`, `ImagePicker.jsx`), SVG drag + arrow keys/R (`GhostCut.jsx`) | browser run (manual moves refused inside clearance) |
| HTML tables (`rowspan`, `colspan`, `thead/tbody/tfoot`, `caption`) | `QualityTable.jsx`, label review tables | browser run, mobile 375 px |
| Canvas / image processing | `ImageStage.jsx`, `lib/detect.js`, `vision/image.js`, `measure.js`, `palette.js` | `detect.test.js`, `intake.test.js` |
| SVG | Ghost Cut layout + SVG download (`GhostCut.jsx`, `lib/report.js` `cutPlanSvg`) | browser run |
| Web Worker, transferable buffers, abort | `lib/detect.worker.js`, `lib/scan.js` | cancellation test |
| Async fetch / JSON / REST | `api()` calls in `Loomtrace.jsx`, `GhostCut.jsx`; `/inspections`, `/cut-plans`, `/inspection-profiles` | `inspections.test.js` |
| Express routes / middleware / services / models | `server/src/modules/forensics/index.js`, `services/*.js`, `models/inspection.js`; `requireAuth`, `capped(30)` | 31 server tests |
| MongoDB CRUD, ownership, transactions | owner-scoped CRUD, per-roll lock transaction, optimistic score update | `inspections.test.js` (replica set) |
| Auth / authorization | `requireAuth`, owner filters, 404 for other users | `inspections.test.js` |
| Error handling (JSON errors, status codes) | `ApiError` codes 400/401/404/409/422/429 | tests and docs |
| Environment variables | `VITE_TESSDATA_URL` (optional); no secrets in the module | `docs/api/vision.md` |
| Responsive / accessible UI | `forensics.css`, `vision.css`; labels, `aria-live`, focusable SVG pieces | 375 px check |
| PDF generation | `lib/report.js` (jsPDF, Unicode font, page numbers) | trial-merge browser run |
| OCR | `vision/ocr.js` (Tesseract.js, local worker) | local run passed with downloaded `tur`+`eng` data (evidence file); data files are on `feat/berra-platform` |
| Testing | Vitest unit/API (`*.test.js`), parity test client ↔ server, Playwright flow | `npm run check`, `npm run test:e2e` (Edge) |

Team-level items (five-person approval, full slide coverage) remain pending and are not claimed here.

## Additional evidence, 2026-12-18

- Floating-point boundaries, yard assignment, report integrity and the Ghost Cut work budget are exercised in `client/src/features/forensics/tests/boundaries.test.js`.
- `vision/tests/periodic.test.js` checks stratified sampling, alpha and proportions. `vision.test.js` covers bilingual source spans, exact totals and incomplete OCR. `ocr.test.js` covers cancellation during startup and worker shutdown.
- `server/src/modules/forensics/tests/inspections.test.js` reproduces two editors saving revision zero and concurrent deletion versus cut-plan creation on a disposable replica set. See the [run record](../evidence/caglar.md).
