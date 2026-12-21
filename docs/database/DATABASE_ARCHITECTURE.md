# Database architecture

Waldorf uses a React client, one Express API and one MongoDB replica set. Server-side catalogues are read through the Rev.04 gateway. Authentication and archive CRUD use the platform repositories. Providers are called only by an explicitly enabled import, weather miss or AI operation. [Gateway architecture](../api/data-gateway.md)

| Layer | Collections and ownership |
| --- | --- |
| Catalogue | `products`, `textilelibraries`, `perfumes`, `fragranceNotes`, and `fragranceReferences`. The measured knitting collections have a shared typed read contract. |
| User data | `users`, `sessions`, `designs`, `revisions`, `looks`, `collections`. Favorites are a design field. Runway slots are embedded with look references. |
| Infrastructure | `importJobs`, `catalogueMetadata`, `sourceManifests`, `weatherCache`, `providerUsage`, `aiRuns`, `aiCache`. |
| Source archive | Pinned Zenodo and Mendeley observations and prior research collections. Raw source and normalized collection joins preserve original source IDs. |

The Atlas Free budget used here is 500 MB of logical BSON and indexes. New master writes require room below 350 MB before the operation. The operational read paths use classic indexes. [Storage and cost](STORAGE_AND_COST_REPORT.md)
