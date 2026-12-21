# WALDORF 6.0 catalogue release evidence

The 2026-12-13 reconciliation verified **32,801 eligible products across three brands**, 23 categories, 12 fashion fibers, 14 attributed library fibers and 20 traceable samples. Overall production acceptance still has open latency, owner module and reviewed integration gates. [Current read-only receipt](atlas-read-only-2026-12-13.json)

## Atlas application verification on 2026-12-15

Tested Platform `4f980271d721fe704d183dd81d0d060f65450ab5` against the existing `waldorf` database from the Windows checkout. The application principal is restricted to one cluster and has only `readWrite` on `waldorf`. Its URI is local to the backend and excluded from Git. The new application connection resolves the earlier authentication failure for this checkout. Deployment credentials were not changed.

- From `server`, `node --env-file=.env --input-type=module -` used `config().mongoUri` and `connectDb` with automatic collection creation and indexing off. The replica-set check and ping passed. `connectionStatus` confirmed the role and `products.countDocuments({}, {hint: '_id_'})` returned 39,667 market rows. The distinct eligible style count comes from the separate 13 December reconciliation.
- From the repository root, `$env:PLAYWRIGHT_CHANNEL='msedge'` followed by `node --env-file=server/.env scripts/smoke/atlas-browser.js` exited 0. Edge observed HTTP 200 for markets, library, the GB fashion list filtered to The Drop and the selected product. The user-approved 95% modal and 5% elastane draft reached Fabric Studio. The test blocked writes and saw no outbound browser requests.
- From the root, `node --env-file=server/.env --input-type=module -` called `matchMaterial` with external and paid providers disabled. The test used GB, fashion, 95% modal, 5% elastane, plain structure, solid #333333, null use and a dress model. With default weights and the single product `6b194908108f0c731a6fd6c3`, composition scored 100, the other four dimensions were unknown and coverage was 0.50. The row appeared in `lowCoverage`. With composition weight 100, all other weights zero and no product or page restriction, the service evaluated 25,667 candidates and returned 50. The reference was the sole 100-point result in that page.

No application data was modified. Write capability was checked through role metadata only. Hosted latency, live provider verification, review and release remain separate. The [Forensics owner's subsequent trial](https://github.com/berramiynat-debug/Waldorf/blob/8e48d14d2a718c855946f54c71a22f4f4393e681/docs/evidence/caglar.md) reports nine passing browser tests including the corrected room title. That trial predates the full team merge.

## Platform verification on 2026-12-15

Platform code `58367bf950ca4279d662f7e7bebefb3c0eb768ae` includes integration base `e87cb51c91c4a6dee922d55b48842d05bc49ce9d`. Local runs used Windows, Node 24.16, an isolated MongoDB 8.0.12 replica set (`MONGOMS_SYSTEM_BINARY` pointing to the local test binary and `MONGOMS_RUNTIME_DOWNLOAD=false`) and `PLAYWRIGHT_CHANNEL=msedge`. CI uses the Node version in `.nvmrc` and Chromium.

| Command | Observed result |
| --- | --- |
| `GITHUB_HEAD_REF=feat/berra-platform DIFF_BASE_SHA=e87cb51c91c4a6dee922d55b48842d05bc49ce9d node scripts/check-ownership.js` | Passed against the integration base. |
| `npm.cmd run check` | ESLint and production build passed. 31 unit and integration tests in seven files and five contract tests in one file passed. Local disk pressure required a temporary test-only MongoDB disk threshold override. The final weave fixture was linted again with `node node_modules/eslint/bin/eslint.js tests/e2e/loomtrace.spec.js`. |
| `npm.cmd run test:e2e -- --timeout 75000 --trace off --output test-results/platform-final` | Eight passed. The standalone run skipped the Loomtrace scenario because Forensics is absent. A first attempt timed out during Vite startup. Both test servers now have a 120-second startup allowance. |
| `node node_modules/@playwright/test/cli.js test --config preview.config.js tests/e2e/loomtrace.spec.js --trace off --output test-results/loomtrace-final` | One integrated Edge scenario passed. A synthetic woven swatch produced a defect candidate. The test approved it, saved and scored the inspection, reopened it, planned a cut and exported a linked fabric passport. |

The integrated preview was a temporary copy with Material `0c006867eba021bc4aa76175085aa1b7dc4ce865` and Forensics `9a09a3ac753fbe2b0d94d0b7d429b89d64a0fdd4` overlaid on Platform. It served `node node_modules/vite/bin/vite.js build client` output and the isolated test API together at `http://127.0.0.1:3000` using a temporary Playwright config. Seven scenarios passed in the initial combined run. The room test expected the Forensics H1 and received Loomtrace. The new scanner scenario initially used a flat swatch that the detector rejected and passed separately after adding texture. No shared heading assertion was removed. The Forensics owner needs to correct the heading before the combined suite can pass.

PDF text extraction verified the Turkish design name, roll `E2E-ROLL-1`, score, cut utilization and unplaced count. The Reverse Alchemy PDF showed both compositions and the modification notice. These synthetic results do not measure real-photo accuracy.

Earlier totals describe separate revisions. The [clean install log](rev04/clean-check.txt) covers 22 tests at `9d2ab5a`, the [9 December draft](../BERRA_COMPLETION_REPORT.md) records 24, and the 13 December run below covers 26 at `81cd9e4`. The current count is 31 plus five contract tests.

The read-only application connection probe (`node --env-file=<private-project-env> --input-type=module -`, automatic index and collection creation disabled) failed at Atlas authentication with code 8000. No Atlas writes or paid provider requests were made. The last successful catalogue reconciliation remains dated 13 December. The subsequent application check above resolved the local connection issue. Deployed latency, live free-tier provider validation, required human reviews and ordered module integration remain open.

## Pre-integration verification on 2026-12-13

Atlas connector queries replayed the published eligibility, fragrance and import-job checks against the `waldorf` database. The active CC BY 4.0 Scento version reconciled 1,479 perfumes, 420 notes and 160 publisher houses. The measured textile archive contained 12,563 samples, with 10,224 source-linked compositions. The reviewed The Drop record still reported 95% modal and 5% elastane with consistent source identifiers. The GB listing used `product_archive_market_v4` and returned 20 rows after examining 20 documents. The Atlas database received zero writes. [Queries and results](atlas-read-only-2026-12-13.json)

The verified code SHA is `81cd9e429fd326f84f99d85c1cf22ade7a623035`. Local checks used Node 22.22.0, an isolated MongoDB 8.0.12 replica set and Edge.

| Command | Result |
| --- | --- |
| `npm test -- server/src/services/data/gateway.test.js` | 11 passed. The new regression detects zero-valued fiber entries and blank shell evidence in the catalogue acceptance report. |
| `npm run check` | ESLint, build, 26 unit and integration tests and 3 contract tests passed. |
| `npm run test:e2e -- --timeout 60000 --trace retain-on-failure --output <temporary-directory>` | 8 Edge scenarios passed. |
| `npm audit --omit=dev --audit-level=high --package-lock-only` and `npm audit --audit-level=high --package-lock-only` | Both reported zero vulnerabilities. |

Atlas rejected the workstation application's configured connection at authentication (code 8000). The provider-off API and browser checks against Atlas still need an authorized application connection. The measured Atlas index execution is a database-level sample. Deployed p95, live free-tier Gemini verification and final integration remain open.

## Independent read-only reconciliation on 2026-12-09

Atlas returned 39,667 eligible market rows and 32,801 distinct canonical styles across H&M, Uniqlo and The Drop. The query required documented identity and shell evidence, a live retention window, source rights and matching identifiers, one complete shell, and unique verified fiber IDs with positive percentages totaling 100%. The eligible styles cover 23 categories and 12 fibers. The source register links the Zenodo and ABO publication evidence. [Queries and results](atlas-read-only-2026-12-09.json) · [Source manifest](../database/SOURCE_MANIFEST.json)

The active Scento release returned 1,479 perfumes and 420 notes. The pinned publisher collection contained 160 houses. The verified Textile Library returned 14 attributed fibers and 20 distinct sample sources. All 161 import jobs were completed. The reconciliation made zero Atlas writes. The published fashion rows omit color, price and structure. These fields remain unknown in the catalogue. [Queries and results](atlas-read-only-2026-12-09.json)

For the 25,667 GB fashion candidates, grouping identical scoring inputs reduced the ranking data from 18,543,976 to 902,871 BSON bytes. The projected row scan used 7,534,739 bytes. Paginated matching reads source evidence for returned hits from the same MongoDB snapshot. The byte counts exclude cursor framing, compression and the page source read.

Each series of twenty provider-off requests from the local workstation to Atlas returned the expected 100-point composition for The Drop's archived product. The grouped scan measured 885 ms p50 and 1,052 ms p95 after local checks finished. The run during local checks measured 1,123 ms p50 and 2,596 ms p95. The preceding projected row scan measured 6,863 ms p50 and 8,629 ms p95. The two-second deployed p95 remains open. The read-only Edge probe independently verified the live catalogue and the 95% modal and 5% elastane draft transfer. [Queries and raw observations](atlas-read-only-2026-12-09.json)

## Initial Atlas import on 2026-12-09

The target was the `waldorf` database on the existing Free `waldorf-cluster` replica set. The initial inventory returned 4,565 documents across seven collections and 4,617,685 logical BSON plus index bytes. The checkout started at `f29de8af382771cc713296fdfd1e58257a141b92` on `draft/berra-platform`. Human integration review is pending. [Atlas import schema and operator commands](../api/atlas-import.md)

| Source or check | Observed result |
| --- | --- |
| Li and Walther, Zenodo version 1.0.0, CC BY 4.0 | All 47,522 publisher JSONL rows and 47,410 normalized market/style/color keys reconciled. The normalized rows link to all 47,522 archive IDs with zero dangling, duplicate or missing links. The 112 additional observations sharing a key remain traceable. [Zenodo record](https://zenodo.org/records/20006389) |
| Ahmed, Mendeley version 1, CC BY 4.0 | All 12,569 CSV observations and 12,569 raw workbook observations reconciled. The CSV has 38 columns and produces 12,563 distinct normalized samples, including links to the six repeated observations. Exactly 10,224 normalized samples have a complete, traceable workbook composition. The other 2,339 have unknown percentages. All 30 older technical samples matched their corresponding CSV records. [Mendeley record](https://data.mendeley.com/datasets/vs2vjzkw5h/1) |
| Zara research | The published item file has 276 IDs, compared with 277 in the description. Atlas had 215. The 61 source-backed additions brought it to 276 with zero publisher identity or component mismatches. The collection stays research-only. [Zara record](https://zenodo.org/records/4261101) |
| Scento, pinned CC BY 4.0 release | The legacy collections reconcile 1,479 perfumes, 420 notes and 160 houses with the publisher. The active application release reconciles 1,479 perfumes and 420 notes with zero dangling note links. The publisher leaves 91 complete note pyramids unrecorded. The same job ID was reused on the second import. [Scento source manifest](rev03/scento-source.json) |
| Textile Library | Active application reads returned 14 verified fibers and 20 traceable samples. The separate legacy collection has 21 observed fiber labels and no verified technical properties. [Source ledger](source-ledger.md) |
| Fashion application catalogue | The gateway completed 159 batches covering 39,666 eligible market/style records. The release check counted 32,800 distinct retailer styles, 2 brands, 22 clothing categories and 12 verified main-fabric fibers. All required fields were present. Published-source exclusions were 2,468 styles without a confirmed full main fabric, 1,182 sets, 45 conflicting variant compositions and one conflicting category. |
| Provider-off reads | Material matching examined 14,000 AU and 25,666 GB products and returned three ranked matches in each probe. The first page used `product_archive_market_v4` in both markets. The probes made zero outbound provider calls. |
| Final Atlas inventory | 189,211 documents in 24 collections. Logical BSON and indexes occupied 297,046,577 of the 500,000,000-byte conservative Free budget, leaving 202,953,423 bytes. [Machine-readable verification](atlas-import-2026-12-09.json) |

The initial import covered H&M and Uniqlo in GB and AU. The subsequent approved ABO import added The Drop and met the three-brand threshold. The Zara research file supplies archival item codes and omits the retailer style ID and item URL required by Rev.04.

The first full-corpus reconciliation reached Atlas Free's sort memory limit with MongoDB code `292`. The product schema and live Atlas collection now include `product_archive_release_v4` on `source.fetchedAt` descending and `_id` ascending. The index supports the existing across-market release sort.

### Test commands

| Command | Result |
| --- | --- |
| `python -B <attached WALDORF_zenodo_import.py> --file <verified local JSONL>` | The supplied script's dry run accepted 47,522 observations and publisher MD5 `897e53b6c305065ee1f2ba2e13a2af95`. The repository importer handles the live run, idempotency, logical capacity and normalized projection. |
| `python -B scripts/seed/import-atlas.py zenodo --file <verified JSONL> --mode verify --env-file $atlasEnv` | Compared all 47,522 archive documents and 47,410 normalized documents against the pinned source. |
| `python -B scripts/seed/import-atlas.py knitting --file <verified Mendeley ZIP> --mode apply --env-file $atlasEnv` | Second run matched 12,569 archive and 12,563 normalized records and inserted zero documents. |
| `python -B scripts/seed/import-atlas.py knitting-workbook --file <verified Mendeley ZIP> --mode verify --env-file $atlasEnv` | Matched all 12,569 workbook and 10,224 composition documents against the pinned files. |
| `python -B scripts/seed/import-atlas.py zara --source-dir .waldorf-import --mode verify --env-file $atlasEnv` | All 276 source IDs and all component percentage signatures matched. |
| `node --env-file="$atlasEnv" scripts/seed/activate-atlas-catalogue.js fragrance --file .waldorf-import/scento-normalized.json --apply` | Repeated activation reused the completed job. All active perfume and note counts and references reconciled. |
| `node --env-file="$atlasEnv" scripts/seed/activate-atlas-catalogue.js fashion --apply` | Gateway preview, staging and publication recorded 159 completed jobs. Two additional operator runs covered `--start-batch 55 --end-batch 107` and `--start-batch 108 --end-batch 159`. Reapplying `--start-batch 1 --end-batch 1` reused its completed job and added zero records. |
| `node --env-file="$atlasEnv" scripts/seed/activate-atlas-catalogue.js verify` | After the release sort index was added, the cross-market release report and both indexed market read and match probes passed. |
| `python -B scripts/seed/import-atlas.py inventory --mode verify --env-file $atlasEnv` | Counted each live collection, checked archive links, checked all required fields in the published rows and measured logical storage. |
| `npm.cmd run check` | ESLint, 22 unit/integration tests, the Vite build and three contract tests passed. The build retained the existing bundle-size and dependency annotation notices. |
| `npm.cmd run test:e2e -- --trace off` | Six isolated Edge scenarios passed. |

The local MongoDB test runner used the official Windows `mongod.exe` 8.0.12 from the publisher ZIP with verified ZIP CRC. The original full ZIP download hit the local disk limit. The second successful test settings used `MONGOMS_SYSTEM_BINARY`, `MONGOMS_RUNTIME_DOWNLOAD=false` and an ignored Node preload setting `indexBuildMinAvailableDiskSpaceMB=32` on the temporary local replica set only. Edge used `PLAYWRIGHT_CHANNEL=msedge`. Atlas was isolated from all test records.

## Earlier isolated baseline evidence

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

## 2026-12-10 remediation

The remediation adds stricter evidence checks for Material DNA and Reverse Alchemy. The attempt to reverify products and technical samples against Atlas stopped at the TLS handshake. The documented production thresholds still require evidence against the reviewed deployment. [Remediation and verification record](../audit/WALDORF_BERRA_REMEDIATION.md)


## 2026-12-21 local Platform review follow-up

Platform PR base: 4f980271d721fe704d183dd81d0d060f65450ab5. Local code patch SHA-256: d3ac40ef2dfb49baf37672a651fb6141a2f3fba58ed536eb51fac0fec9610f64. The changes address the [design write review](https://github.com/berramiynat-debug/Waldorf/pull/3#issuecomment-7905610247) using the four rules present in [Material at bbf720e](https://github.com/berramiynat-debug/Waldorf/blob/bbf720ee8d6fa4e83f4184df58379d25645863c5/server/src/modules/material/index.js). They verify permitted fibers in the active Textile Library, retain historic reads, forward the Runway preset, document the Discovery product URL and visit Climate Couture after sign-in in the shared browser suite.

Windows Node 22.22.0, ephemeral MongoDB 8.0.12 and installed Edge. Test MongoDB used the local system binary with downloads disabled and the index-build minimum lowered to 32 MiB through a scratch-only preload. All mutation tests used test records.

| Command | Result |
| --- | --- |
| npm ci --offline --no-audit --no-fund with MONGOMS_DISABLE_POSTINSTALL=1 | 520 packages installed. Used the local cache. |
| node node_modules/vitest/vitest.mjs run --configLoader runner server/src/modules/platform/tests/archive.test.js | 14 passed, including six regression cases across create, update and restore. |
| npm.cmd run check | Lint, 37 unit/integration tests, Vite production build and five contract tests passed. Rollup reported the existing third-party Zod annotation warnings. |
| npm.cmd run test:e2e -- --trace off --output test-results/predeploy-browser with PLAYWRIGHT_CHANNEL=msedge | Seven passed. The new product deep link and the signed-in Climate shell passed. Loomtrace was skipped on the standalone Platform branch. One Reverse Alchemy scenario exceeded the 30-second default after PDF export. |
| npm.cmd run test:e2e -- --grep 'manual discovery and reverse drafts' --timeout 75000 --trace off --output <isolated-output> with PLAYWRIGHT_CHANNEL=msedge | The first retry hit local disk exhaustion before test setup. After removing the disposable duplicate dependency installation, the same scenario passed in 24 seconds on the patched Platform worktree. |

These results describe the earlier scratch patch. The Platform review candidate keeps the existing signed-out `/climate` foundation assertion. Climate access and saved-design empty-state behaviour remain tracked on [Climate PR #5](https://github.com/berramiynat-debug/Waldorf/pull/5).

### Atlas application replay on 2026-12-21

The read-only replay used Node 22.22.0 and the published Platform code `4f980271d721fe704d183dd81d0d060f65450ab5`. The Atlas connector reported the Free cluster as active and listed 32 collections in `waldorf`. The workstation application probe used the existing backend environment with both provider flags disabled and automatic index and collection creation disabled. It exited 1 with `MongooseServerSelectionError`. All three replica-set member connections returned `ERR_SSL_TLSV1_ALERT_INTERNAL_ERROR` during negotiation. The application made no data writes. The full provider-off smoke and hosted p95 remain open for release.
