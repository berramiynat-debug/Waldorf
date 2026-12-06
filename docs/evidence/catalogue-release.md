# WALDORF 6.0 catalogue release evidence

**RELEASE BLOCKED.** Production Atlas and publication rights for a qualifying fashion catalogue remain pending. This record identifies the environment for each measurement.

| Gate | Observed status |
| --- | --- |
| Fashion corpus and diversity | Production count is unverified. The isolated test database had 0 eligible real fashion products. Rev.04 requires at least 1,000 distinct products with verified main-fabric composition, 3 brands, 6 clothing categories and 8 verified fibers. A 5,000-product corpus is an expansion target. |
| Textile Library | The isolated MongoDB query counted 14 source-attributed fibers and 20 distinct traceable fabric samples. Unknown measured values stay null. [Source ledger](source-ledger.md) |
| Fragrance | The complete licensed extract at revision `086769ecf1add770ea6646bd4d88d39f0e7cddeb` supplied 1,479 usable perfumes and 420 notes. The local database had the same counts after two imports. All 1,479 perfume IDs were read through the active MongoDB cursor. The publisher leaves 91 complete note pyramids unrecorded in this snapshot. No duplicate perfume ID or unmapped note name was found. [Import receipt](rev04/scento-and-library-mongodb.json) · [Publisher and CC BY 4.0 attribution](https://github.com/Scento-com/perfume-dataset#license-and-attribution) |
| Provider-off proof | The local read-only probe recorded 0 outbound provider calls. Product regression uses explicit fixtures and production Fashion Discovery, Reverse and Material DNA verification still requires licensed data. The isolated probe's empty archive timing gives no production-size latency result. |
| Public release and course sign-off | Public FE/BE, Atlas, reviewed sequential integration, live Gemini/Dorota, full cross-feature checks, instructor approval, report ZIP and demo are pending. |

## Source and cost decisions

- Apify's candidate input and public actor metadata were documented in earlier evidence. The actor's public page describes per-product costs and composition fields. Neither the account's effective cost nor any permission to keep and publicly display retailer text, composition, inventory or photos has been provided. No actor run was made for Rev.04. [Apify actor](https://apify.com/sian.agency/inditex-product-scraper)
- ReefAPI documents market-specific composition, per-color IDs, a base product group and credit costs. A color-level product ID cannot establish release uniqueness. No Reef account call was made. [ReefAPI Zara documentation](https://reefapi.com/docs/zara)
- A potential lower-cost route is Li and Walther's CC BY 4.0 archive of H&M and Uniqlo in GB/AU. The publisher reports 47,522 color variants. A verified base-style count, exact shell eligibility and a third qualifying brand are still required. The license covers the released research dataset, with attribution and adaptations disclosed. It does not provide retailer image rights. The separate 2020 Spanish Zara study lists 277 items, but its archive does not provide a clear publication license or a per-item retailer URL in its published schema. Neither candidate has been ingested. [H&M and Uniqlo archive](https://zenodo.org/records/20006389) · [Dataset license](https://raw.githubusercontent.com/kai-li-1994/garment-variant-dataset/main/LICENSE-DATA.md) · [Spanish Zara research archive](https://zenodo.org/records/4261101)
- A lawful reviewed export from at least three brands can be imported without an API key. Stage the batch using the provider's canonical group identifiers and evidence for source and complete shell composition. Include retention, display, attribution, withdrawal and approved fields in the source ledger before publication. [Operator runbook](../team/rev04-handoff.md)
- Scento files were fetched from a public pinned Git revision. The perfume JSONL SHA-256 is `695d9e7b5a61bb482ab84e04ae82806ca684bd26fab95b2c8e2931b6d561dfe2`. The pinned manifest also verifies the license and raw material CSV. [Source hashes](rev03/scento-source.json)
- There were no paid runs or remote writes. Production receipts, exact permitted fields, actual reviewer approval, production Mongo IDs/counts, Atlas storage and index usage, and a populated provider-off browser trace must be recorded when the inputs are available.

## Reproduction

Use the staged import and reconciliation commands in the [Rev.04 handoff](../team/rev04-handoff.md). Keep credentials and restricted raw exports outside Git. The production probe requires a known Material DNA query, disabled provider egress and an explicitly chosen database environment. Export the resulting JSON, redact any private reviewer references, and record the actual test and data SHA in this evidence before integration.
