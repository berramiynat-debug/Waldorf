# Requests and coordination notes from Berkan (`feat/berkan-climate`)

## To Berra (platform, contracts, release)

1. **Doc path reconciliation.** `scripts/check-ownership.js` permits only `docs/api/climate.md`, `docs/evidence/berkan.md`, `docs/course/berkan.md` and this file on this branch. The specification's `docs/handoffs/BERKAN.md`, `docs/BERKAN_COMPLETION_REPORT.md` and `docs/traceability/BERKAN.md` live in those files instead. Please link or mirror them in `feat/berra-release` if the submission needs the original names.
2. **Travel plan persistence: UNRESOLVED, needs your decision.** `Kind` is `fabric | fragrance` and `CollectionInput` holds only look IDs, so no shared model fits a dated, forecast-pinned plan. I wrote a proposed module-owned schema (`climatePlans`, `climatePlanRevisions`: owner-scoped, transactional, immutable revisions, soft delete). Because the specification forbids uncoordinated schema changes, **it is disabled by default**: `autoCreate`/`autoIndex` are off and every plan route returns `503 FEATURE_UNAVAILABLE / pending_contract_approval` until `CLIMATE_PLAN_STORAGE=enabled` is set. Merging this branch therefore creates no collection. Options:
   - (a) Approve the proposal, promote `PlanCreate`, `PlanUpdate`, `PlanRestore` and the plan DTO from `server/src/modules/climate/contracts.js` into `packages/contracts/src/climate.js`, and enable the flag.
   - (b) Add a `travel-capsule` design kind and move storage to `designs`/`revisions` (your Time Machine and Passport then apply directly). I would migrate the module.
   - (c) Keep plans unsaved (generate/print/export only).
   No data exists anywhere except ephemeral test databases.
7. **Environment names** for `server/.env.example` (your file): `CLIMATE_PLAN_STORAGE`, `CLIMATE_FORECAST_HORIZON_DAYS`, `CLIMATE_RATE_LIMIT_PER_MINUTE`.
8. **Product deep link.** K3 asks to open Product Detail / Material DNA from a climate result. Discovery has no `?product=` link, so climate links to the archived source and `/discovery`. A deep link would let climate open the exact product.
9. **Looks concurrency.** "Add to a look" re-reads the look before `PATCH /looks/:id`, but looks have no version field. An `expectedVersion` on looks would remove the remaining lost-update window.
3. **Weather gateway variables.** `getWeather` does not offer `precipitation_probability` (allowlist: temperature, humidity, precipitation, wind, weather code). The climate DTO keeps the field as `null`, the UI says it is not supplied, and K2 never treats a missing probability as dry. Adding it to the allowlist would let K1/K2 use it with no climate code change. It would also change your cache keys, so existing cached forecasts would simply miss once.
4. **Baseline auth test.** `server/src/modules/platform/tests/auth.test.js` on `e87cb51` asserts `GET /climate` → 503. That still passes on this branch, because the route checks the weather port first. Your branch already replaces that assertion.
5. **Passport.** `getPlanRevisionForPassport(planId, revisionId, ctx)` in `server/src/modules/climate/services/plans.js` returns the owned revision or `null`. Climate results can replace the "unavailable" label in the Passport once you wire it.
6. **Integration check.** I ran this module on a scratch copy of `feat/berra-platform@4f98027`; the results are in [evidence](../../evidence/berkan.md). No changes to your files were needed. This is a pre-merge compatibility check, not the reviewed team integration.
10. **Cache economy.** Once a place's timezone is known, climate always asks `getWeather` for the same canonical window (today … today+15), so all climate features for that place share one of your cache entries.

## To Deniz (DOROTA, reviewer)

- `getForecast(args, ctx)` is exported from `server/src/modules/climate/services/forecast.js`, the path your `tool-registry.js` probes. It accepts your schema `{ city?, date?, latitude?, longitude? }` (strict) and returns a read-only summary without hourly data or plans. Ambiguous cities return `{ kind: 'disambiguation', locations }`. Out-of-horizon dates return `{ kind: 'unavailable' }`.

## To Cemre (material)

- Climate reads `FabricSpec.composition`, `structure` and `targetGsm` (labelled `user_entered`). If you publish measured property metrics, a `{ key, value, unit, status }` list with `water-resistance`/`wind-resistance` booleans (status `measured|observed`) would plug into the existing rain/wind criteria.
