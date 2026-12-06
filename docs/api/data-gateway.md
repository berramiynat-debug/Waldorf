# Database-First, API-Assisted architecture

```mermaid
flowchart LR
  External[Approved provider or local dataset] --> Gateway[Policy, budget and validation]
  Gateway --> Import[Import, cache or controlled inference]
  Import --> Mongo[(MongoDB)]
  Mongo --> Repositories[Catalogue repositories]
  Repositories --> Domain[Domain services]
  Domain --> REST[Existing Express /api/v1]
  REST --> React[React rooms and shared apiClient]
```

Provider adapters are server-only. Product lists, Material DNA, Reverse Alchemy, Textile Library and shared fragrance reads go to MongoDB. Live calls can occur only from an authorized catalogue refresh, a weather miss or a permitted AI turn. No provider is invoked by catalogue search or matching. Product prices and availability are historical. Existing auth, owner IDs, immutable revision pins, room routes and Source/FabricSpec/Product contracts continue to work.

## Shared entry points

Import from `server/src/services/data/index.js`.

| Service | Contract |
| --- | --- |
| `readProducts(query,ctx)`, `getProduct(id)` | Existing Product DTOs, paginated lists, published and rights-permitted rows only |
| `readLibrary(query,ctx)` | Existing Library DTO from MongoDB; startup inserts the verified snapshot only on an unseeded database |
| `importCatalog(body,ctx,options)` | Administrator-only local/JSON ingestion or explicitly enabled live refresh |
| `readPerfumes(query,ctx)`, `readNotes(query,ctx)`, `readPerfume(id)` | Active Scento source version only, stable normalized IDs, null layer distinct from known empty layer, source and attribution |
| `importFragranceDataset(input,ctx,options)` | Validates a normalized, versioned Scento artifact from Deniz, including note references and confirmed CC BY 4.0 source release |
| `importTextileDataset(input,ctx,options)` | Validates curated textile records and updates stable canonical IDs; stores the preceding version |
| `getWeather(input,ctx)` | Coordinates or city, date/endDate, variables, unit selections and IANA timezone; forecast or explicit location disambiguation |
| `runAI(input,ctx,{validate,signal})` | Validated content or untrusted tool proposals, usage metadata and cache status; never executes a domain tool |
| `reserveBudget(input,ctx)` | Atomic debits across configured UTC windows and user scope, with 429 on exhaustion |

Use context from server authentication or a local administrator CLI. Never accept operator identity from a request body. On the frontend, continue using `api` or `apiEnvelope`.

## MongoDB model changes

| Collection | Identity, indexes and retention |
| --- | --- |
| `products` | Same ObjectIds and class as Rev.02. Unique provider/brand/market/externalId. Market/brand/category, currency/price, URL and composition indexes. Source, version, attribution, last verification, care, color name, documented use, completeness and publication status. TTL only applies to a row with a retention timestamp. Missing legacy status is read as published only with allowed rights and unexpired retention. |
| `textilelibraries` | Same active `verified-v1` key plus snapshot versions. Sources, version and verification fields. Weave, knit, finishes and fabric types are distinct stored metadata. The public DTO keeps its original fields. |
| `perfumes`, `fragranceNotes` | Version/hash descriptor plus stable public row IDs, source and Scento attribution. Indexed active dataset and house/name or family/name. Rows from older approved releases are retained for provenance. |
| `importJobs` | SHA-256-derived identity, authenticated operator, request ID, outcome, counts, bounded row-error summaries and approved live budget. TTL 90 days. No raw payload. |
| `catalogueMetadata` | Current active dataset/version by source, rights reference, attribution, hash, counts and import timestamp. |
| `providerUsage` | Atomic per provider/unit/window/scope counters, observed token totals and configured limit. Counters expire after 62 days. |
| `weatherCache` | One hashed normalized key per query; separate geocoding. Original time, freshUntil, expiresAt TTL and short-lived cross-instance lease. |
| `aiCache`, `aiRuns` | Owner-specific response keys and bounded cache TTL, minimal invocation metadata and 14-day run retention. No prompts, images, chat history, proposals or tool actions in these collections. |

MongoDB TTL cleanup is asynchronous. Reads check expiration explicitly. Admins can use GET /catalog/storage to inspect counts, allocated bytes and index bytes where allowed. Use the output to manage retained datasets under the deployment storage cap.

## Compatibility migration

1. Review this migration against a backup or a separate staging replica set. `npm run migrate:data` creates new collections and indexes plus the curated library only if absent. It reports the exact legacy three-field index if installed.
2. After validating the four-field index and backing up the database, retiring only the redundant index permits a previously forbidden cross-brand identity. `npm run migrate:data -- --retire-legacy-index` verifies/builds the replacement before removing the precisely identified legacy index. This operation leaves documents, IDs and legacy TTL dates intact. Until retirement, duplicate cross-brand writes can return a typed 409 on an older database.
3. Deploy only after review. Check health, login, an existing design and its pinned look, plus an existing authorized product. Existing catalog rows keep their original expiry. Reimport with explicit persistent permission if that permission is now obtained. Existing `live` product sources are serialized as `snapshot` without rewriting stored provenance.
4. If rolling back code, keep existing data. The legacy three-field constraint cannot be restored if newer approved records now share an external ID across brands. Roll back on a separate tested replica or run the compatibility writer with the four-field index still in place.

## Additive API surface

- POST /catalog/import still supports the existing `{market,brand,limit}` administrator refresh interface. It accepts a file request `{source,format,version,collectedAt?,records,dryRun}`. The live dry-run form returns 422 and requires a file export.
- GET /catalog/imports (pagination), GET /catalog/status, GET /catalog/storage and POST /catalog/products/:id/withdraw are admin-only. Withdrawal hides the row and leaves pinned look references intact.
- POST /matches/material accepts optional integer page/limit and emits page metadata only when requested. Rank order and result fields are unchanged. Reliable results precede lower-coverage results. The unpaginated form remains available to existing consumers.
- Owner feature routes for climate, Dorota and fragrance remain the owners’ entry points. The shared service contracts are ready for those modules.

## Provider and privacy policy

| Provider | Permissions, freshness and failure behaviour |
| --- | --- |
| Apify / ReefAPI | Confirm retention, publication and attribution with the account owner and source; verify a bounded Zara TR pilot. Console JSON export and local ingest need no API key. Live ingestion requires explicit paid and outbound flags, an enabled import policy, bounded records and approved caps. Apify pins the verified actor build and passes an explicit charge limit. Reef requires an approved conservative credit ceiling and at most one search plus the approved number of details. No paid retries or automatic fallback. Already published Mongo data remains available. |
| Scento | Use only the open dataset at an approved commit with CC BY 4.0 attribution. Pin the source data hash and version. The adapter accepts the normalized local export and never requests bulk REST data. |
| Wikidata / The Met | Only verified CC0 records and approved technical metadata. Preserve stable IDs and label unknown scientific measurements as null. Sample and fiber sources remain visible. |
| Open-Meteo | Confirm non-commercial policy. Default fresh forecast is 3600 seconds, with separate geocoding and bounded retention. Fresh hits are served from Mongo even with outbound disabled. Expired forecasts require a fresh provider result or a typed error. Quota is enforced at every upstream attempt. Attribute Open-Meteo and indicate the original time. |
| Gemini | Configure the approved model and backend credential, enabled live and paid flags, account quotas and token budgets. Count tokens before synthesis, reserve generation capacity and record observed usage. 429/503 carries a labeled manual-editor action. Sensitive images require consent and are never cached. Optional plain structured output cache needs explicit rights, pinned model revision, owner isolation, prompt version, expiry and repeat validation. Tool calls are output only and never cached or executed by this service. |

All external calls have bounded payloads and deadlines, exact HTTPS destination hosts, redirect rejection and sanitized errors. Non-billable GETs can retry transient failures once. Manual catalogue operations remain independent of all outbound settings.

- [Apify Inditex actor](https://apify.com/sian.agency/inditex-product-scraper/input-schema)
- [ReefAPI Zara](https://reefapi.com/docs/zara)
- [Scento dataset rights and attribution](https://github.com/Scento-com/perfume-dataset#license-and-attribution)
- [Wikidata structured data](https://www.wikidata.org/wiki/Wikidata:Data_access)
- [The Met Open Access](https://www.metmuseum.org/hubs/open-access)
- [Open-Meteo terms](https://open-meteo.com/en/terms)
- [Gemini API](https://aistudio.google.com/api-reference/generate-content)
