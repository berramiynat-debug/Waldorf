# Waldorf

React/Tailwind and Express/Mongoose implementation of the WALDORF 6.0 Rev.04 Database-First team contract.

1. Use the Node version in .nvmrc and run `npm ci`.
2. Run `docker compose up -d --wait`. The Mongo healthcheck initializes a local replica set.
3. Optionally copy client/.env.example and server/.env.example to the respective .env files.
4. Run `npm run dev` and open http://127.0.0.1:5173. The local API uses port 3000 and /api/v1/health.
5. Run `npm run seed:dev`, `npm run check` and `npm run test:e2e`.

Integration tests launch an isolated ephemeral Mongo replica set. Set MONGOMS_SYSTEM_BINARY for an installed compatible binary. Install Chromium with `npx playwright install chromium` or set PLAYWRIGHT_CHANNEL=msedge to an installed Edge. Keep production and test databases separate.

See [baseline protocol](docs/team/BASELINE.md), [shared contracts](docs/api/contracts.md), [OpenAPI route index](docs/api/openapi.yaml), [platform and deployment](docs/api/platform.md), and [discovery and import](docs/api/discovery.md).

The [Berra completion report](docs/BERRA_COMPLETION_REPORT.md) records the platform review candidate, verification commands and release dependencies.

## Database-First data gateway

Catalogue and textile reads use MongoDB. Startup inserts the tracked, verified Textile Library only when no prior library is stored. Weather and AI are optional backend services. Read the [migration and gateway](docs/api/data-gateway.md), [Rev.04 team handoff](docs/team/rev04-handoff.md), [release evidence](docs/evidence/catalogue-release.md), and [server environment configuration](server/.env.example).
