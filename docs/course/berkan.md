# SE 3355 traceability: Berkan (Climate Couture & Travel Capsule)

Course slides and the official rubric file are not in this repository or in the supplied handoff package, so slide-by-slide coverage is **unverified**. The rows below map the rubric baseline from the shared specification §9 to real files and tests. Five-person team approval is a team-level pending item.

| Requirement / topic | Implementation | Demonstration / test | Status |
| --- | --- | --- | --- |
| React components, props, state, hooks | `client/src/features/climate/ClimateCouturePage.jsx`, `TravelCapsulePage.jsx`, `components/*` (useState, useEffect, useCallback, useId, AbortController) | `climate.browser.spec.js` | Done |
| React Router, protected routes, lazy loading | `client/src/features/climate/routes.jsx` (`withAuth`, `lazy`) | Browser spec redirects after sign-up; build shows lazy chunks | Done |
| Tailwind / CSS layout, responsive design | Shared tokens plus `climate.css` (grid, flex, `@media print`) | Mobile 375 px overflow test | Done |
| Semantic HTML and accessibility | Fieldsets/legends, labelled inputs, `aria-pressed`, `aria-live`, SVG `desc` and table alternative, dialogs | Browser spec locates controls by role and label | Done |
| Forms and validation (client and server) | Composition total, date order, comfort band, coordinates; Zod strict schemas in `server/src/modules/climate/contracts.js` | `api.test.js` 400/422 cases; browser invalid-date case | Done |
| Async fetch / JSON / REST client | `client/src/features/climate/api.js` via the shared `apiClient` | Browser and API tests | Done |
| Node/Express routes, middleware, controllers | `server/src/modules/climate/index.js` (auth, rate limit), `services/*` | `api.test.js` (supertest) | Done |
| MongoDB models and CRUD | `models/plan.js`, `services/plans.js` (create/read/update/soft delete, revisions, transactions) | `api.test.js` plans test; browser save/reload/history/delete | Done |
| Auth, ownership, roles | `requireAuth`, `requireOwner`, owner filters on every plan query | IDOR 404 tests for another user | Done |
| JSON errors and env variables | Shared `apiError` envelope; `CLIMATE_FORECAST_HORIZON_DAYS` | Typed error assertions | Done |
| External API integration | Open-Meteo through Berra's gateway only | Live smoke (2 calls) and integration test | Done |
| Interactive component / data visualisation | SVG forecast chart with toggles and day selector | Browser spec | Done |
| Algorithms (advanced) | Comfort heuristic, greedy weighted set cover, DST-safe calendar logic | `domain.test.js`, `capsule.test.js` | Done |
| Testing and documentation | Vitest, Supertest, Playwright; `docs/api/climate.md`, `docs/evidence/berkan.md` | Commands in the evidence file | Done |
| Deployment | Owned by Berra (`feat/berra-release`) | — | Pending (team) |
