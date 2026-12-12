# Requests from Çağlar

## To Berra (platform / Foundation)

1. **Doc paths.** The member spec asks for `docs/CAGLAR_COMPLETION_REPORT.md`, `docs/handoffs/CAGLAR.md` and `docs/traceability/CAGLAR.md`, but `scripts/check-ownership.js` allows only `docs/api/{forensics,vision}.md`, `docs/evidence/caglar.md`, `docs/course/caglar.md` and this file. The content lives in `docs/evidence/caglar.md` (report), `docs/api/forensics.md` (handoff) and `docs/course/caglar.md` (traceability). Please either allow the three spec paths for `feat/caglar-forensics-vision` or copy/link them in the final integration.
2. **OCR language data.** Add to `client/public/tessdata/` (served same-origin, no CSP change): `tur.traineddata.gz` and `eng.traineddata.gz` from `https://cdn.jsdelivr.net/npm/@tesseract.js-data/{tur,eng}/4.0.0_best_int/` (Apache-2.0). Verified SHA-256: tur `384ba0dc28040451b7818d7d60e0a88df0d3003fa5a01d713a468779bc3d8c04` (2 141 291 B), eng `45b4cb346724ac1774f1c36f42f182b887bcdb28ebe63e6fff90ac41f3fcff91` (2 952 873 B). With them, local OCR read a Turkish test label at confidence 92 (evidence file).
3. **PDF font.** Keep `/fonts/NotoSans-Regular.ttf` when `feat/berra-platform` is merged; without it the Loomtrace PDF is refused with a clear message.
4. **Contract proposal (forensics.js, backwards-compatible, optional fields):**
   - `InspectionInput.detector?: { algorithmVersion, threshold, minArea, analysisScale }` and `Inspection.revision` — to store detector parameters and manual-edit revisions (spec V3/V4).
   - `CutPlanInput.pieces[].quantity?` and `polygonMm?: [[x, y], …]` — for quantities and polygon pieces (spec V5). Until then Ghost Cut handles rectangles, one entry per piece.
   - `PaletteResult` / label hand-off already use Cemre's version 1 payload; no change needed.

   Proposed Zod (packages/contracts/src/forensics.js), all optional so current clients stay valid:

   ```js
   const Detector = z.object({ algorithmVersion: z.string().max(40), threshold: z.number().min(1).max(10),
     minArea: z.number().int().min(1).max(10000), analysisScale: z.number().positive().max(1) }).strict()
   // InspectionInput: detector: Detector.optional()      Inspection: revision: z.number().int().min(0)
   // CutPlanInput.pieces[]: quantity: z.number().int().min(1).max(50).optional(),
   //   polygonMm: z.array(z.tuple([z.number(), z.number()])).min(3).max(64).optional()
   ```
7. **E2E spec.** `tests/e2e` is yours. A passing Loomtrace flow spec (register → upload synthetic PNG → ROI/reference → calibrate → scan → approve → save → score → reload) is ready; it needs the test server to insert the TEST-ONLY `inspectionProfile` fixture (`server/src/modules/forensics/tests/profile.fixture.js`) into `sourceManifests`. I can send the file for you to add.
5. **Passport / Wardrobe link.** Your Passport labels inspection and cutting results "unavailable pending owner contracts". The read services are ready: `getInspection(id, ctx)` and `getCutPlan(id, ctx)` in `server/src/modules/forensics/services/inspections.js` (owner-scoped DTOs). A `references: [{ kind: 'inspection' | 'cutPlan', id }]` field on designs would let Passport show them.
6. **Data.** Done locally with your script (3 photos, hashes match your manifest). Result is weak on hand-held garment photos (evidence file, K-T07); a controlled-capture labelled set would be needed for a fair evaluation.

## To Deniz (scent-ai / Dorota)

1. Confirm the `extractStyle` proposal shape: `{ tool: 'extractStyle', args: { pattern, category?, styleTags?: string[] } }`, `pattern` from Fabric Lab kinds. The Mirror reads only that.
2. Confirm `context.feature = 'mirror'`, `consentImage: true` and the image size limit.
3. Optional Dorota tools can call the owner-scoped services above with the actor `ctx`; no image or arbitrary URL access is exposed.

## To Cemre (material)

Nothing blocking. Vision panels use your `materialHandoff` version 1 payloads (`palette`, `label`) and `setDraft('fabric', …)` for the Mirror pattern; verified in the local trial merge.
