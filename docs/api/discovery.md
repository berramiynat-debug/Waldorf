# Discovery API

| Endpoint | Inputs | Response |
| --- | --- | --- |
| GET /library | Public | Verified fibers, structures, patterns and samples |
| GET /products | market, brand, category, q, page, limit, optional scope, colorHex, pattern, currency, maxPrice and comma-separated excludeFibers | Licensed, unexpired Product DTOs with MongoDB totals, version and archive facets |
| GET /products/:id | ID | Product, or 404 for missing, unauthorized-for-publication or expired catalog records |
| POST /matches/material | FabricSpec, market, filters, optional weights, page and limit | matches, lowCoverage, totalCandidates |
| POST /catalog/import | Admin Bearer token, source and normalized records, optional dryRun, stage and approval | Validation summary or staged/publication job |
| GET /catalog/release | Admin Bearer token | Acceptance counts, diversity, active sources and import outcome totals |

Sensitive credentials, provider raw records, purchase claims and product images are excluded. URL text searches the indexed catalog, and the server does not fetch user-provided URLs. Images require a separate rights decision. Product references in existing looks may outlive catalog records and are shown as unavailable when that happens.

`/discovery?product=<id>` opens the existing product detail dialog through `GET /api/v1/products/:id`. Use the catalog Product ID. The route applies the same publication and expiry checks as product detail and removes the query parameter when the dialog closes.

## Match semantics

Composition uses total variation across the union of fiber IDs. A single exact shell vector is required for a score. Pattern families are solid; linear (stripe/plaid); organic (floral); geometric (dot/geometric). Exact pattern 100, same family 60, other known pattern 0. Color compares the first palette HEX to an explicitly documented product HEX. Structure requires a stated construction. Intended use is omitted from normalized pilot products because the provider fields do not document it. Match services preserve raw coverage and score. Display rounds score to two decimals. Results sort score, coverage and stable ID. Unknown shell composition always goes into lowCoverage. Hard constraints reject unknowns, and price comparison stays in the requested currency.

## Rev.04 provider and import policy

Discovery, Material DNA and Reverse Alchemy read published MongoDB records. Historic stock is shown only for rows with permitted stock snapshots. Matching visits the full filtered candidate set before applying pagination. Without pagination parameters the service returns up to 50 ranked rows across both groups and the full totalCandidates count. Explicit pagination defaults to 20 and accepts limits up to 100. Product name queries accept up to 120 characters and exact HTTPS URLs up to 1,000. Market and scope counts share a maximum of 32 cached aggregates per process for up to 15 seconds, bounded by the earliest expiring record. Successful imports and withdrawals invalidate those aggregates locally. Product rows and filtered totals are read on every request. Use `scope=fashion` or `scope=home` to separate archives. Legacy callers that omit scope retain the existing universe. See [gateway, rights and availability](data-gateway.md) and [reviewed import commands](../team/rev04-handoff.md).
