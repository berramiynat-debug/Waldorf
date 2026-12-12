# Requests from Çağlar

## To Berra (platform / Foundation)

1. **Doc paths.** The member spec asks for `docs/CAGLAR_COMPLETION_REPORT.md`, `docs/handoffs/CAGLAR.md` and `docs/traceability/CAGLAR.md`, but `scripts/check-ownership.js` allows only `docs/api/{forensics,vision}.md`, `docs/evidence/caglar.md`, `docs/course/caglar.md` and this file. The content lives in `docs/evidence/caglar.md` (report), `docs/api/forensics.md` (handoff) and `docs/course/caglar.md` (traceability). Please either allow the three spec paths for `feat/caglar-forensics-vision` or copy/link them in the final integration.
2. **OCR language data.** Add `client/public/tessdata/tur.traineddata` and `eng.traineddata` (Tesseract 4 fast models, Apache-2.0) or set `VITE_TESSDATA_URL`; allow that origin in CSP `connect-src` if external.
3. **PDF font.** Keep `/fonts/NotoSans-Regular.ttf` when `feat/berra-platform` is merged; without it the Loomtrace PDF is refused with a clear message.
4. **Contract proposal (forensics.js, backwards-compatible, optional fields):**
   - `InspectionInput.detector?: { algorithmVersion, threshold, minArea, analysisScale }` and `Inspection.revision` — to store detector parameters and manual-edit revisions (spec V3/V4).
   - `CutPlanInput.pieces[].quantity?` and `polygonMm?: [[x, y], …]` — for quantities and polygon pieces (spec V5). Until then Ghost Cut handles rectangles, one entry per piece.
   - `PaletteResult` / label hand-off already use Cemre's version 1 payload; no change needed.
5. **Passport / Wardrobe link.** Your Passport labels inspection and cutting results "unavailable pending owner contracts". The read services are ready: `getInspection(id, ctx)` and `getCutPlan(id, ctx)` in `server/src/modules/forensics/services/inspections.js` (owner-scoped DTOs). A `references: [{ kind: 'inspection' | 'cutPlan', id }]` field on designs would let Passport show them.
6. **Data.** Approval needed to download the FabricSpotDefect test subset from your manifest for real precision/recall (K-T07).

## To Deniz (scent-ai / Dorota)

1. Confirm the `extractStyle` proposal shape: `{ tool: 'extractStyle', args: { pattern, category?, styleTags?: string[] } }`, `pattern` from Fabric Lab kinds. The Mirror reads only that.
2. Confirm `context.feature = 'mirror'`, `consentImage: true` and the image size limit.
3. Optional Dorota tools can call the owner-scoped services above with the actor `ctx`; no image or arbitrary URL access is exposed.

## To Cemre (material)

Nothing blocking. Vision panels use your `materialHandoff` version 1 payloads (`palette`, `label`) and `setDraft('fabric', …)` for the Mirror pattern; verified in the local trial merge.
