# Waldorf Atlas source imports

The operator scripts target the `waldorf` database on the existing Free Atlas replica set. The research collections have no public REST routes. Application reads continue through the Rev.04 data gateway and shared DTOs.

## Collections and source joins

| Collection | Identity and content | Query indexes besides `_id` |
| --- | --- | --- |
| `garment_variants_zenodo_v1` | `zenodo-20006389-v1:<JSONL line>`. Original published observation and source attribution. | `sourceLine` |
| `garment_variants_normalized_v1` | Hash of brand, source region, parent product ID and color. `sourceLineIds` references all source observations in the same order as `observations`. H&M uses `gb` and Uniqlo uses `uk` for the UK market, represented as GB in the normalized collection. | `market, brand, parentProductId` |
| `knitting_rows_mendeley_v1` | `mendeley-knitting-v1:<CSV data row>`. All 38 CSV fields as source text and publication attribution. Row one follows the CSV header. | `sourceRow` |
| `knitting_samples_normalized_v1` | `knitting-sample-v1:<SHA-256 of canonical CSV field values>`. Technical values, composition label, reported fiber names and all contributing archive IDs. Identical CSV rows share one sample. | `construction, gsm` and `fiberIds, gsm` |
| `knitting_workbook_mendeley_v1` | `mendeley-knitting-workbook-v1:<worksheet row>`. Original 21-column production rows. Excel date cells use their decoded ISO representation. | `worksheetRow` |
| `knitting_compositions_mendeley_v1` | Shares the normalized sample `_id`. `workbookRowIds` traces each complete verified percentage vector to the original worksheet. Join by `_id` with the normalized sample. | `compositionPercentages.fiberId` |
| `fashion_products_zara_research_v1` | `zara-research:<item_code>`. Research-only historical rows. Missing items receive source attribution and public display stays disabled. | `sourceDataset, productId` |
| `products` | Rev.04 `Product` records. The published research projection uses one retailer parent ID per brand and market. App product ObjectIds come from the gateway. | Identity, market, category and composition indexes plus the cross-market `product_archive_release_v4` sort index |
| `perfumes`, `fragranceNotes`, `catalogueMetadata` | Existing gateway versioned models. `catalogueMetadata/fragrance:scento` selects the active source fingerprint. The original source collections still hold perfume house and other source fields. | Existing version/ID and query indexes |
| `textilelibraries` | Existing `verified-v1` library snapshot. The app exposes source-attributed Wikidata fibers and Met samples through its existing Library DTO. | `_id` |

Normalized garment observations retain the source component name, path, class, material label, percentage and reported recycled percentage. The product gateway projection accepts a single reported main fabric per observation, a complete 100% vector over verified library fibers, and agreement across each market and style's observations. It excludes garment sets and conflicting source categories. It includes source URLs, dates and attribution and leaves market facts absent when the data does not supply them. Cross-market release deduplication uses the existing canonical brand and parent identity.

Knitting GSM is in g/m². Stitch length is in mm, yarn linear density in tex, diameters in inches and machine gauge is needles per inch. Optional nonnumeric observations remain null in the typed collection. Construction and fiber names map from published labels. The CSV composition column gives categories, so percentages in the sample document are null. The joined composition collection uses explicit worksheet percentages only. The source files must agree on lot, color, machine diameter/gauge, GSM, three shift values and shift total at the corresponding row. Conflicting workbook labels, an unresolved fiber, or a percentage total other than 100 exclude that vector. The source's CSV and workbook releases cover the same production observations. [Mendeley record](https://data.mendeley.com/datasets/vs2vjzkw5h/1) · [Dataset methods and units](https://doi.org/10.1016/j.dib.2025.111873)

Zenodo's CC BY 4.0 grant covers the released research data. Product prices, stock and images require a separate verified source. The Zara record lists CC BY 1.0 and describes educational research. It has dataset item IDs and lacks retailer product URLs. The Scento active version uses the pinned CC BY 4.0 publisher release and preserves null when a pyramid layer is unrecorded. [Zenodo file and license](https://zenodo.org/records/20006389) · [Zenodo license scope](https://raw.githubusercontent.com/kai-li-1994/garment-variant-dataset/main/LICENSE-DATA.md) · [Zara record](https://zenodo.org/records/4261101) · [Scento attribution](https://github.com/Scento-com/perfume-dataset#license-and-attribution)

## Operator commands

Run from the repository root. Set `MONGODB_URI` in a private environment file outside Git or in the process environment. Replace `$atlasEnv` with the path to that file. The archive writer accepts the expected Atlas SRV endpoint and reconciles database documents by deterministic source IDs. The gateway operator uses the authenticated Atlas administrator as the local import operator.

```powershell
python -m venv .waldorf-import-venv
$importPython = '.\.waldorf-import-venv\Scripts\python.exe'
& $importPython -m pip install -r scripts/seed/requirements-atlas.txt
& scripts/seed/fetch-atlas-sources.ps1

& $importPython -B scripts/seed/import-atlas.py zenodo --file .waldorf-import/6_JSONL_component_normalized_public.jsonl --mode apply --env-file $atlasEnv
& $importPython -B scripts/seed/import-atlas.py knitting --file .waldorf-import/knitting-dataset.zip --mode apply --env-file $atlasEnv
& $importPython -B scripts/seed/import-atlas.py knitting-workbook --file .waldorf-import/knitting-dataset.zip --mode apply --env-file $atlasEnv
& $importPython -B scripts/seed/import-atlas.py zara --source-dir .waldorf-import --mode apply --env-file $atlasEnv
& $importPython -B scripts/seed/import-atlas.py scento-audit --source-dir .waldorf-import/scento --mode verify --env-file $atlasEnv

& $importPython -B scripts/seed/prepare-scento.py --source-dir .waldorf-import/scento --manifest docs/evidence/rev03/scento-source.json --date 2026-10-29 --output .waldorf-import/scento-normalized.json
node --env-file="$atlasEnv" scripts/seed/activate-atlas-catalogue.js fragrance --file .waldorf-import/scento-normalized.json --apply
node --env-file="$atlasEnv" scripts/seed/activate-atlas-catalogue.js fashion --apply
node --env-file="$atlasEnv" scripts/seed/activate-atlas-catalogue.js verify
& $importPython -B scripts/seed/import-atlas.py inventory --env-file $atlasEnv
```

Archive inputs default to a dry run. Use `--mode verify` for content comparison against Atlas. Repeat the same apply command after an interruption. It inserts missing deterministic IDs and compares existing documents with the pinned input. The fashion writer sends batches of 250 styles through gateway preview, staging and publication with the same approval ID. It records completed jobs in Atlas. An operator can use `--start-batch` and `--end-batch` for a bounded retry. Fragrance switches the active version through the gateway transaction. Use the same source file and bytes for every retry.

The archive importer compares cluster-wide logical BSON and index bytes with the Free storage cap and a 50 MB reserve. The projector uses an additional conservative estimate before writing the application collection. Inspect the final inventory to verify actual usage and indexes. Use the project release evidence to track catalogue acceptance and provider-off module results. [Atlas Free cluster storage](https://www.mongodb.com/docs/atlas/reference/free-shared-limitations/) · [Catalogue acceptance](../evidence/catalogue-release.md)
