# Platform and Discovery PR draft

Target dev/integration from feat/berra-platform after foundation review, main bootstrap and creation of the reviewed integration ref. Before publishing, fetch and merge the latest integration, run the checks and record that SHA. Reviewers are Cemre and another human. Release branch creation requires the other four module merges.

## Scope

Rev.04 preserves the shared foundation and adds canonical catalogue staging and publication, full-catalogue ranking and pagination, archive metrics and the full licensed Scento ingestion proof. Review the [Rev.04 handoff](rev04-handoff.md), [production evidence](../evidence/catalogue-release.md) and [shared API](../api/data-gateway.md). The PR remains a local review draft until the production catalogue gate and remote authorization are confirmed.

Fashion Discovery includes its own verified-fiber editor and can send a Reverse Alchemy draft to the authenticated Wardrobe. Paginated Material DNA groups matching score inputs in the database and retrieves the requested page's sources on the same snapshot. The test suite compares the grouped path with the existing row ranking, including tied scores, coverage, fiber filters and source modes. [Completion report](../BERRA_COMPLETION_REPORT.md)

## Review

- Verify the baseline lineage and branch ownership.
- Check design version conflicts, historic pins, slot ordering, session expiry and role handling.
- Review the compatibility index and backup procedure. Verify dry-run isolation, atomic budgets and weather cache fencing.
- Review staged file SHA, retailer identity and composition proofs, Atlas counts, source rights and provider-off latency with the licensed corpus before accepting this PR.
- Confirm evidence labels for Met Open Access records, test data and unfinished teammate integrations.
- Require passing checks and human review before any merge.
