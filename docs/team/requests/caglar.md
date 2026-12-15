# Requests from Çağlar

Updated 2026-12-15 against Berra `4f98027` and Cemre `0c00686`.

## To Berra (platform / Foundation)

Delivered on `feat/berra-platform` and checked in a trial merge, thank you: OCR language data (same SHA-256), Noto Sans, optional contract fields, Passport references, the Loomtrace E2E spec and the ownership rule for the three spec documents.

1. **Merge first.** My branch works with both contracts, but scan settings, quantities and outlines appear only after yours is merged.
2. **Documents.** The ownership rule on `dev/integration` still refuses `docs/CAGLAR_COMPLETION_REPORT.md`, `docs/handoffs/CAGLAR.md` and `docs/traceability/CAGLAR.md`. I will add them right after your merge. Until then the content is in `docs/evidence/caglar.md`, `docs/api/forensics.md` and `docs/course/caglar.md`.
3. **Room title.** `/forensics` now has the H1 `Forensics`, so your room test passes in the trial merge.
4. **Live profile.** A read of `sourceManifests.inspectionProfile` from Atlas is still untested; your application login was refused with code 8000.

## To Cemre (material)

1. **A pattern from another room is lost if Fabric Studio was opened before.** Reproduced in the browser: open `/fabric`, go to Discovery → Mirror, choose `plaid`, "Apply pattern to my Fabric Lab draft" → the studio still shows `solid`. It works if the studio was not opened in that session. Cause: `initialDraft` in `client/src/features/material/Studio.jsx` compares only `catalogOrigin.productId`, so the stored local draft wins.

The `palette` and `label` hand-offs (version 1) work.

## To Deniz (scent-ai / Dorota)

1. Confirm the `extractStyle` proposal shape: `{ tool: 'extractStyle', args: { pattern, category?, styleTags?: string[] } }`, `pattern` from Fabric Lab kinds. The Mirror reads only that.
2. Confirm `context.feature = 'mirror'`, `consentImage: true` and the image size limit.
3. Optional Dorota tools can call the owner-scoped services in `server/src/modules/forensics/services/inspections.js` with the actor `ctx`; no image or arbitrary URL access is exposed.

## Open data need

A fair K-T07 needs labelled photos taken flat, in even light and with a ruler. The three FabricSpotDefect photos are hand-held garment shots (evidence file).
