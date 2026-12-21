# WALDORF 6.0 and Rev.04 handoff

The platform implementation is on `feat/berra-platform` and targets `dev/integration`. Rev.04 supersedes the Rev.03 release targets. Preserve the current application, `/api/v1`, DTOs, product IDs, design revisions, UI tokens and team module boundaries. The latest evidence and production blockers are tracked in [the release evidence](../evidence/catalogue-release.md).

## Release order

1. Verify the additive migration and tests. Publish the common baseline SHA, integration reference and baseline tag after human review and explicit remote authorization.
2. Review Berra's platform PR into `dev/integration` with Cemre and another human. Record the production catalogue gate before accepting the PR.
3. In order, review and merge Cemre, Çağlar, Deniz and Berkan. At each step, update the feature branch from the current integration branch, run the checks and applicable browser tests, and rerun the integrated checks after the reviewed merge.
4. Once the preceding PRs are integrated, use `feat/berra-release` for I01–I08, public deployment and final evidence. Merge to `main` through a reviewed integration-to-main PR only.

## Operator inputs and configuration

- MongoDB requires a replica set. Keep the Atlas application and test databases separate. Supply `MONGODB_URI` using the deployment secret store and scope the DB user to the intended database. For local development, the documented Docker replica set is sufficient.
- Configure `CLIENT_ORIGIN`, `PORT`, and `TRUST_PROXY_HOPS` on the API, and `VITE_API_BASE_URL` on the frontend. Verify health and ownership on the public FE/BE once deployment is authorized.
- Set `CATALOG_IMPORT_OPERATOR` to the registered admin email. Import rights need a documented source, allowed fields, storage period, public display and attribution terms, withdrawal requirements, market/currency and cost approval. Configure `CATALOG_LICENSED_PROVIDER`, `CATALOG_RIGHTS_REFERENCE`, `CATALOG_ATTRIBUTION`, `CATALOG_STORAGE`, `CATALOG_PRODUCT_HOSTS`, `CATALOG_IMAGE_HOSTS` where licensed, and `CATALOG_STOCK_ALLOWED` only when specifically permitted. Enable `CATALOG_IMPORT_ENABLED` for the approved operation. No API token is needed for lawful local JSON.
- Optional paid sources require `EXTERNAL_REQUESTS_ENABLED`, `PROVIDER_PAID_ENABLED` and their corresponding approved limits. Use the checked inputs and per-provider caps in [server settings](../../server/.env.example). The public provider documentation does not grant retailer publication rights. Obtain the grant and actual account terms before any pilot or charges.
- Use `SCENTO_DATASET_VERSION`, `SCENTO_DATASET_SHA256`, `FRAGRANCE_IMPORT_ENABLED` and `MAX_IMPORT_RECORDS=2000` for the pinned full fragrance import. Use `TEXTILE_IMPORT_ENABLED` and an allowed source for additional textile facts. Environment keys and their placeholder values live in [server settings](../../server/.env.example).
- For live smoke, obtain account-owner confirmation of disabled Gemini billing and sufficient free allowance. Supply the authorized backend `GEMINI_API_KEY`, set `GEMINI_FREE_TIER_MODEL` equal to the reviewed `GEMINI_MODEL`, configure quotas and keep `PROVIDER_PAID_ENABLED` disabled. Open-Meteo requires confirmed usage terms before enabling outbound misses. Restore documented production settings after the separate provider-off verification.

## Operator commands

Run `npm ci` and `npm run check`. Initialize indexes with `npm run migrate:data` on the reviewed target. Inspect the returned old-index name and plan retirement separately if the old compound index conflicts. The default migration preserves records and legacy indexes.

For a reviewed fashion file, run the same file through these three phases.

```sh
npm run import:catalog -- --file approved-batch.json --dry-run
npm run import:catalog -- --file approved-batch.json --stage
npm run import:catalog -- --file approved-batch.json --publish <reviewed-job-id>
```

Use verified main-fabric composition and the retailer's base style ID across color/size/market variants. A reviewable normalized record includes `canonicalId`, `catalogKind`, `identityEvidence`, `shellVerified` and `shellEvidence` in addition to the existing normalized product fields. Keep evidence references free of credentials and personal information. An acquisition pilot checks every permitted market/brand using 10–20 records. Record receipt cost, shell rate, distinct rate and concurrent storage/index figures before approving 100–250-row import batches. Store licensed images as permitted links only. Keep site snapshots separate from live prices.

Prepare the pinned Scento JSON outside the repository with Python 3.

```sh
python scripts/seed/prepare-scento.py --source-dir <download-directory> --manifest docs/evidence/rev03/scento-source.json --date 2026-10-29 --output <normalized-file>
npm run import:catalog -- --kind fragrance --file <normalized-file> --dry-run
npm run import:catalog -- --kind fragrance --file <normalized-file>
```

After approved publication, point the script at the intended Atlas database with all outbound providers disabled. Supply a valid Material DNA request made from a known composition in the archive.

```sh
npm run smoke:catalogue -- --environment production --market GB --match-input <known-match-input.json>
```

Export an administrator reconciliation and the separate browser/network evidence. The catalogue probe records DB counts, index plan, first/last pages, a filter, a known match and timing. The script does not deploy or perform any provider refresh.

## Team contracts

- Cemre consumes `GET /library` and `POST /matches/material`, then exports the agreed renderer. Platform look cards already pin the original FabricSpec through the shared renderer contract.
- Çağlar exports three vision panels. Platform supplies same-origin [Turkish](https://cdn.jsdelivr.net/npm/@tesseract.js-data/tur/4.0.0_best_int/tur.traineddata.gz) and [English](https://cdn.jsdelivr.net/npm/@tesseract.js-data/eng/4.0.0_best_int/eng.traineddata.gz) Tesseract data under `/tessdata`, with [Apache 2.0](../../client/public/tessdata/LICENSE.txt). SHA-256 values are `384ba0dc28040451b7818d7d60e0a88df0d3003fa5a01d713a468779bc3d8c04` and `45b4cb346724ac1774f1c36f42f182b887bcdb28ebe63e6fff90ac41f3fcff91` respectively. The shared DTOs allow optional detector settings, inspection revision, piece quantity and polygon coordinates in mm. The Forensics owner implements persistence and layout semantics before enabling these controls. No provider token or image store is required for local OCR and palette tools.
- Deniz consumes `readPerfumes`, `readNotes`, `readPerfume` and the async `readPermittedCatalogue(kind,ctx)` iterator for the full active version, plus `matchMaterial` and `runAI`. The licensed extract is normalized for ingestion. Deniz owns graph, fragrance matching, Signature DNA, Dorota and approvals.
- Berkan consumes `getWeather` and the existing look list. No independent cache or catalogue adapter is needed.
