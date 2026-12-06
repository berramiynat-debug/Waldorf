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

## Verified local code and acceptance

The clean checkout verified code commit `9d2ab5a15ec62b968f6f6756ce278c3297b263b6` on the existing `draft/berra-platform` branch. Its Rev.04 migration starts from `fbe37cab5d73084439f412b9ef8e1719ddc01d81`. The official reviewed baseline and remote integration reference remain pending. [Changed files](rev04/changed-files.txt)

| Verification | Result |
| --- | --- |
| Clean `npm ci --no-audit --no-fund --prefer-offline --fetch-retries=1`, then `npm run check` | 517 packages installed. ESLint and Vite build passed. All 22 unit/integration tests and 3 contract tests passed. The pinned ESLint version generated a support notice. Rollup reported dependency annotations and a large main bundle. [Command output](rev04/clean-check.txt) |
| `npm run test:e2e -- --trace off`, installed Edge | 6 passed. The suite verified owner workflows, fabric/scent persistence, immutable pins, collection ordering, keyboard/focus, library and discovery layout, catalogue ACL and Reverse Alchemy. It used an isolated MongoDB replica set. [Browser log](rev04/edge.txt) |
| Browser artifacts | [Discovery at 360 px](rev04/discovery-fixture-360.png), [Discovery at 1440 px](rev04/discovery-fixture-1440.png), [fixture network JSON](rev04/discovery-fixture-network.json), [verified library network JSON](rev04/library-network-record.json), [Digital Passport](rev04/digital-passport.pdf) and [Runway lookbook](rev04/waldorf-lookbook.pdf). The PDFs were rendered and inspected for Turkish glyphs, coverage and the shared palette. |
| Release-scale logic in the test DB | The test ranks 5,002 fixture records and finds the best match beyond the former 5,000 cap. The first and last pages contain 20 and 2 records. Tests also cover brand/category counts, unknown shell, currency and fiber exclusion, approved publication, expired job recovery, cross-provider and variant deduplication, identity conflict rollback and historic stock. The fetch spy and counter both remain at zero during catalogue reads. |
| `WALDORF_WEATHER_SMOKE=true node scripts/smoke/weather.js` | A single real Open-Meteo forecast request for Istanbul returned HTTP 200. The repeat was a MongoDB cache hit with the original timestamp and zero additional calls. Live Gemini confirmation and teammate integration remain pending. [Live response](rev04/weather-live.json) |
| Secret scan | No known cleartext credential signatures matched in the clean frontend bundle, the added Git patches or the evidence JSON/text. [Scan result](rev04/secret-scan.txt) |

The local evidence covers Berra's owned platform and gateway changes. Production G-T02 and G-T05, live B-T07, integrated I01–I08 and R1–R4 remain open. New documents cannot establish production account permission or data publication rights. The [operator handoff](../team/rev04-handoff.md) records the exact inputs and sequential approval steps.
