# Rev.03 handoff

## Common gates

The working branch is Berra’s existing local draft. The earlier foundation and feature commits remain in history. Review the migration and identify the approved common SHA before any official branch publication. The order remains Berra foundation and platform, Cemre, Çağlar, Deniz, Berkan, then Berra release. Remote publish, review requests, merge and deployment require explicit authorization. The instructor and five-person/AI approvals remain release gates.

## Catalogue operator

Connect to the intended replica-set database. Set CATALOG_IMPORT_OPERATOR to a registered administrator and verify the selected database before modifying it. Review rights and retention in [data gateway policy](../api/data-gateway.md). The server examples are documented in server/.env.example.

```sh
npm run migrate:data
npm run import:catalog -- --file approved-products.json --dry-run
npm run import:catalog -- --file approved-products.json
npm run import:catalog -- --kind textiles --file verified-textiles.json --dry-run
npm run import:catalog -- --kind fragrance --file normalized-scento.json --dry-run
```

The product file can wrap records with `source`, `version`, `format`, optional `market`/`brand` and `collectedAt`. A raw array can use CLI `--source`, `--version`, `--format`, `--market`, `--brand`, `--collected-at`. Formats are normalized, apify and reef. Normalized rows contain the existing Product fields without id and may add care, colorName and intendedUse. The file’s acquisition time must be known. CLI hashes the actual bytes. Dry-run reads validation context and prior identities but does not create jobs or call vendors. Commit logs an approved import, reports invalid rows without their raw text and writes provider, brand, market and external product identities in bounded Mongo transactions. Reuse the same file/version to avoid duplicates. The local normalizer treats incomplete shell values as unknown instead of rescaling them. Unknown or restricted permission blocks intake. Independently obtained data needs an approved provider attribution and optional exact product/image hosts.

Textile files contain `version`, `attribution`, `library:{fibers,structures,patterns,samples}`, and optional `taxonomy:{weaveStructures,knitStructures,finishes,fabricTypes}`. Source references and timestamps are required.

The fragrance file contains `version`, `datasetSha256`, `collectedAt`, `license:"CC BY 4.0"`, `perfumes` and `notes`. Each perfume has the existing Perfume fields without source plus its source URL. Each note has id, name, family (or null), and URL. Preserve null and [] distinctly. The normalization rule and mapping of house/material IDs belong to Deniz. Review the hash of the downloaded source file and pin the source release in SCENTO_DATASET_VERSION and SCENTO_DATASET_SHA256. The normalized input receives its own import hash. Set MAX_IMPORT_RECORDS to an approved size that covers both the perfume and note arrays for a full source release.

## Owner integration

- **Cemre** consumes GET /library and POST /matches/material with the existing FabricSpec and apiClient. Use the documented normalized fiber IDs. The approved database snapshot still works with the catalogue adapter disabled. Preserve GarmentPreview consumers.
- **Çağlar** keeps OCR and local forensics unchanged. The Mirror sends a consented request through Deniz’s existing /dorota route. If the gateway returns quota or unavailable, surface its manual palette/editor alternative. No separate key or cache is required.
- **Deniz** prepares the normalized CC BY dataset and uses readPerfumes/readNotes/readPerfume to implement the existing feature routes. Use paginated complete datasets for graph/matching. Keep note family logic in the scent module. Call runAI with trusted ctx, a turn 1–4, stable call ID and Zod validator for structured output. Treat tool calls as proposals only. Validate against your allowlist, require user confirmation for writes, and check owner, expiry, exact arguments, version and idempotency before execution. Never cache the tool outcome.
- **Berkan** calls getWeather from the climate router. Pass city or coordinates, date, optional timezone, units and variables. Return a location selection for multiple candidates and expose the original provider timestamp and optional cache metadata. A stale miss or quota failure goes to your manual scenario. Travel Capsule keeps using owned GET /looks. No new weather provider or cache is needed.

## External provider checklist

- Record repository SHA, source release, consent/rights references and operating budget in the evidence ledger.
- Approve Apify/Reef scope, payload fields and retention before running a paid pilot. Apify needs the server key and exact currently reviewed actor build. Reef needs an approved query and account credit caps.
- Review the exact Scento release/hash; normalized source ingestion remains team handoff work until the dataset is provided by the owner.
- Check Open-Meteo terms for the deployment and keep timestamps/attribution visible. Run the bounded read-only weather smoke separately.
- Gemini needs GEMINI_API_KEY, GEMINI_MODEL and explicit run/token/spending enablement. Run a real tool proposal and consented multimodal verification only after access and budget approval.
- Keep provider smoke separate from fixtures. Record 429/503 and honest fallback. Test public FE/API/Atlas from an external origin after deployment approval.
