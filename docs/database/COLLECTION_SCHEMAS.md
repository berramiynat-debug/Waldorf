# Collection schemas

| Collection or model | Keys and validation |
| --- | --- |
| `products` | Mongo ObjectId, unique provider/brand/market/externalId and unique canonical key per market. Public reads filter rights, expiry and status. Shared Product validates DTOs. |
| `textilelibraries` | `verified-v1` or immutable snapshot ID. Fiber and Sample DTOs validate sources and nullable composition. |
| `knitting_samples_normalized_v1` | Deterministic content ID and source row IDs with indexes on construction/GSM and fiber/GSM. A workbook percentage vector uses the same ID in `knitting_compositions_mendeley_v1`. |
| `perfumes` and `fragranceNotes` | Dataset hash plus stable public ID. Version/ID unique indexes and name/family/house sort indexes. |
| `fragranceReferences` | Active Scento catalogue hash. One versioned document contains licensed houses, per-perfume family/house/year, aliases and the note graph. |
| `sourceManifests` | SHA-256 of the manifest document. Immutable application upsert pins rights, hashes, counts and the educational inspection profile. |
| `users` and `sessions` | Unique email and session token hash. Sessions reference the user and have an expiry TTL. |
| `designs`, `revisions`, `looks`, `collections` | Owner IDs, reference validation in the repositories, optimistic design version, unique design/version, immutable revision snapshots and pinned look references. |
| `weatherCache` | Unique normalized input hash and kind. Fetch time, freshness, lease and expiry. TTL applies to expiry. |
| `importJobs`, `providerUsage`, `aiRuns`, `aiCache` | Deterministic job ID or scoped keys, bounded metadata, owner or provider scope and expiry indexes. |

Stored field definitions and envelopes live in the existing Mongoose models and Zod schema files. Archive, source and raw-field shapes are documented in the import schema. [Import schema](../api/atlas-import.md) · [HTTP contracts](../api/contracts.md)
