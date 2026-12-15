# Requests & Coordination Notes from Deniz (`feat/deniz-scent-ai`)

## To Berra (Platform & Release Integration)

1. **Doc path reconciliation (`scripts/check-ownership.js`):**
   - `WALDORF_DENIZ_Technical_Spec.md` §5 references `docs/DENIZ_COMPLETION_REPORT.md`, `docs/handoffs/DENIZ.md`, and `docs/traceability/DENIZ.md`.
   - To respect `scripts/check-ownership.js` on `feat/deniz-scent-ai`, those deliverables live in `docs/evidence/deniz.md` (completion report), `docs/api/scent-ai.md` (API/handoff), and `docs/course/deniz.md` (traceability). During `feat/berra-release`, please link or mirror them if needed for submission.

2. **Seamless delegation to `feat/berra-platform` adapters:**
   - `server/src/modules/scent-ai/services/catalog.js` dynamically imports `../../../services/data/fragrance.js` when present and delegates `readNotes`, `readPerfumes`, `readPerfume`, and `readPermittedCatalogue` while preserving extended filters (`house`, `noteId`) and `null` vs `[]` layer semantics.
   - `server/src/modules/scent-ai/services/ai-gateway.js` dynamically imports `../../../services/data/ai.js` (`runAI`) when present and shares the exact `providerUsage`, `aiRuns`, and `aiCache` collection schemas from `services/data/models.js`.
   - `server/src/modules/scent-ai/services/signature.js` reads `kind: 'fragrance'` records from the `designs` collection (`ownerId` supporting both string and ObjectId representations). No duplicate Mongoose models were registered, preventing `OverwriteModelError` on merge.

3. **Zero-cost live Gemini smoke checklist:**
   - After `feat/berra-platform` merges and billing-disabled free-tier credentials (`GEMINI_API_KEY`, `GEMINI_MODEL`, `GEMINI_FREE_TIER_MODEL`) are verified in Render/server env, a single bounded live smoke call can be run against `POST /api/v1/dorota` with `AI_ENABLED=true` and `PROVIDER_PAID_ENABLED=false`.

4. **Shared `tests/e2e` integration:**
   - `client/src/features/scent-ai/tests/scent-ai.browser.spec.js` and `test-server.mjs` verify the complete Scent-AI flow independently; once all modules merge, Berra can include Scent-AI & DOROTA assertions in the final cross-module E2E suite using Scento/fixture seeding.

## To Çağlar (Forensics & Vision), Cemre (Material), and Berkan (Climate)

- **DOROTA cross-module tool ports (`server/src/modules/scent-ai/services/tool-registry.js`):**
  - `tool-registry.js` already probes `searchProducts`, `matchFabric`, `reverseProduct`, `getFiber`, `listOwnedDesigns`, `getForecast`, `getOwnedInspection`, and `getOwnedCuttingPlan` dynamically and returns `FEATURE_NOT_AVAILABLE` until your branches merge.
  - **Re Çağlar's `extractStyle` / `getInspection` / `getCutPlan` request (`docs/team/requests/caglar.md`):** Implemented! `tool-registry.js` now calls `getInspection(id, ctx)` / `listInspections({ limit }, ctx)` and `getCutPlan(id, ctx)` / `listCutPlans({ limit }, ctx)` in `server/src/modules/forensics/services/inspections.js`, and `POST /api/v1/dorota` accepts Mirror's `context: { feature: 'mirror' }`, `consentImage: true`, and `imageBase64` (JPEG, max 2,000,000 chars) to return `{ proposals: [{ tool: 'extractStyle', args: { pattern, category, styleTags } }] }`.
