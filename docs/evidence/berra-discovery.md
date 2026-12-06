# Discovery evidence · 6 December 2026

Rev.04 supersedes the delivery targets below. See [current catalogue-release evidence](catalogue-release.md).

| Acceptance | Observed evidence |
| --- | --- |
| G-T01 | Fourteen Wikidata fiber entities and twenty Met Open Access textile fragments are in the curated snapshot. The Met live search and object calls returned HTTP 200 and confirmed object 227752 as public domain. See met-source-records.json, met-live-smoke.json and source-ledger.md. Published GSM and composition percentages remain null where the evidence contains no measurement. |
| G-T02 | **Live retailer catalog blocked.** Apify public actor metadata and the build input schema returned HTTP 200. Build 1.0.20 and the Zara TR cap fields are shown in apify-input-proof.json. No provider account key, approved spend, or permission to publish/cache Zara records was supplied. No charged run, actual product payload or second brand is asserted. Reef is also gated by account and rights. |
| G-T03 | The matcher verifies 100 for identical composition, 0 for disjoint composition, and 93.53 at 85% coverage for the booklet example. Test inputs verify missing shells, currency, hard exclusion, and ID tie breaks. |
| G-T04 | The isolated Playwright fixture checks lining/shell, explicit approval, exact transfer, persisted draft and unchanged product DTO. A live authorized retailer record is pending. |
| G-T06 | Real source Network JSON and responsive captures are part of the browser evidence. Vision mounting uses Çağlar’s named exports. The feature stubs display their status while the teammate implementations are pending. Deniz can call the exported matchMaterial(input,ctx). |

Reproduce the open provider call with `node scripts/smoke/met.js`. Reproduce local logic with `npm run check` and the test-database browser suite with `npm run test:e2e`. The browser suite uses a catalog row marked “Test-only jacket,” independent from the open-access textiles and any future verified retailer import. The public library snapshots contain source-backed material metadata. Production has no retailer fixture.

The upstream Met v1 search returned 410 during source investigation. The working retrieval uses the documented v1.1 search and v1 object endpoints.

- [The Met public record 227752](https://www.metmuseum.org/art/collection/search/227752)
- [The Met Collection API](https://metmuseum.github.io/)
- [Apify actor input](https://apify.com/sian.agency/inditex-product-scraper/input-schema)
- [ReefAPI Zara reference](https://reefapi.com/docs/zara)
