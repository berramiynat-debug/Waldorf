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

## Rev.03 provider and import policy

Discovery, Material DNA and Reverse Alchemy read published MongoDB records. Historical prices must include the source collection date. See [gateway, rights and availability](data-gateway.md) and [the JSON import commands](../team/rev03-handoff.md). The live pilot and optional fallback are account- and rights-gated. Missing product information remains unknown. For score calculation, intended use is considered only when explicitly documented by the imported source. POST /matches/material supports optional page and limit and preserves the default unpaginated response.
