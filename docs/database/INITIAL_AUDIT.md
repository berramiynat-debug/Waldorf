# Atlas initial audit

At the start of the master completion task, the live `waldorf` database held **189,211 documents in 24 collections**. Atlas returned **297,284,145 logical BSON plus index bytes**. The audited application release had 39,666 fashion records, 47,522 Zenodo source observations, and 47,410 normalized color keys. The original seven collections remained present. The earlier 4,565-document inventory predates the first import. [First import evidence](../evidence/atlas-import-2026-12-09.json)

The initial read connected with the existing private Atlas SRV configuration. `import-atlas.py inventory --mode verify` checked all Zenodo, knitting and workbook reference links, the 30 older knitting records, indexes and required fashion fields. The attachment importer had already passed its source count and MD5 dry run. The prior full replay verified document content and the current Atlas audit confirmed all expected archive IDs. The complete archive and valid projections need no repeat download or write.

The worktree started on `draft/berra-platform` at `f29de8af382771cc713296fdfd1e58257a141b92` with the previous Atlas import edits still pending. The only other local branch was `main`. Remote bootstrap, reviewed integration and feature publication have their own human gates. [Ownership and review](../team/OWNERS.md)

The review used the final proposal PDF pages 43–46 at SHA-256 `10251f400a59e25d481b597958b63294b9eee0f7021416c23955ffa8c85f33d6` and the Rev.04 team handbook at `b44ecde238596afe3205dfb6cc4e1e50f61c53af11bdaa7d237bb78ab46a10d0`. It also checked the Express routes, shared Zod DTOs, Mongoose indexes, workspace manifests and prior import logs.

At audit, the app had complete active perfume/note and textile library data. Fragrance house details, deterministic graph coverage and the technical knitting read contract needed verification. `weatherCache`, `providerUsage`, `aiRuns` and `aiCache` were provisioned and empty. The existing application auth/archive models were absent from Atlas. The Forensics, Climate and Scent AI route modules were owner-controlled stubs in this checkout.

The migration uses additive collections and indexes from the current model exports, reads active releases by their pinned version and applies only declared versioned reference data. Existing archive IDs, licensed product IDs and user references remain usable.
