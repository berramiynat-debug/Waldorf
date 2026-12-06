# Platform and Discovery PR draft

Target dev/integration from feat/berra-platform after foundation review, main bootstrap and creation of the reviewed integration ref. Before publishing, fetch and merge the latest integration, run the checks and record that SHA. Reviewers are Cemre and another human. Release branch creation requires the other four module merges.

## Scope

Rev.03 migration adds the Database-First gateway, import policy, database cache and AI budgets. Review [the comparison](rev03-assessment.md) and [the handoff](rev03-handoff.md). Earlier B01–B06 and G01–G05 implementation and acceptance notes are in docs/evidence/berra.md and docs/evidence/berra-discovery.md. Core is the shared Git foundation, owner-only design/Revision transactions, Wardrobe, Time Machine, Runway, Textile Library, licensed catalog interface, weighted matching and approved Reverse Alchemy transfer.

## Review

- Verify the baseline lineage and branch ownership.
- Check design version conflicts, historic pins, slot ordering, session expiry and role handling.
- Review the compatibility index and backup procedure. Verify dry-run isolation, atomic budgets and weather cache fencing.
- Review catalog request and rights gate with actual provider account before enabling.
- Confirm evidence labels for Met Open Access records, test data and unfinished teammate integrations.
- Require passing checks and human review before any merge.
