# Platform API

Base /api/v1. Successful requests return `{data,meta?}`. Paginated responses use `meta:{page,limit,total}`. 204 has no body. Errors carry a request ID, code, message, and optional validation issues.

| Endpoint | Request | Result |
| --- | --- | --- |
| GET /health | Public | {status:"ok",db:"up"} or 503 |
| POST /auth/register | {email,password} | 201 AuthResult |
| POST /auth/login | {email,password} | 200 AuthResult |
| GET /auth/me | Bearer token | Safe user DTO |
| POST /auth/logout | Bearer token | 204, session revoked |
| GET /designs | page, limit, q, kind, favorite, sort | Owned active designs |
| POST /designs | {kind,name,spec,favorite?} | 201 Design and first revision |
| GET /designs/:id | Owned ID | Current design |
| PATCH /designs/:id | {expectedVersion,name?,spec?,favorite?} | New immutable revision and Design |
| DELETE /designs/:id | expectedVersion query parameter | 204 soft delete |
| GET /designs/:id/revisions | page, limit | Owned revisions, newest first |
| POST /designs/:id/restore | {revisionId,expectedVersion} | New revision from selected snapshot |
| GET /revisions/:id | Owned ID | Historical revision, including after soft delete |
| GET /looks, /collections | page, limit | Owned list |
| POST /looks, /collections | LookInput or CollectionInput | 201 |
| GET /looks/:id, /collections/:id | Owned ID | Record |
| PATCH /looks/:id, /collections/:id | Subset of input DTO | Updated record with all invariants rechecked |
| DELETE /looks/:id, /collections/:id | Owned ID | 204 or 409 REFERENCED for an in-use look |

```json
{"expectedVersion":2,"name":"İpek tasarımı","favorite":true}
```

Owner is derived from the session. A foreign private ID returns 404. A stale design version returns 409 VERSION_CONFLICT. Look pins must belong to the user and match their designated kind. Collections preserve ordered lookIds and validate unique slot indices and membership.

Creating a fabric design, replacing its specification or restoring a revision uses `FabricWriteInput`. Fiber shares must be positive, pattern scale must be between 0.25 and 4, repeat count must be at most 16 and target mass must be at most 6000 g/m². Violations return 400 `INVALID_INPUT`. Fibers must have allowed sources in the active Textile Library. Unavailable IDs return 422 `FIBER_UNAVAILABLE`. Historic snapshots remain readable and pinned. Name, favorite and reference-only edits can retain a historic specification. To revise an invalid historic specification, submit a corrected spec through PATCH.

## Data and deployment

```mermaid
erDiagram
 USER ||--o{ SESSION : signs_in
 USER ||--o{ DESIGN : owns
 DESIGN ||--|{ REVISION : snapshots
 REVISION ||--o{ LOOK : pinned_to
 USER ||--o{ LOOK : owns
 USER ||--o{ COLLECTION : owns
 COLLECTION }o--o{ LOOK : orders
 LOOK }o--o{ PRODUCT : links
```

Design pointer and immutable snapshot commit atomically on a writable Mongo replica set. Concurrent version mismatch aborts cleanly. A per-owner write on the User archiveEpoch inside relationship transactions prevents deleting a look concurrently with collection attachment. Existing users acquire the counter on their next archive mutation. The first release requires no destructive schema migration. Initialize the models and unique indexes against a fresh database before accepting traffic.

The Passport and Lookbook identify saved design and revision IDs. They preserve the source shell, product ID and source version when a fabric design was transferred from Reverse Alchemy. The PDF labels target mass, measured mass and unavailable linked scores explicitly. Changes to percentages or fiber membership are labeled as modified while preserving the original catalog composition. Fiber order does not affect the comparison.

Fabric designs and revision snapshots accept optional `references`, an array of up to three entries, one of each kind: `{ kind: 'inspection', id }`, `{ kind: 'cutPlan', id }` and `{ kind: 'travelPlan', id, revisionId }`. A travel plan link pins one immutable plan revision, so later edits or deletion of the plan do not change the passport. Omission on update retains existing links and an empty array clears them. The server checks ownership and checks that a selected pair belongs together. Wardrobe loads records through the Forensics and Climate owner routes. Exports resolve the saved IDs through the same authenticated routes at export time. Deleted or unavailable records have an explicit unavailable label.

Review the dependency lock and Atlas accounts first. Use separate Atlas databases and least-privilege Atlas credentials for staging and production. Configure exact Vercel origins in CLIENT_ORIGIN, an HTTPS Render API URL ending in /api/v1 in VITE_API_BASE_URL, and TRUST_PROXY_HOPS to the actual Render edge count verified in that deployment. Restrict the CSP connect-src to the final API hostname when known. Vercel builds from the monorepo root and rewrites SPA deep links. The Render Blueprint explicitly requests Free compute, runs the server workspace and checks /api/v1/health. Verify the account quota and the Blueprint diff before activation. Put credentials only in hosting environment settings. Verify public deep links, preflight, real registration, login, view/update/delete and logout from an external browser using test accounts. Keep public deployment pending until those calls are observed.

- [Vercel static configuration](https://vercel.com/docs/project-configuration/vercel-json)
- [Render Blueprint specification](https://render.com/docs/blueprint-spec)
