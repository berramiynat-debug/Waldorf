# WALDORF 6.0

One React/Tailwind client, one Express ESM API and one MongoDB replica set. Shared Zod DTOs live in `packages/contracts/src`. Routes are registered in `docs/api/openapi.yaml` and service/UI exports in `docs/api/contracts.md`. Preserve field names, enum values, IDs, units, error codes and envelopes.

## Rules

- Use English code and default UI with UTF-8 and Turkish inputs.
- Never reset, rebase or force-push teammate work. `main` receives reviewed pull requests as merge commits, so every author keeps their history.
- Catalogue reads always come from the database. Weather and AI go through `server/src/services/data` only. Keep provider credentials on the server and out of Git, logs and documents. Paid providers stay off.
- Tests use temporary databases. Never point a test at Atlas.
- Unknown values stay unknown. Do not show them as zero or fill them with estimates.
- Record exact commands and results. Pending items do not count as passed.
- Data targets: at least 1,000 eligible distinct fashion products across 3 brands, 6 clothing categories and 8 fibers, the full licensed fragrance dataset, 12 verified fibers and 20 traceable textile samples. Counts are recorded in `docs/evidence/catalogue-release.md`.

## Where things are

| Topic | Document |
| --- | --- |
| Setup, tests, deployment | [README](README.md) |
| Final test and evidence record | [final-acceptance](docs/evidence/final-acceptance.md) |
| Owners of each module | [OWNERS](docs/team/OWNERS.md) |
| Starting contract and baseline | [BASELINE](docs/team/BASELINE.md) |
| Data gateway and import runbook | [data-gateway](docs/api/data-gateway.md), [Rev.04 handoff](docs/team/rev04-handoff.md) |
| Requests between modules | [Çağlar](docs/team/requests/caglar.md), [Cemre](docs/team/requests/cemre.md), [Deniz](docs/team/requests/deniz.md), [Berkan](docs/team/requests/berkan.md) |
| Evidence by member | [Berra](docs/evidence/berra.md), [Cemre](docs/evidence/cemre.md), [Çağlar](docs/evidence/caglar.md), [Deniz](docs/evidence/deniz.md), [Berkan](docs/evidence/berkan.md) |
| Completion report and platform review | [Berra report](docs/BERRA_COMPLETION_REPORT.md), [platform PR notes](docs/team/berra-platform-pr.md) |
| Course topics by member | [docs/course](docs/course) |

Member reports describe their branches on the date written. Where they differ from the final acceptance record, the final record is current.
