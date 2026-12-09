# Material sources and assets

| Scope | Rights/reference | Evidence |
| --- | --- | --- |
| 14 fiber concepts | CC0 Wikidata structured data | Entity links and stable IDs in server/src/modules/discovery/data/library.json |
| 20 historical physical textile records | CC0 1.0 Met Open Access collection metadata | met-source-records.json and per-object source links |
| Reusable PDF font | SIL Open Font License 1.1 | client/public/fonts/OFL-NotoSans.txt, official notofonts/noto-fonts NotoSans-Regular.ttf, SHA-256 B85C38ECEA8A7CFB39C24E395A4007474FA5A4FC864F6EE33309EB4948D232D5 |
| Web fonts | Fontsource packages and bundled family licenses | Exact dependencies from package-lock.json |
| H&M and Uniqlo historical research archive | CC BY 4.0 on the released Zenodo dataset. App facts include historical provenance, source attribution, and normalization disclosure. | [Zenodo version 1.0.0](https://zenodo.org/records/20006389) · [Scope of the data license](https://raw.githubusercontent.com/kai-li-1994/garment-variant-dataset/main/LICENSE-DATA.md) |
| Ahmed knitting research corpus | CC BY 4.0. Original CSV and XLSX are pinned. The source and adaptation are recorded with every join. | [Mendeley version 1](https://data.mendeley.com/datasets/vs2vjzkw5h/1) · [Atlas import schema](../api/atlas-import.md) |
| Zara historical research archive | Zenodo lists CC BY 1.0 and describes educational use. Research records remain private and do not qualify for application publication. | [Zara research record](https://zenodo.org/records/4261101) |
| Scento | CC BY 4.0 with publisher attribution. Active application version pinned to a commit and file hash. | [Publisher and attribution](https://github.com/Scento-com/perfume-dataset#license-and-attribution) · [Source manifest](rev03/scento-source.json) |
| Amazon Berkeley Objects | CC BY 4.0. One verified The Drop style in the GB market, with approved listing metadata and normalized main-fabric percentages. | [Publisher and attribution](https://amazon-berkeley-objects.s3.amazonaws.com/index.html#download) · [Source manifest](../database/SOURCE_MANIFEST.json) |
| FabricSpotDefect | CC BY 4.0. Local test-only subset from the original test split, with source COCO annotations. | [Publisher](https://data.mendeley.com/datasets/6574nhzm8x/1) · [Test manifest](../database/FORENSICS_TEST_MANIFEST.json) |
| Paid provider catalogue | Pending verified account, quota and redistribution rights. | [Provider and privacy policy](../api/data-gateway.md#provider-and-privacy-policy) |

Met snapshots preserve the acquisition date and normalized plain weave only when named by the source. A medium label lacks explicit percentage and GSM quantities, so those values remain null. No artwork images were imported. Textile archive records are separate from the retailer inventory.

- [Wikidata Data Access](https://www.wikidata.org/wiki/Wikidata:Data_access)
- [The Met Open Access](https://www.metmuseum.org/hubs/open-access)
- [The Met Collection API](https://metmuseum.github.io/)
- [Apify actor input](https://apify.com/sian.agency/inditex-product-scraper/input-schema)
- [ReefAPI Zara API](https://reefapi.com/docs/zara)
