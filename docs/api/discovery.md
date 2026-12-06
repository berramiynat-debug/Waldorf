# Discovery API

| Endpoint | Inputs | Response |
| --- | --- | --- |
| GET /library | Public | Verified fibers, structures, patterns and samples |
| GET /products | market, brand, category, q, page, limit | Licensed, unexpired Product DTOs |
| GET /products/:id | ID | Product, or 404 for missing, unauthorized-for-publication or expired catalog records |
| POST /matches/material | FabricSpec, market, filters, optional weights | matches, lowCoverage, totalCandidates |
| POST /catalog/import | Admin Bearer token and {market:"TR",brand:"zara",limit:20} | Bounded import summary |

Sensitive credentials, provider raw records, purchase claims and product images are excluded. URL text searches the indexed catalog, and the server does not fetch user-provided URLs. Images require a separate rights decision. Product references in existing looks may outlive catalog records and are shown as unavailable when that happens.

## Match semantics

Composition uses total variation across the union of fiber IDs. A single exact shell vector is required for a score. Pattern families are solid; linear (stripe/plaid); organic (floral); geometric (dot/geometric). Exact pattern 100, same family 60, other known pattern 0. Color compares the first palette HEX to an explicitly documented product HEX. Structure requires a stated construction. Intended use is omitted from normalized pilot products because the provider fields do not document it. Match services preserve raw coverage and score. Display rounds score to two decimals. Results sort score, coverage and stable ID. Unknown shell composition always goes into lowCoverage. Hard constraints reject unknowns, and price comparison stays in the requested currency.

## Provider setup

1. Start with Zara TR. Obtain provider account credentials, affirmative display/retention rights and a spend or call cap. Keep proof out of secret-bearing logs.
2. Set CATALOG_PROVIDER=apify, APIFY_TOKEN, CATALOG_RIGHTS_REFERENCE, CATALOG_RETENTION_HOURS, CATALOG_MAX_TOTAL_CHARGE_USD and the checked build in CATALOG_APIFY_BUILD. The deployment checks the default build input schema immediately before the bounded run. There is at most one charged import attempt per database per UTC day. Read-only schema retries once. A paid POST never retries automatically, including on timeout.
3. For Reef instead, set CATALOG_PROVIDER=reef, REEF_API_KEY, CATALOG_REEF_QUERY and CATALOG_REEF_MAX_CALLS. Search plus at most 20 details are allowed. Set the purchased allowance with the current credit pricing before review.
4. Provision the admin role explicitly through a restricted deployment database operation. User registration always creates a regular account. POST /catalog/import locally using the verified admin session.
5. For permitted snapshot/manual metadata, the operator can invoke `node --env-file-if-exists=server/.env scripts/seed/catalog.js permitted-input.json`. Use an array of Product DTOs without id and supply the rights reference and retention. These modes have distinct provenance and require the exact approved source.

Adapter response normalization needs confirmation against actual paid-account payloads. OpenAPI input metadata verifies request fields only. Any unknown composition should remain null. Fiber aliases are documented in the library snapshot. Keep labels by garment part and never rebalance partial percentages.
