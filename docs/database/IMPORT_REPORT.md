# Import report and commands

The first import receipts record the pinned source checksums, raw/normalized counts and reruns of the original source batches. The master run reuses completed data and adds the missing application reference and approved fashion source. [First import evidence](../evidence/atlas-import-2026-12-09.json) · [Master evidence](MASTER_ATLAS_VERIFICATION.json)

Load `MONGODB_URI` into a private process or use `node --env-file` with the existing private file. Use explicit `--apply` for approved writes. These are the direct script invocations used by the operator.

```powershell
python -B scripts/seed/prepare-scento.py --source-dir .waldorf-import/scento --manifest docs/evidence/rev03/scento-source.json --date 2026-10-29 --output .waldorf-import/master-scento-normalized.json --reference-output .waldorf-import/master-scento-reference.json
python -B scripts/seed/prepare-abo.py .waldorf-import/abo-listings.tar .waldorf-import/abo-reviewed.json
node --env-file="$atlasEnv" scripts/seed/complete-atlas.js --scento-reference .waldorf-import/master-scento-reference.json --abo-product .waldorf-import/abo-reviewed.json
node --env-file="$atlasEnv" scripts/seed/complete-atlas.js --apply --scento-reference .waldorf-import/master-scento-reference.json --abo-product .waldorf-import/abo-reviewed.json
node --env-file="$atlasEnv" scripts/smoke/atlas-browser.js
```

The same master entry point is available as `npm run db:complete -- <options>` when the process already has the Atlas URI. Use `--weather` with an approved non-commercial write run for a bounded free weather probe. Use `import-atlas.py inventory --mode verify` for read-only source joins, index inventory and required-field checks. The source archive and normalizer commands can be rerun with their original verified files. [Raw ingestion and reconciliation](../api/atlas-import.md)
