# Climate Couture & Travel Capsule — module README, API and handoff (Berkan)

Owner: Berkan · Branch: `feat/berkan-climate` · Base: `dev/integration` = `baseline-v1` = `e87cb51` · Reviewer: Deniz
Schema `climate-api-v1` · Policy `climate-comfort-v1` · Ranking `climate-rank-v1` · Capsule `capsule-greedy-v1` · Forecast DTO `climate-forecast-v1`

This file is the handoff for this module. The ownership check (`scripts/check-ownership.js`) only allows `docs/api/climate.md`, `docs/evidence/berkan.md`, `docs/course/berkan.md` and `docs/team/requests/berkan.md` on this branch. The specification's `docs/handoffs/BERKAN.md`, `docs/BERKAN_COMPLETION_REPORT.md` and `docs/traceability/BERKAN.md` map to this file, [evidence](../evidence/berkan.md) and [course traceability](../course/berkan.md).

## Layout

| Path | Purpose |
| --- | --- |
| `server/src/modules/climate/index.js` | Express router (`makeClimateRouter({ authorize })`, default export) |
| `server/src/modules/climate/contracts.js` | Zod wire schemas (module-local until promoted, see [requests](../team/requests/berkan.md)) |
| `server/src/modules/climate/ports.js` | Lazy owner ports with explicit `pending_integration` |
| `server/src/modules/climate/domain/*.js` | Pure, deterministic algorithms: time/DST, forecast normalization, comfort heuristic, garment mapping, capsule |
| `server/src/modules/climate/services/*.js` | Forecast, compatibility, recommendations, capsule, plans persistence, DOROTA port |
| `server/src/modules/climate/models/plan.js` | **Proposed** `climatePlans`, `climatePlanRevisions` (owner-scoped, immutable revisions). Off by default, see [Plan storage gate](#plan-storage-gate-unapproved-schema) |
| `client/src/features/climate/` | `/climate` (Climate Couture) and `/climate/travel` (Travel Capsule), lazy-loaded behind `withAuth` |

## Upstream ports (no fake data)

Each port is imported lazily from the real owner file. If the file is absent, the climate API returns `503 FEATURE_UNAVAILABLE` with `details: { port, owner, status: 'pending_integration' }`. Any other import failure propagates as a defect.

| Port | Real implementation | Owner | Status on `e87cb51` | Status with `feat/berra-platform` (4f98027) |
| --- | --- | --- | --- | --- |
| `getWeather(input, ctx)` | `server/src/services/data/weather.js` | Berra | pending | available (tested) |
| `readProducts(query, ctx)`, `getProduct(id)` | `server/src/services/data/index.js` | Berra | pending | available (tested) |
| `listDesigns`, `getDesign(id, ctx)` | `server/src/modules/platform/services/designs.js` | Berra | pending | available (tested) |
| `looks.list(input, ctx)` | `server/src/modules/platform/services/looks.js` | Berra | pending | available (tested) |

FabricSpec (Cemre/Berra contract) is consumed via saved designs, the Fabric Lab draft (`useWorkspace().fabricDraft`) or a request body. FabricSpec has no `propertyMetrics` in any branch, so the climate module uses composition, structure and `targetGsm` (labelled `user_entered`) only.

## REST API (`/api/v1`, `{ data, meta? }` envelope, typed errors)

| Method & route | Auth | Purpose |
| --- | --- | --- |
| `GET /climate?city|latitude&longitude&date` | public (registered contract, `ClimateQuery`) | Single-day forecast. 503 `FEATURE_UNAVAILABLE` until the gateway exists |
| `GET /climate/policy` | public | Policy constants, fiber trait table, category→slot map, need weights |
| `GET /climate/status` | user | Port availability, horizon, trip limit |
| `GET /climate/forecast?city|latitude&longitude[&timezone]&startDate[&endDate]` | user | Forecast range ≤ 16 days: `forecast`, `disambiguation` or `unavailable` |
| `POST /climate/compatibility` | user | Compare 1–6 fabrics for a forecast day or a labelled manual assumption |
| `POST /climate/recommend` | user | Rank catalogue (DB-only) or wardrobe products |
| `POST /climate/capsule` | user | Compute a Travel Capsule (no save) |
| `GET/POST /climate/plans`, `GET/PATCH/DELETE /climate/plans/:id` | owner | Plans CRUD; PATCH `{expectedVersion, name?, input?, refresh?}` makes a new revision; DELETE is soft. **503 `pending_contract_approval` unless `CLIMATE_PLAN_STORAGE=enabled`** |
| `GET /climate/plans/:id/revisions`, `POST /climate/plans/:id/restore` | owner | Immutable history; restore creates a new revision (same gate) |

Errors: `400 INVALID_INPUT` (Zod, unknown keys, operator objects), `401`, `404 NOT_FOUND` (also for another user's plan or design), `409 VERSION_CONFLICT | LOCATION_AMBIGUOUS`, `413`, `422 FORECAST_OUT_OF_RANGE | LOCK_EXCLUDE_CONFLICT | INVALID_LIMIT`, `429 RATE_LIMIT`, `503 FEATURE_UNAVAILABLE | WEATHER_UPSTREAM | WEATHER_DISABLED | PROVIDER_DISABLED`.

Environment (names only, server-side): `CLIMATE_PLAN_STORAGE` (`enabled` only after contract approval; default off), `CLIMATE_FORECAST_HORIZON_DAYS` (default 16), `CLIMATE_RATE_LIMIT_PER_MINUTE` (per-IP limit on weather-touching and write routes, default 30, plus the global 240/min). `server/.env.example` is Berra's file; these names are listed here for her to add.

## Plan storage gate (unapproved schema)

The master specification forbids new schema without coordination, and `Kind` (`fabric | fragrance`) plus `CollectionInput` cannot hold a dated, forecast-pinned plan. The two collections in `models/plan.js` are therefore a **proposal for review, not an approved integration**:

- `autoCreate` and `autoIndex` are off. Importing or merging the module creates no collection and no index.
- Every plan operation calls `ensurePlanStorage()`. Unless `CLIMATE_PLAN_STORAGE=enabled`, it returns `503 FEATURE_UNAVAILABLE` with `details.status = 'pending_contract_approval'` before any computation or provider call. The UI shows that message, while generate, print and export keep working.
- When enabled, the collections and indexes are created once, idempotently, before the first transactional write.
- `GET /climate/status` reports `planStorage: 'enabled' | 'pending_contract_approval'`.
- Tests and the isolated browser harness opt in explicitly. The default-off behaviour, including "no collections created", is itself tested.

Decision options for Berra are in [requests](../team/requests/berkan.md).

### Examples (synthetic IDs)

```http
POST /api/v1/climate/compatibility
{ "context": { "kind": "forecast", "location": { "coordinates": { "latitude": 41.01, "longitude": 28.98 }, "timezone": "Europe/Istanbul" }, "date": "2026-12-16" },
  "fabrics": [ { "type": "design", "designId": "c1c1c1c1c1c1c1c1c1c1c1c1" },
               { "type": "composition", "name": "Manual linen", "composition": [ { "fiberId": "linen", "pct": 100 } ], "structure": null, "gsm": null } ],
  "preferences": { "sensitivity": "runs-cold", "activity": "walking" } }
→ 200 { "data": { "climateProfile": { "kind": "forecast", "fetchedAt": "…", "stale": false, "provider": "Open-Meteo", … },
  "assessment": { "cold": 0.733, "heat": 0, "flags": ["cold"], … }, "layers": [ … ],
  "results": [ { "name": "…", "result": { "score": 90, "coverage": 1, "rankValue": 90, "confidence": "high",
     "criteria": [ { "key": "thermal", "weight": 0.5, "score": 0.9, "status": "estimated", "basis": ["fiber-trait-heuristic-v1", "fabric mass 320 g/m² (user_entered)"] } ] } } ] } }
```

```http
POST /api/v1/climate/plans
{ "name": "Synthetic trip", "input": { "destination": { "label": "Synthetic City", "coordinates": { "latitude": 41.012345, "longitude": 28.987654 }, "timezone": "UTC" },
  "startDate": "2026-12-16", "endDate": "2026-12-18", "limit": 4, "includeCatalog": true,
  "locked": ["a1a1a1a1a1a1a1a1a1a1a1a1"], "excluded": [], "manualAssumptions": [] } }
→ 201 { "data": { "id": "…", "version": 1, "revisionId": "…", "input": { "destination": { "coordinates": { "latitude": 41.01, "longitude": 28.99 } } },
  "result": { "capsule": [ … ], "days": [ { "date": "2026-12-16", "source": "forecast", "outfit": { "top": "…" }, "unmet": [] } ],
    "coverage": { "ratio": 0.83 }, "weather": { "coveredDates": [ … ], "unknownDates": [], "manualDates": [] } },
  "forecastSnapshot": { "snapshotId": "24 hex", "fetchedAt": "…", "attribution": "Weather data by Open-Meteo.com (CC BY 4.0)…" } } }
```

## Weather source, units and time semantics (K1)

- Source: Open-Meteo through Berra's shared gateway only (cache `weatherCache`, budgets in `providerUsage`). No climate-owned provider credentials, cache or geocoder. Free non-commercial use under CC BY 4.0 (terms checked 2026-12-15). The UI always shows "Weather data by Open-Meteo.com" with a link, the fetch time, the freshness window and a stale flag.
- Units on the wire: °C, % relative humidity, km/h wind (m/s offered in the UI; conversion ×/÷ 3.6), precipitation in mm. Provider units are converted explicitly (°F, m/s, mph, kn, inch); unknown units are rejected.
- Precipitation probability: Berra's `getWeather` variable allowlist (`temperature_2m, relative_humidity_2m, precipitation, wind_speed_10m, weather_code`) does not include `precipitation_probability`, so the normalizer reads it only if present. Today it is always `null`, and the UI states that the gateway does not supply it. K2 counts a day as wet from the amount (≥ 0.5 mm), or from a probability ≥ `wetProbabilityPct` (60) only when one is supplied. A missing probability never means "dry": without amount or probability, precipitation is listed as missing. No probability is derived from amounts. This is a provider gap, not a defect to hide.
- Times: provider wall times are local to the returned IANA zone. Local days come from that text, never through UTC. Day completeness compares valid samples with the real length of that local day (23/24/25 h around DST). Totals over incomplete days are flagged, and gaps stay `null`. The chart breaks the line at gaps.
- Horizon: `CLIMATE_FORECAST_HORIZON_DAYS` (default 16) mirrors the gateway's documented 16-day date rule. Dates before today or past the horizon are reported as `past`/`beyond` without a provider call. Covered dates are always read back from the returned forecast.
- Provider-call economy: the gateway cache key includes the exact date range. When the location's timezone is known (always after a place is chosen in the UI), the module asks for one canonical window, today … today+horizon−1, and slices the requested days locally. Dashboard ranges, comparisons, recommendations and capsules for the same place therefore share **one** gateway cache entry, so at most one upstream call per place per freshness window (1 h by default in the gateway). City search, where the zone is still unknown, requests the clipped range. If the gateway rejects an edge date because "today" differs from UTC by a day, one retry trims exactly the rejected edge(s): start when ahead of UTC, end when behind. Maximum 2 calls.

## Comfort heuristic `climate-comfort-v1` (K2)

Educational comfort guidance, not medical, safety or performance advice.

1. Comfort band defaults to 18–24 °C (a design assumption the user can change). Sensitivity shifts it ±2 °C. Activity adds 0/+2/+4 °C effective temperature.
2. `cold = clamp((lower − (Tmin + activity)) / 15)`, `heat = clamp(((Tmax + activity) − upper) / 12)`. Wet if outdoors and precipitation ≥ 0.5 mm (or probability ≥ 60 % when supplied). Breezy ≥ 20 km/h, windy ≥ 40 km/h. Humid heat ≥ 70 % RH, damp cold ≥ 80 % RH. Indoors disables rain/wind.
3. Criteria (weight): thermal 0.5 (always), moisture 0.3 (heat or damp cold), rain 0.2 (wet), wind 0.1 (breezy). Thermal: ideal warmth `w* = clamp(0.5 + 0.5·(cold − heat))`, fabric warmth `w` from the composition-weighted fiber trait table (`fiber-trait-heuristic-v1`, labelled `estimated`), +0.1 for `pile`, averaged with a mass term `(gsm − 80)/(400 − 80)` only when GSM is `measured/observed/user_entered`. `s = 1 − |w − w*|`. Moisture: hygroscopic share. Rain/wind: only documented garment evidence counts. Fibers never establish water or wind resistance, so these stay `unknown` with a label-check note.
4. `score = 100·Σwᵢsᵢ / Σw_known`, `coverage = Σw_known / Σw_required`, `rankValue = score × coverage`. Confidence: unrankable if thermal is unknown (composition unknown or < 50 % of fibers documented), otherwise high ≥ 0.8, medium ≥ 0.5, low.
5. Layer rules (generic text, never product claims) use the same `layerThresholds` as the capsule needs: cold ≥ 0.6 → base + mid + outer; ≥ 0.4 → mid + outer; ≥ 0.25 → mid; heat ≥ 0.5 → single light layer; swing; humid; rain; wind. A test sweeps −20…30 °C to keep advice and packing in agreement.
6. The fiber trait table covers exactly the 14 verified Textile Library fiber IDs (cotton, linen, hemp, ramie, jute, viscose, modal, lyocell, silk, wool, polyester, nylon, acrylic, elastane). Any other ID is unknown and lowers the known share.

## Catalogue and wardrobe ranking `climate-rank-v1` (K3)

- Catalogue reads go through Berra's DB-only `readProducts`. Its `publicCatalog()` predicate covers published status, allowed rights and unexpired retention. Up to 3 pages of 100 per request (`candidateScope.truncated` says when the ranking covers a subset). Canonical keys are unique per market (`canonical_product_market_v4`), and IDs are deduplicated again. No external catalogue call (asserted with a `fetch` spy).
- Wardrobe = products referenced in the actor's own saved looks (`looks.list`), re-read via `getProduct` (withdrawn → listed as unavailable), capped at 120.
- A product is scored only with exactly one shell part whose composition totals 100 %. Otherwise it is listed as unrankable. Category→slot mapping uses the verified catalogue vocabulary (23 categories from Berra's 2026-12-13 Atlas receipt). Underwear/swim/sleep/hosiery are excluded, and unknown categories are never guessed. Shorts, tanks and skirts are demoted when cold ≥ 0.4.
- Sort: exposed-in-cold last, `rankValue` ↓, `coverage` ↓, `id` ↑. Price, stock and images are never invented; records are labelled archival.

## Travel Capsule `capsule-greedy-v1` (K4)

- Trip: inclusive local dates, ≤ 21 days, limit 0–40, locks ≤ 40, excludes ≤ 100. Forecast for covered dates. A user assumption only for other dates (assumptions on forecast dates are ignored and reported). Otherwise the day is `unknown`.
- Needs per day (weight): top 3, bottom 3, mid 2 (cold ≥ 0.25), outer 2 (cold ≥ 0.4, wet or windy), base 1 (cold ≥ 0.6), rain-protection 2 (wet; needs documented water resistance, so it stays unmet with an explanation). Unknown days need top + bottom. Activities are a single trip-wide level (rest/walking/active) that shifts effective temperature. Per-day activity lists are not modelled.
- Planning assumptions start empty. The user must type their own values; nothing is pre-filled.
- An item covers (day, need) when its slot matches (one-piece covers top and bottom) and it is compatible that day: thermal ≥ 0.5 and not exposed in cold. Layering rule: base/top are judged against heat only, because warmth comes from mid/outer.
- Greedy weighted set cover: locks first (more locks than the limit → `feasible: false`, nothing selected), then repeatedly the item with the largest uncovered weight per item, tie → comfort sum ↓ → id ↑. Slot caps: top 4, mid 2, bottom 3, one-piece 2, outer 2, base 2. Never exceeds the limit and stops when no item adds coverage. This is not a global optimum.
- Daily outfit: best compatible item per required slot. One-piece versus separates by mean day score. Unmet needs carry reasons. Owned items are flagged; catalogue items are "not owned · suggestion". Footwear/accessories are a generic reminder because the catalogue has none.
- Plans: the server recomputes on save. The destination is stored with coordinates rounded to 2 decimals (1 decimal for device geolocation). The plan pins `forecastSnapshot.snapshotId` (SHA-256 of the daily summaries and source). Each rename/edit/refresh/restore writes an immutable revision in a transaction. Restore re-instates the exact historical result.

## Downstream handoff (K5)

| Consumer | Import | Contract |
| --- | --- | --- |
| Deniz · DOROTA `getForecast` tool | `server/src/modules/climate/services/forecast.js` → `getForecast(args, ctx)` (already probed by `tool-registry.js`) | Args `{ city?, date?, latitude?, longitude? }` (same schema as Deniz's registry). Read-only: `{ kind, location, timezone, units, daily[], fetchedAt, stale, attribution, source }`. No hourly data, plans or private itinerary |
| Berra · Digital Passport | `server/src/modules/climate/services/plans.js` → `getPlanRevisionForPassport(planId, revisionId, ctx)` | Exact owned revision or `null`. Items, coverage, unmet needs, forecast snapshot ID and attribution, versions, limitations. No precise coordinates |
| Berra · climate context | `services/climate.js` → `compareFabrics`, `recommend`, `computeCapsule` (`(input, ctx)`) | Same validation as REST |

## Run and test

```text
npm ci
npm run check                                   # lint, unit/API (climate API on an ephemeral replica set), build, contracts
npx vitest run server/src/modules/climate client/src/features/climate
PLAYWRIGHT_CHANNEL=msedge npx playwright test -c client/src/features/climate/tests/playwright.config.js
```

The browser suite starts `client/src/features/climate/tests/test-server.mjs`: an ephemeral replica set plus synthetic weather and catalogue ports. It is not live data. `tests/platform.integration.test.js` runs only when Berra's platform modules are present.

## Limitations

- Heuristic comfort and packing. No exact comfort prediction, safety claim, current stock or best-possible packing.
- No precipitation probability until the gateway requests it.
- Saved plans are disabled by default pending shared-contract approval.
- Product detail: Discovery has no product deep link, so the UI links to the archived source and to `/discovery`.
- "Add to a look" re-reads the look before patching, but looks carry no version (Berra's contract), so a write that lands between the read and the patch can still be lost.
- Real Atlas catalogue reads were not run from this machine (no `MONGODB_URI` configured).
