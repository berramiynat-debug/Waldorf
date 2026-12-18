# Requests from Çağlar

Updated 2026-12-18 against Berra `4f98027`, Cemre `46bfe9b`, Deniz `fb992a8` and Berkan `ccdf455`.

## To Berra (platform / Foundation)

Delivered on `feat/berra-platform` and checked in a trial merge, thank you: OCR language data (same SHA-256), Noto Sans, optional contract fields, Passport references, the Loomtrace E2E spec and the ownership rule for the three spec documents.

1. **Merge first.** My branch works with both contracts, but scan settings, quantities and outlines appear only after yours is merged.
2. **Documents.** The ownership rule on `dev/integration` still refuses `docs/CAGLAR_COMPLETION_REPORT.md`, `docs/handoffs/CAGLAR.md` and `docs/traceability/CAGLAR.md`. I will add them right after your merge. Until then the content is in `docs/evidence/caglar.md`, `docs/api/forensics.md` and `docs/course/caglar.md`.
3. **Room title.** `/forensics` now has the H1 `Forensics`, so your room test passes in the trial merge.
4. **Live profile.** A read of `sourceManifests.inspectionProfile` from Atlas is still untested; your application login was refused with code 8000.
5. **Climate route check.** `tests/e2e/foundation.spec.js` opens `/climate` signed out, but Berkan's page requires sign-in, so the check fails in the five-branch trial merge. Please agree with Berkan whether the test or the page changes.

## Done by teammates (checked in the five-branch trial merge)

- **Cemre** (`46bfe9b`): a Mirror pattern now reaches Fabric Lab even if the studio was opened before; stored drafts are validated.
- **Deniz** (`fb992a8`): Dorota accepts the Mirror request and returns `extractStyle`; it reads owned inspections and cut plans through `server/src/modules/forensics/services/inspections.js`; AI calls go through the Platform gateway only.

## Open data need

A fair K-T07 needs labelled photos taken flat, in even light and with a ruler. The three FabricSpotDefect photos are hand-held garment shots (evidence file).
