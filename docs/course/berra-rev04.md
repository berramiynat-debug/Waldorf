# Berra Rev.04 course traceability

| Topic | Code and evidence |
| --- | --- |
| Chapter 1 and Chapter 4, HTML and HTTP | The Discovery filters, source links and count announcement are in [Discovery.jsx](../../client/src/features/discovery/Discovery.jsx). [OpenAPI](../api/openapi.yaml) defines the request and response. Browser tests inspect the REST response. |
| Chapter 2, CSS and responsive controls | Discovery reuses the shared Navy/Bordeaux room, form controls, dialog, focus and motion tokens. [Browser tests](../../tests/e2e/berra.spec.js) cover responsive widths and keyboard interactions. |
| Chapter 3, collections, regex, Math and Date | [Canonical identities](../../server/src/modules/discovery/services/identity.js), [catalogue reconciliation](../../server/src/services/data/release.js) and [Material DNA](../../server/src/modules/discovery/services/match.js) demonstrate validation, sets, deterministic scores, snapshots and sorting. [Gateway tests](../../server/src/services/data/gateway.test.js) cover scale and replay. |
| Chapters 4 and 5, async REST and React | [Discovery](../../client/src/features/discovery/Discovery.jsx) builds paginated MongoDB requests through the shared client, aborts obsolete requests and updates filters using React state. [Import jobs](../../server/src/services/data/jobs.js) record staged, running and completed transitions. |
| Data and rubric | [Catalogue release evidence](../evidence/catalogue-release.md) links source attribution and observed MongoDB output. [Platform API](../api/platform.md) records the ownership, revision and deployment paths. |

The course team and instructor still verify the original slide references, the approved five-person arrangement and each student's contribution before final submission.
