# Database integration contract

| Surface | Team integration |
| --- | --- |
| Maison | Static application data. |
| Textile Library and Fabric Lab | `GET /library` returns the existing Library DTO. `readTechnicalSamples({page,limit,construction?,fiberId?,minGsm?,maxGsm?})` returns `{data,meta:{page,limit,total}}` with sample identity, typed measurements and nullable workbook composition. Use `POST /designs` with FabricSpec for owner designs. |
| Discovery and Material DNA | `GET /products`, `GET /products/:id` and `POST /matches/material` use rights-filtered ordinary Mongo indexes. Reverse Alchemy reads the product DTO and transfers its verified shell after user confirmation. |
| Perfumery | `readPerfumes`, `readNotes` and `readPermittedCatalogue` pin the active Scento version. `readFragranceReference()` returns source version, houses, profiles, aliases and graph edges from the same hash. The registered OpenAPI route handlers belong to the Scent AI owner. |
| Forensics and Ghost Cut | Existing `InspectionInput`, `Inspection`, `CutPlanInput` and `CutPlan` DTOs are the integration contract. The scoring reference uses `four-point-ignou-v1`. The owner persists approvals, calibration and confirmed defects by inspection owner, enforces rectangle containment and joins cut plans to an owner-matched inspection. |
| Climate Couture | `getWeather` supports date, timezone, selected units/variables and city disambiguation. The Climate owner wires the existing route and keeps Travel Capsule references scoped to saved looks for that user. |
| Wardrobe, Time Machine, Runway | Platform routes enforce owner isolation. `version` is checked on edits. Each look references approved immutable fabric and optional fragrance revisions. Runway slots, passport and lookbooks use these pinned references. |
| DOROTA | Shared `runAI` proposes tool calls and records bounded metadata and quotas. The Scent AI owner provides approval and execution. Catalogue lookups use the existing data gateway functions under the active user context. |

The contract keeps the registered routes and existing DTO envelopes. Registered routes that currently return the module-disabled response require the corresponding owner implementation. [Routes](../api/openapi.yaml) · [Shared services](../api/data-gateway.md) · [Ownership](../team/OWNERS.md)
