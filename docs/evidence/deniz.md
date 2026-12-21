# Deniz Completion Report — Fragrance Laboratory & DOROTA (`feat/deniz-scent-ai`)

> **Doc-path reconciliation:** `WALDORF_DENIZ_Technical_Spec.md` §5 specifies `docs/DENIZ_COMPLETION_REPORT.md`, `docs/handoffs/DENIZ.md`, and `docs/traceability/DENIZ.md`, while CI (`scripts/check-ownership.js`) permits `feat/deniz-scent-ai` to touch only `docs/api/scent-ai.md`, `docs/evidence/deniz.md`, `docs/course/deniz.md`, and `docs/team/requests/deniz.md`. Per CI ownership rules, the Completion Report is published here (`docs/evidence/deniz.md`), API/Handoff in `docs/api/scent-ai.md`, Course Traceability in `docs/course/deniz.md`, and the path-mapping request in `docs/team/requests/deniz.md`.

## Summary Status

| Status Key | Value | Details |
|---|---|---|
| `OWNER_SCOPE_STATUS` | **PASS (with external live gates blocked)** | All Deniz-owned features (S0–S7) are implemented, linted, built, unit/API/security/contract tested, and browser-E2E verified against isolated replica-set fixtures. |
| `FOUNDATION_STATUS` | **PASS** | Branched cleanly from `origin/dev/integration` (`e87cb51`, tag `baseline-v1`). Shared `@waldorf/contracts` `1.0.0`, `Shell.jsx`, `WorkspaceProvider.jsx`, `AuthProvider.jsx`, and `createApp()` verified intact. |
| `LIVE_DATA_PROVIDER_STATUS` | **BLOCKED (`LIVE_ATLAS_UNCONFIGURED`, `LIVE_AI_BLOCKED`)** | `server/.env` is absent locally; no `MONGODB_URI`, `GEMINI_API_KEY`, `GEMINI_MODEL`, or `GEMINI_FREE_TIER_MODEL` credentials are configured. No live Atlas or live Gemini calls were attempted. |
| `TEAM_INTEGRATION_STATUS` | **PARTIAL (`PENDING_REAL_MODULE`)** | `feat/berra-platform`, `feat/cemre-material`, `feat/caglar-forensics-vision`, and `feat/berkan-climate` are not yet merged onto `dev/integration`. Dynamic adapters for `fragrance.js`, `ai.js`, `/designs`, and teammate DOROTA tool ports are implemented with graceful `FEATURE_NOT_AVAILABLE` reporting and contract tests. |
| `COST_STATUS` | **0 TL (No paid actions; billing unverified)** | Zero paid API calls, zero billing activation, zero new accounts/tokens created. Account billing dashboards are inaccessible from this workspace and remain unverified. |
| `GIT_STATUS` | **READY** | Clean feature branch `feat/deniz-scent-ai` based on `e87cb51` (`origin/dev/integration`); `scripts/check-ownership.js` passes (`OWNERSHIP_OK`); prepared for push and PR into `dev/integration`. |

---

## Workstream Status (S0–S7)

| Workstream | Status | Implemented Files & Evidence |
|---|---|---|
| **S0 — Foundation, catalog adapters & room shell** | **PASS (live Atlas pending)** | `server/src/modules/scent-ai/services/catalog.js`, `client/src/features/scent-ai/{routes.jsx,PerfumeryPage.jsx,scent-ai.css}`. Consumes canonical `catalogueMetadata`/`perfumes`/`fragranceNotes` schema and dynamically delegates to Berra's `services/data/fragrance.js` when merged. Preserves `null` (unknown) vs `[]` (known empty). |
| **S1 — Fragnet (interactive note pyramid)** | **PASS (platform `/designs` pending)** | `client/src/features/scent-ai/{FragnetPanel.jsx,fragranceUtils.js,tests/fragranceUtils.test.js}`. Searchable/filterable notes (`GET /notes`), HTML5 drag-and-drop + full keyboard controls (`+ Top`, `+ Heart`, `+ Base`, reorder, move layer, intensity 1–5, remove), within-layer dedup, 20/layer cap, optional normalized intensity view with disclaimer, `useWorkspace().setDraft('fragrance', spec)` persistence across reload, and `/designs` CRUD integration (graceful `503` handling when unmerged). |
| **S2 — Fragrance Twin (database similarity)** | **PASS** | `server/src/modules/scent-ai/services/{similarity.js,match.js}`, `client/src/features/scent-ai/FragranceTwinPanel.jsx`, `tests/similarity.test.js` (14 tests). Deterministic `fragrance-twin-v1` (weights 0.30/0.40/0.30, unweighted set Jaccard, empty user layers skipped, `null` candidate layers excluded from numerator/denominator and lower `coverage`, `[]` empty candidate layer = 0, ranked by `score * coverage` with deterministic ID tie-break). |
| **S3 — Scent Constellation (co-occurrence graph)** | **PASS** | `server/src/modules/scent-ai/services/constellation.js`, `client/src/features/scent-ai/ScentConstellationPanel.jsx`, `tests/constellation.test.js` (10 tests). `scent-constellation-v1` document-level deduped pair co-occurrence, layer mode (`all|top|heart|base`), `minSupport`, normalized Jaccard option, 1-hop `focus`, bounded `<=80` nodes / `<=250` edges, deterministic layout coordinates, interactive SVG + keyboard-accessible Table view. |
| **S4 — Signature DNA (private preference profile)** | **PASS** | `server/src/modules/scent-ai/services/signature.js`, `client/src/features/scent-ai/SignatureDnaPanel.jsx`, `tests/signature.test.js` (6 tests). Owner-only (`requireOwner`) reads of `designs` + `scentPreferences` with `expectedVersion` optimistic locking (`409 REVISION_CONFLICT`), layer-aware counts/frequencies, bar chart + table, editable preferences, and grounded Twin recommendations. |
| **S5 — DOROTA architecture & tool orchestration** | **PARTIAL (`LIVE_AI_BLOCKED` external; mocked/deterministic PASS)** | `server/src/modules/scent-ai/services/{ai-gateway.js,tool-registry.js,dorota.js}`, `client/src/features/scent-ai/DorotaPanel.jsx`, `tests/dorota.test.js` (28 tests). Strict Zod input schema rejecting client `systemPrompt`/`tools`/`model`/`actorId`/`quota`, `<=12` tools per turn, non-bypassable delegation to Berra `services/data/ai.js` + `EXTERNAL_REQUESTS_ENABLED` enforcement, 3-round/5-call loop cap, cycle breaker, single-tool error resilience, atomic `providerUsage` budgets, Mirror `extractStyle` + `consentImage` enforcement, prompt-injection wrapping, XSS sanitization, verified `references` linking, confirmation-gated `proposePreferenceUpdate`, and explicit `[Deterministic Mode]` fallback. |
| **S6 — Integration & robustness** | **PASS (teammate ports pending merge)** | `server/src/modules/scent-ai/index.js`, `tests/{api.test.js,scent-ai.contract.test.js}` (10 API tests + 5 contract tests). All 9 OpenAPI routes wired with `requireAuth`, `capped(...)`, abort propagation, cross-user isolation, raw DB operator rejection, zero AI calls on catalog search, verified Forensics/Climate/Library/Mirror port signatures, `"Fragrance Studio"` heading parity, and verified zero provider secrets in `client/dist/`. |
| **S7 — Done gates, E2E & docs** | **PASS** | Full desktop + mobile `375x812` Playwright E2E (`scent-ai.browser.spec.js`: 2/2 passed) and Foundation E2E (`tests/e2e/foundation.spec.js`: 2/2 passed), plus `docs/api/scent-ai.md`, `docs/evidence/deniz.md`, `docs/course/deniz.md`, and `docs/team/requests/deniz.md`. |

---

## Verification Evidence (2026-12-22)

Resolved Berra's merge blocker on `server/src/modules/scent-ai/services/ai-gateway.js`:
- Removed the standalone direct Gemini `fetch` fallback (`GEMINI_BASE` / `fetch`).
- Production now delegates exclusively through the shared `server/src/services/data/index.js` (`runAI`) entrypoint.
- When the shared gateway is absent or does not expose `runAI`, `ai-gateway.js` fails closed with typed `503 AI_GATEWAY_UNAVAILABLE` and never calls `fetch`.
- Updated `server/src/modules/scent-ai/tests/dorota.test.js` to inject a fake gateway (`sharedGateway`) instead of a direct Gemini `fetcher`.

| Command | Scope | Result |
|---|---|---|
| `npm run check` | `eslint .` + `vitest run` + `vite build` + `vitest run --mode=contracts` | **PASS**: ESLint 0 errors; Vitest 7 files / 80 tests passed (`dorota.test.js` 27/27); Vite build succeeded; Contract tests 2 files / 8 tests passed. |
| `NO_PROXY=127.0.0.1,localhost no_proxy=127.0.0.1,localhost npx playwright test -c client/src/features/scent-ai/tests/playwright.config.js` | Scent-AI full browser E2E (desktop + mobile 375×812) | **PASS**: 2 passed (5.1s + 2.5s, 12.6s total). |
| `GITHUB_HEAD_REF=feat/deniz-scent-ai DIFF_BASE_SHA=e87cb51 node scripts/check-ownership.js` | CI path ownership enforcement | **PASS** (`OWNERSHIP_OK`, exit code 0). |

## Verification Evidence (2026-12-21)

Fixed the DOROTA drawer message overflow reported in `scent-ai.browser.spec.js` ("perfumery studio full journey"):
- `client/src/features/scent-ai/scent-ai.css`: switched `.dorota-drawer` to a column flex container (`flex: 0 0 auto` on header/context/alerts/composer) and made `.dorota-messages-wrap` a bounded scrollable region (`flex: 1 1 auto; min-height: 6rem; overflow-y: auto; overscroll-behavior: contain;`) so messages and `.dorota-ref-pill` links can never overflow behind `#dorota-message`.
- `client/src/features/scent-ai/DorotaPanel.jsx`: auto-scrolls `.dorota-messages-wrap` to the latest message when messages or loading status update.

| Command | Scope | Result |
|---|---|---|
| `NO_PROXY=127.0.0.1,localhost no_proxy=127.0.0.1,localhost npx playwright test -c client/src/features/scent-ai/tests/playwright.config.js` | Scent-AI full browser E2E (desktop + mobile 375×812) | **PASS**: 2 passed (4.8s + 2.5s, 11.0s total). |
| `npm run check` | `eslint .` + `vitest run` + `vite build` + `vitest run --mode=contracts` | **PASS**: ESLint 0 errors; Vitest 7 files / 82 tests passed; Vite build succeeded; Contract tests 2 files / 8 tests passed. |
| `GITHUB_HEAD_REF=feat/deniz-scent-ai DIFF_BASE_SHA=e87cb51 node scripts/check-ownership.js` | CI path ownership enforcement | **PASS** (`OWNERSHIP_OK`, exit code 0). |

## Verification Evidence (2026-12-20)

Updated `server/src/modules/scent-ai/services/dorota.js` and `server/src/modules/scent-ai/tests/dorota.test.js`:
- **Mirror `extractStyle` single image call:** `runAiMode` now breaks out of the tool loop immediately after a valid `extractStyle` proposal is accepted, returning the model text or a sanitized plain-text summary (`summarizeMirrorProposal`). Verified via both direct `aiRunner` and `createAiGateway` + mock gateway that only 1 image-bearing request (`inlineData`) is sent.
- **Context-scoped tools and warnings:** `runDeterministic` no longer runs `searchPerfumes`/`searchNotes` or emits unrelated catalog-not-found warnings for non-fragrance domain queries such as `"show my inspections"` or `"what is the weather"` (even when called from `/perfume`). `selectToolsForTurn` scopes single-domain non-fragrance turns in AI mode to that domain's tools (e.g. `['getOwnedInspection', 'getOwnedCuttingPlan']`).

| Command | Scope | Result |
|---|---|---|
| `npm run check` | `eslint .` + `vitest run` + `vite build` + `vitest run --mode=contracts` | **PASS**: ESLint 0 errors; Vitest 7 files / 82 tests passed (`fragranceUtils.test.js` 10, `constellation.test.js` 10, `similarity.test.js` 14, `signature.test.js` 6, `dorota.test.js` 29, `api.test.js` 10, `auth.test.js` 3); Vite build succeeded; Contract tests 2 files / 8 tests passed (`shared.contract.test.js` 3, `scent-ai.contract.test.js` 5). |
| `GITHUB_HEAD_REF=feat/deniz-scent-ai DIFF_BASE_SHA=e87cb51 node scripts/check-ownership.js` | CI path ownership enforcement | **PASS** (`OWNERSHIP_OK`, exit code 0). |

## Verification Evidence (2026-12-15)

| Command | Scope | Result |
|---|---|---|
| `npm run check` | `eslint .` + `vitest run` + `vite build` + `vitest run --mode=contracts` | **PASS**: ESLint 0 errors; Vitest 7 files / 81 tests passed (`fragranceUtils.test.js` 10, `constellation.test.js` 10, `similarity.test.js` 14, `signature.test.js` 6, `dorota.test.js` 28, `api.test.js` 10, `auth.test.js` 3); Vite build succeeded; Contract tests 2 files / 8 tests passed (`shared.contract.test.js` 3, `scent-ai.contract.test.js` 5). |
| `NO_PROXY=127.0.0.1,localhost no_proxy=127.0.0.1,localhost npx playwright test --config client/src/features/scent-ai/tests/playwright.config.js` | Scent-AI full browser E2E (desktop + mobile 375×812) against `mongodb-memory-server` replica set + seeded fixtures | **PASS**: 2 passed, 0 failed (11.1s). |
| `NO_PROXY=127.0.0.1,localhost no_proxy=127.0.0.1,localhost npm run test:e2e` | Foundation browser E2E (`tests/e2e/foundation.spec.js`) | **PASS**: 2 passed, 0 failed (7.3s). |
| `GITHUB_HEAD_REF=feat/deniz-scent-ai DIFF_BASE_SHA=e87cb51 node scripts/check-ownership.js` | CI path ownership enforcement | **PASS** (`OWNERSHIP_OK`, exit code 0). |
| `grep -rnE "GEMINI_API_KEY\|MONGODB_URI\|SESSION_SECRET\|APIFY_TOKEN\|AIza[0-9A-Za-z_-]{20,}" client/dist client/src/features/scent-ai` | Client bundle & source secret scan | **PASS** (`NO_SECRETS_IN_CLIENT`). |

---

## Database Scope, Provenance & Blockers

- **Test DB:** Isolated `mongodb-memory-server` replica set (`MongoDB 8.0.12`) seeded via `server/src/modules/scent-ai/tests/fixtures.js` (`TEST_NOTES`: 14 synthetic notes; `TEST_PERFUMES`: 8 synthetic perfumes including `null` and `[]` layers). Zero writes to shared Atlas.
- **Collections read/written by `scent-ai`:**
  - Read-only: `catalogueMetadata`, `fragranceNotes`, `perfumes`, `designs` (`ownerId`-filtered).
  - Owner-scoped read/write: `scentPreferences`, `dorotaConversations`, `dorotaProposals`, `providerUsage`, `aiRuns`, `aiCache`.
- **Missing local env names (never values):** `MONGODB_URI`, `AI_ENABLED`, `GEMINI_API_KEY`, `GEMINI_MODEL`, `GEMINI_FREE_TIER_MODEL`.
- **Remaining team actions:**
  1. Merge `feat/berra-platform` onto `dev/integration` so live `/designs` CRUD and `services/data/{fragrance,ai}.js` are active on integration.
  2. Merge Cemre, Çağlar, and Berkan feature modules so DOROTA's cross-module ports transition from `FEATURE_NOT_AVAILABLE` to live service calls.
  3. Owner verification of free-tier `GEMINI_MODEL` / `GEMINI_FREE_TIER_MODEL` and billing disabled before enabling `AI_ENABLED=true` for a single bounded live smoke test.
