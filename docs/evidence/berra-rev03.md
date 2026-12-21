# WALDORF Rev.03 delivery evidence

## Scope and Git

The migration starts from `e4d11153fee130ab083e978dda6b06e32105097d` and was verified on code `854974c2eaba3eac9b780c4da347bffcdcf7f17e`. The earlier local main foundation and its archive records were preserved. The active branch is `draft/berra-platform`. A read-only remote check returned no refs. No remote writes, merges or deployment were performed.

- [Assessment](../team/rev03-assessment.md)
- [Architecture, MongoDB, indexes and API changes](../api/data-gateway.md)
- [Import commands and owner handoff](../team/rev03-handoff.md)
- [Course mapping](../course/berra-rev03.md)
- [Changed file inventory](rev03/changed-files.txt)

## Observed automated checks

- A fresh local clone at the tested SHA completed `npm ci --prefer-offline --no-audit --no-fund` and `npm run check` with the same 20 and three test results. [Clean clone output](rev03/clean-check.txt)

- `npm run check` with Node 22.22.0, Vitest 5.1.2 and MongoDB 8.0.12. Lint, **20 service and algorithm tests**, production client build and **3 contract tests** passed. [Command output](rev03/check.txt)
- `npm run test:e2e -- --trace off` with Microsoft Edge and an isolated replica set. **6 browser scenarios** passed. [Command output](rev03/edge.txt)
- The client bundle scan found zero server key names or vendor API endpoints. This scan checks the compiled bundle, not merely the environment example.
- The first parallel run failed with insufficient free disk space for MongoDB indexes. Only earlier test-owned scratch data was cleared. The sequential rerun passed. Mongo's test teardown emitted a Windows socket reset on some successful runs. The existing Vite bundle-size and dependency annotation warnings did not fail the build.

The tests exercise the existing authentication, Wardrobe and revision rules, preserved Product IDs under the compatibility index migration, source-rights gate, zero-write preview, bulk import idempotency, invalid and unknown composition, DB-only browse and matching, paginated ranking, exact FabricSpec transfer, library and fragrance reads, weather freshness/lease/429/retry, and AI quota, consent, isolation and no mutation replay. Paid adapters and model quota simulations use explicit test fixtures. No fixture is installed by production startup.

In a separate administrator REST smoke with an isolated product fixture and outbound calls disabled, dry-run returned HTTP 200 and created zero jobs. The commit created one record from duplicate input, reusing the job on repeat. The privileged withdrawal returned 204 and the public detail subsequently returned 404. [Observed product REST results](rev03/catalog-http-smoke.json)

## Verified public sources and smoke tests

- Open-Meteo returned HTTP 200 for the Istanbul forecast through the actual shared gateway. A second identical lookup returned the original data and timestamp from MongoDB. Upstream request count was **one** across the pair. This was the bounded non-commercial educational smoke. [Gateway trace](rev03/weather-live.json) · [Terms](https://open-meteo.com/en/terms)
- The Scento release at `086769ecf1add770ea6646bd4d88d39f0e7cddeb` exposed the CC BY 4.0 license and all three checked data files. The CLI dry-run created **zero jobs**. The licensed one-record smoke then imported **one perfume and seven notes** into an isolated MongoDB with outbound requests disabled. The second import reused the same job. The example uses the source’s reported collection **day** (29 October 2026) encoded as an ISO date at midnight UTC. The source lists no time of day. Full dataset normalization and feature adoption remain Deniz’s handoff. [Pinned source evidence](rev03/scento-source.json) · [Observed import](rev03/scento-import-smoke.json) · [Source attribution](https://github.com/Scento-com/perfume-dataset#license-and-attribution)
- The shipped textile snapshot contains 14 Wikidata fibers and 20 Met samples. Startup only adds it to a database missing a prior Textile Library. The current browser captured the MongoDB-backed response for Met record 227752. [Network result](rev03/library-network-record.json) · [Library 360](rev03/library-360.png) · [Library 1440](rev03/library-1440.png)

## Pending gates

Apify/Reef retailer payloads, product retention/display and image rights, authorized spending and account quota were not supplied. The corresponding retail providers remain disabled by default. Gemini live tool and multimodal smoke needs GEMINI_API_KEY, GEMINI_MODEL, explicit account approval and bounded run/token budgets. The optional AI cache is disabled by default. The remaining owners’ modules, public Vercel/Render/Atlas checks and official submission depend on the reviewed baseline and merge sequence.

The next Git operation is review of the additive local migration diff. Choose the approved common SHA after review. Follow the Rev.03 foundation and integration order before publishing the platform PR.
