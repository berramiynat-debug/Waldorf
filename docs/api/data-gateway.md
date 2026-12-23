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
| `readCatalogMarkets()`, `getProductDetails(id)` | Populated fashion markets and product-detail metadata with verifiable original shell evidence |
| `readLibrary(query,ctx)` | Existing Library DTO from MongoDB; startup inserts the verified snapshot only on an unseeded database |
| `readPublicTechnicalSamples(query)` | Bounded page of Mendeley knitting samples with measured g/m², workbook-confirmed percentages or null, and CC BY 4.0 attribution |
| `importCatalog(body,ctx,options)` | Administrator-only JSON dry-run, staging and approved publication, plus explicitly enabled live pilot refresh |
| `readPerfumes(query,ctx)`, `readNotes(query,ctx)`, `readPerfume(id)` | Active Scento source version only, stable normalized IDs, null layer distinct from known empty layer, source and attribution |
| `readPermittedCatalogue(kind,ctx)` | Async iterator over all rows in one active fragrance version for matching and graph tools |
| `importFragranceDataset(input,ctx,options)` | Validates a normalized Scento artifact, note references, licensed source pin and optional reconciliation totals |
| `catalogueReleaseReport(ctx)` | Compares actual MongoDB counts and canonical diversity with the Rev.04 data gates |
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
| `productsnapshots` | Prior observed price/stock, date, source rights and version. Unique product/date. Retention follows the source snapshot. |
| `importJobs` | SHA-256-derived identity, authenticated staging and approving operators, request ID, checkpoint, counts, bounded row-error summaries and approved live budget. A manual publication can resume an expired lease. Paid calls cannot replay. TTL 90 days. |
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

- POST /catalog/import still supports the existing `{market,brand,limit}` administrator refresh interface. It accepts file phases `dryRun`, `stage` or `approval` alongside the existing file body. Reviewed canonical identities require a staged job and the same normalized file and source policy for publication. Publishing batches and the final job checkpoint share one transaction.
- GET /catalog/imports (pagination), GET /catalog/status, GET /catalog/storage and POST /catalog/products/:id/withdraw are admin-only. Withdrawal hides the row and leaves pinned look references intact.
- GET /products/markets returns populated fashion markets. GET /products/:id returns the same Product DTO plus meta.catalogOrigin when its published shell passes the evidence checks.
- GET /library/technical-samples paginates the licensed knitting archive and supports construction, fiber ID and mass filters. Attribution is returned with page metadata. See the [publisher record](https://data.mendeley.com/datasets/vs2vjzkw5h/1).
- POST /matches/material accepts optional integer page/limit and emits page metadata only when requested. Only complete, verified shell compositions can be scored. Browsable records without sufficient evidence remain in lowCoverage with null scores. Omitting both pagination fields keeps the data-only envelope, caps the combined result at 50 and retains the full candidate count. Supply up to 20 productIds to score only pinned look items.
- GET /catalog/release records actual eligibility and diversity from MongoDB. The canonical key is brand plus reviewed retail group ID, unique per market for public archive records and counted once across markets in release evidence. Legacy records retain their IDs. Reconcile legacy conflicts explicitly before treating them as verified canonical records.
- Owner feature routes for climate, Dorota and fragrance remain the owners’ entry points. The shared service contracts are ready for those modules.

## Provider and privacy policy

| Provider | Permissions, freshness and failure behaviour |
| --- | --- |
| Apify / ReefAPI | Confirm retention, publication and attribution with the account owner and source; verify a bounded Zara TR pilot. Console JSON export and local ingest need no API key. Live ingestion requires explicit paid and outbound flags, an enabled import policy, bounded records and approved caps. Apify pins the verified actor build and passes an explicit charge limit. Reef requires an approved conservative credit ceiling and at most one search plus the approved number of details. No paid retries or automatic fallback. Already published Mongo data remains available. |
| Scento | Use only the open dataset at an approved commit with CC BY 4.0 attribution. Pin the source data hash and version. The adapter accepts the normalized local export and never requests bulk REST data. |
| Wikidata / The Met | Only verified CC0 records and approved technical metadata. Preserve stable IDs and label unknown scientific measurements as null. Sample and fiber sources remain visible. |
| Open-Meteo | Confirm non-commercial policy. Default fresh forecast is 3600 seconds, with separate geocoding and bounded retention. Fresh hits are served from Mongo even with outbound disabled. Expired forecasts require a fresh provider result or a typed error. Quota is enforced at every upstream attempt. Attribute Open-Meteo and indicate the original time. |
| Gemini | Enable outbound and live AI only after the account owner confirms billing is disabled and the model has sufficient free allowance. Match GEMINI_FREE_TIER_MODEL to GEMINI_MODEL. Keep PROVIDER_PAID_ENABLED disabled and configure quotas and token budgets. Count tokens before synthesis, reserve generation capacity and record observed usage. 429/503 carries a labeled manual-editor action. Sensitive images require consent and are never cached. Optional plain structured output cache needs explicit rights, pinned model revision, owner isolation, prompt version, expiry and repeat validation. Tool calls are output only and never cached or executed by this service. |

All external calls have bounded payloads and deadlines, exact HTTPS destination hosts, redirect rejection and sanitized errors. Non-billable GETs can retry transient failures once. Manual catalogue operations remain independent of all outbound settings.

- [Apify Inditex actor](https://apify.com/sian.agency/inditex-product-scraper/input-schema)
- [ReefAPI Zara](https://reefapi.com/docs/zara)
- [Scento dataset rights and attribution](https://github.com/Scento-com/perfume-dataset#license-and-attribution)
- [Wikidata structured data](https://www.wikidata.org/wiki/Wikidata:Data_access)
- [The Met Open Access](https://www.metmuseum.org/hubs/open-access)
- [Open-Meteo terms](https://open-meteo.com/en/terms)
- [Gemini API](https://aistudio.google.com/api-reference/generate-content)
