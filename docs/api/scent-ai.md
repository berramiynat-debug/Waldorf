# Scent AI & DOROTA API / Handoff Contract (`feat/deniz-scent-ai`)

**Owner:** Deniz | **Scope:** Fragrance Laboratory (Fragnet, Fragrance Twin, Scent Constellation, Signature DNA) & DOROTA | **Branch:** `feat/deniz-scent-ai` | **Base:** `e87cb51` (`origin/dev/integration`, tag `baseline-v1`) | **Contract package:** `@waldorf/contracts` `1.0.0`

---

## 1. Client Exports & Routes

### `client/src/features/scent-ai/routes.jsx`
Default-exports the RouteObject array consumed by `client/src/app/router.jsx`:
- `GET /perfume` → lazy-loads `PerfumeryPage.jsx` (`PageShell room="rose"`, tabs `?tab=fragnet|twin|constellation|signature`, optional `?perfume=<id>` detail dialog).

### `client/src/features/scent-ai/index.js`
- `export { default as DorotaPanel } from './DorotaPanel.jsx'` — lazy-loaded globally across all rooms by `client/src/app/Shell.jsx`.

---

## 2. Server Exports & Cross-Module Ports

### `server/src/modules/scent-ai/index.js`
Default-exports the Express 5 `Router` mounted at `/api/v1` in `server/src/app.js`.

### `server/src/modules/scent-ai/services/match.js`
- `export async function matchFragrance(input, ctx)` — canonical Fragrance Twin service port exported per `docs/api/contracts.md`.
  - Accepts `{ spec: FragranceSpec, filters?: { house?, family? }, page?, limit? }` or bare `FragranceSpec`.
  - Algorithm version: `fragrance-twin-v1` (`weightMode: 'unweighted_set_jaccard'`, default layer weights `{ top: 0.30, heart: 0.40, base: 0.30 }`).
  - Preserves `null` (unknown) vs `[]` (known empty) on candidate layers; never awards agreement for two empty layers; excludes unknown candidate layers from numerator/denominator and reports `score` (0–100), `coverage` (0–1), and `rankScore = score * coverage` separately.

### `server/src/modules/scent-ai/services/constellation.js`
- `export async function getNoteRelations(query, ctx)` / `export function buildConstellation(perfumes, notes, options)`
  - Algorithm version: `scent-constellation-v1`.
  - Counts unordered note pair co-occurrence once per perfume (or within selected `top|heart|base` layer), supports optional normalized Jaccard `n_ab / (n_a + n_b - n_ab)`, `minSupport` (default 2), `focus` 1-hop neighborhood, bounded `maxNodes <= 80` and `maxEdges <= 250`, and deterministic seeded coordinates in `[40, 760] x [40, 460]`.

### `server/src/modules/scent-ai/services/signature.js`
- `export async function getSignatureDna(input, ctx)` (with aliases `suggestSignature`, `signatureSuggest`, `computeSignature`, `saveSignaturePreferences`, `clearSignaturePreferences`)
  - Algorithm version: `signature-dna-v1`.
  - Owner-scoped (`requireOwner(ctx)`) reads from `designs` (`kind: 'fragrance'`) and `scentPreferences` (`_id: ownerId`) with optimistic `expectedVersion` locking (`409 REVISION_CONFLICT`).

### `server/src/modules/scent-ai/services/dorota.js`, `tool-registry.js`, `ai-gateway.js`
- `chatWithDorota(input, ctx, options)`, `approveDorotaProposal(input, ctx)`, `cancelDorotaProposal(input, ctx)`, `getDorotaHistory(ctx)`
- `createToolRegistry({ ports, disableDynamicImports })` allowlist:
  - Active Scent-AI tools: `searchNotes`, `searchPerfumes`, `getPerfume`, `matchFragrance`, `getNoteGraph`, `getSignatureDna`, `proposePreferenceUpdate` (confirmation-gated; never auto-mutates), `extractStyle` (Mirror visual style proposal: `pattern`, optional `category`, optional `styleTags`; never infers fibre composition).
  - Dynamic cross-module ports (return `{ status: 'FEATURE_NOT_AVAILABLE', owner, reason, data: null, dataOnly: true }` when teammate/platform modules are unmerged/stubbed): `listOwnedDesigns`, `searchProducts`, `matchFabric`, `reverseProduct`, `getFiber` (calls Berra's zero-arg `getLibrary()`), `getForecast` (requires city/coordinates; prompts for city when omitted), `getOwnedInspection` (`getInspection(id, ctx)` / `listInspections({ limit }, ctx)` in `forensics/services/inspections.js`), `getOwnedCuttingPlan` (`getCutPlan(id, ctx)` / `listCutPlans({ limit }, ctx)` in `forensics/services/inspections.js`).
  - Tool cap per AI turn: `MAX_TOOLS_PER_TURN = 12` (`selectToolsForTurn` always sends `<= 12` tool declarations; Mirror turns send only `[extractStyle]`).
  - Single-tool failure resilience: non-security tool errors are caught and returned as structured tool error objects so chat continues cleanly.
- `createAiGateway({ env, fetcher, now, berraGateway })` / `runAI(input, ctx)`:
  - Always delegates to `../../../services/data/ai.js` when present (never bypasses Berra's gateway or falls back to standalone when Berra's module exists).
  - Standalone fallback (only when `services/data/ai.js` is absent) shares `providerUsage`, `aiRuns`, `aiCache` collections and enforces `AI_ENABLED === 'true'`, `PROVIDER_PAID_ENABLED !== 'true'`, `EXTERNAL_REQUESTS_ENABLED === 'true'`, `GEMINI_API_KEY`, `GEMINI_MODEL`, and `GEMINI_FREE_TIER_MODEL === GEMINI_MODEL`, with atomic daily/user run & token budgets (`429 PROVIDER_BUDGET`, no retry on 429, respects `Retry-After`).
- **Mirror integration (`POST /dorota`):** accepts `context: { feature: 'mirror' }`, `consentImage: true`, and `imageBase64` (JPEG base64 without `data:` prefix, max 2,000,000 chars); rejects `imageBase64` without `consentImage: true` (`422 IMAGE_CONSENT_REQUIRED`), forwards `purpose: 'mirror'`, `consent: true`, and `inlineData` through Berra's AI gateway, never persists raw image data to conversation history, and returns `{ proposals: [{ tool: 'extractStyle', args: { pattern, category, styleTags } }] }`.

---

## 3. REST Endpoints (under `/api/v1`)

All examples below use **synthetic fixture IDs** (`bergamot`, `perfume-syn-01`, etc.) and envelope `{ data, meta? }` / `{ error: { code, message, details?, requestId } }`.

| Method & Path | Auth | Rate Limit | Description |
|---|---|---|---|
| `GET /notes` | Public | 120/min | Paginated catalog notes (`q`, `family`, `page`, `limit`). Returns `meta.families` & attribution. |
| `GET /notes/relations` | Public | 60/min | Note co-occurrence graph (`layer`, `family`, `q`, `focus`, `minSupport`, `maxNodes`, `maxEdges`, `normalized`). |
| `GET /perfumes` | Public | 120/min | Paginated catalog perfumes (`q`, `house`, `noteId`, `page`, `limit`). Preserves `null` vs `[]` layers. |
| `GET /perfumes/:id` | Public | 120/min | Single perfume detail by `row.id`; `404 NOT_FOUND` if absent. |
| `POST /matches/fragrance` | Public | 60/min | Deterministic Fragrance Twin ranking for `{ spec, filters?, page?, limit? }`. Returns `422 UNKNOWN_NOTE_ID` for unknown notes when catalog is populated. |
| `POST /signature/suggest` | Bearer | 60/min | Owner-only Signature DNA (`action: 'compute' | 'savePreferences' | 'clearPreferences'`, `expectedVersion`, `preferences`, `specs`, `limit`). |
| `POST /dorota` | Bearer | 30/min | Contextual assistant (`message`, `mode: 'ai' | 'deterministic'`, `route`, `conversationId`, `context`). Rejects `systemPrompt`/`tools`/`model`/`actorId`/`quota` (`400 INVALID_INPUT`). |
| `POST /dorota/approve` | Bearer | 30/min | Owner-only confirmation of pending proposal (`{ proposalId }` or `{ id }`). |
| `POST /dorota/cancel` | Bearer | 30/min | Owner-only cancellation of pending proposal (`{ proposalId }` or `{ id }`). |

### Example `POST /api/v1/matches/fragrance`

Request (synthetic IDs):
```json
{
  "spec": {
    "top": [{ "noteId": "bergamot", "intensity": 4 }],
    "heart": [{ "noteId": "rose", "intensity": 3 }],
    "base": [{ "noteId": "cedar", "intensity": 5 }],
    "bottleStyle": "Flacon Classique",
    "sources": []
  },
  "filters": {},
  "page": 1,
  "limit": 10
}
```

Response (`200 OK`, synthetic fixture match):
```json
{
  "data": {
    "items": [
      {
        "perfume": {
          "id": "perfume-syn-01",
          "externalId": "syn-01",
          "house": "Maison Fixture",
          "name": "Bergamot Rose Study",
          "top": ["bergamot"],
          "heart": ["rose"],
          "base": ["cedar"],
          "source": {
            "provider": "Scento",
            "externalId": "syn-01",
            "url": "https://www.scento.com/perfume-database",
            "fetchedAt": "2026-12-01T00:00:00Z",
            "mode": "snapshot",
            "license": "CC BY 4.0",
            "rights": "allowed"
          }
        },
        "rankable": true,
        "score": 100,
        "coverage": 1,
        "rankScore": 100,
        "algorithmVersion": "fragrance-twin-v1",
        "weightMode": "unweighted_set_jaccard"
      }
    ],
    "unrankableCount": 0,
    "totalEligible": 8,
    "datasetVersion": "scento-fixture-v1",
    "algorithmVersion": "fragrance-twin-v1",
    "weightMode": "unweighted_set_jaccard",
    "attribution": "Scento — https://www.scento.com/perfume-database",
    "disclaimers": [
      "Archival catalog comparison only; not a formula equivalence or allergen guarantee."
    ]
  },
  "meta": { "page": 1, "limit": 10, "total": 6 }
}
```

### Example `POST /api/v1/dorota` (Deterministic Command Mode)

Request:
```json
{
  "message": "recommend Bergamot Rose Study",
  "mode": "deterministic",
  "route": "/perfume",
  "context": { "route": "/perfume" }
}
```

Response (`200 OK`):
```json
{
  "data": {
    "reply": "[Deterministic Mode] Found catalog matches for \"Bergamot Rose Study\": ...",
    "mode": "deterministic",
    "providerMode": "deterministic_fallback",
    "references": [
      {
        "kind": "perfume",
        "id": "perfume-syn-01",
        "label": "Bergamot Rose Study (Maison Fixture)",
        "path": "/perfume?tab=twin&perfume=perfume-syn-01"
      }
    ],
    "pendingProposal": null
  }
}
```

---

## 4. Incoming & Outgoing Dependencies

- **Incoming (from Berra / Platform & Teammates):**
  - Shared Express composition (`server/src/app.js`), auth (`requireAuth`, `requireOwner`), `ApiError`/`ok`, `UserModel`/`SessionModel`.
  - When `feat/berra-platform` merges: `server/src/services/data/fragrance.js`, `server/src/services/data/ai.js`, and `/designs` persistence (`kind: 'fragrance'`). `catalog.js` and `ai-gateway.js` dynamically delegate to them when present and fall back to compatible direct collection access when absent.
  - Teammate tool ports in `tool-registry.js` return explicit `FEATURE_NOT_AVAILABLE` until Cemre/Çağlar/Berkan/Berra modules are merged.
- **Outgoing (to Berra / All Rooms):**
  - `DorotaPanel` mounted globally in `Shell.jsx`.
  - `matchFragrance` exported from `server/src/modules/scent-ai/services/match.js`.
  - `kind: 'fragrance'` specs synced via `useWorkspace().setDraft('fragrance', spec)` and saved via `/designs` when platform CRUD is active.

---

## 5. Run & Test Commands

```bash
npm ci
npm run check
npx playwright test --config client/src/features/scent-ai/tests/playwright.config.js
npm run test:e2e
GITHUB_HEAD_REF=feat/deniz-scent-ai DIFF_BASE_SHA=e87cb51 node scripts/check-ownership.js
```

## 6. Source Attribution & Limitations

- Catalog source model follows Scento CC BY 4.0 (`Scento — https://www.scento.com/perfume-database`).
- `server/.env` is not configured in this local workspace: live Atlas data and live Gemini calls are unverified here (`LIVE_ATLAS_UNCONFIGURED`, `LIVE_AI_BLOCKED`); all verified tests run against an isolated `mongodb-memory-server` replica set with synthetic fixtures and mocked AI runner / deterministic fallback.
- Archive disclaimer: catalog notes and similarity scores do not represent physical formula concentrations, current stock/pricing, or allergen safety.
