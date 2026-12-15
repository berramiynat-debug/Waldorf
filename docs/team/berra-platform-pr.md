# Platform and Discovery PR draft

Target `dev/integration` from `feat/berra-platform`. The reviewed integration baseline is `e87cb51c91c4a6dee922d55b48842d05bc49ce9d`. Before publishing, fetch and merge the latest integration, run the checks and record that SHA. Reviewers are Cemre and another human. Release branch creation requires the other four module merges.

## Scope

Rev.04 preserves the shared foundation and adds canonical catalogue staging and publication, full-catalogue ranking and pagination, archive metrics and the full licensed Scento ingestion proof. Review the [Rev.04 handoff](rev04-handoff.md), [production evidence](../evidence/catalogue-release.md) and [shared API](../api/data-gateway.md). The 2026-12-13 read-only Atlas reconciliation confirms the production catalogue data gate. The platform can proceed to draft review with the recorded remote authorization. App-to-Atlas smoke, hosted acceptance and human review remain pending.

Fashion Discovery includes its own verified-fiber editor and can send a Reverse Alchemy draft to the authenticated Wardrobe. Paginated Material DNA groups matching score inputs in the database and retrieves the requested page's sources on the same snapshot. The test suite compares the grouped path with the existing row ranking, including tied scores, coverage, fiber filters and source modes. [Completion report](../BERRA_COMPLETION_REPORT.md)

## Verification before review

Code `58367bf950ca4279d662f7e7bebefb3c0eb768ae` passed ownership checks, ESLint, the production build, 31 unit and integration tests and five contract tests. Eight standalone Edge scenarios passed and one required the Forensics module. See the [15 December results](../evidence/catalogue-release.md) for commands, the separate integrated Loomtrace and PDF check, and the outstanding Forensics heading.

Review the bounded Material DNA response, catalogue facet cache, import authorization and timeout, composition changes, owner-scoped inspection and cut-plan links, and offline OCR files. The exact ranking still evaluates the filtered candidate set. Measure deployed p95 before release. Atlas rejected the local application connection with code 8000. Repeat the provider-off smoke with a valid backend connection before PR acceptance.

## Review

- Verify the baseline lineage and branch ownership.
- Check design version conflicts, historic pins, slot ordering, session expiry and role handling.
- Review the compatibility index and backup procedure. Verify dry-run isolation, atomic budgets and weather cache fencing.
- Review staged file SHA, retailer identity and composition proofs, Atlas counts, source rights and provider-off latency with the licensed corpus before accepting this PR.
- Confirm evidence labels for Met Open Access records, test data and unfinished teammate integrations.
- Require passing checks and human review before any merge.
