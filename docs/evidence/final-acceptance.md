# Final acceptance record

Branch `final/waldorf`, 2026-12-23. Machine: Windows 11, Node 22.22.0, Microsoft Edge. The table maps the integration steps I01–I08 of the Rev.04 plan (pages 36–46) to automated tests and observed results.

Status words: **Passed** means the listed test or run was executed and succeeded. **Open** means it was not run, with the reason. Test names are quoted from the files.

## Automated runs

| Command | Result |
| --- | --- |
| `npm run lint` | No findings |
| `npm test` | 379 passed, 1 skipped |
| `npm run test:contracts` | 17 passed |
| `npm run build` | Completed |
| `npx playwright test --timeout 90000` | 10 passed |
| same with the Fabric Studio configuration | 5 passed |
| same with the Fragrance Laboratory configuration | 2 passed |
| same with the Climate Couture configuration | 6 passed |

`PLAYWRIGHT_CHANNEL=msedge` was set for the browser runs. All of them used temporary MongoDB replica sets with test records. Code revision: `ae7cd42`.

## I01 · Library → Fabric → Discovery

| Requirement | Evidence | Status |
| --- | --- | --- |
| Real fiber IDs, blend validated at 100% | `archive.test.js` "fabric writes reject …" (400 and 422 cases); `material.contract.test.js` "the same validated fabric flows to Discovery and the evidence profile" | Passed |
| Matching with score, coverage and source | `match.test.js` "identical, disjoint, and booklet weighted vector"; `gateway.test.js` "paged ranking separates verified, unverified and incomplete shells" | Passed |
| Reverse Alchemy keeps the archived shell unchanged | `berra.spec.js` "fixture reverse transfer, explicit consent, source immutability and persistence" | Passed |
| Filters, page totals, large catalogue | `gateway.test.js` "catalogue ranks every candidate beyond the old 5,000-row limit with providers offline"; `archive.test.js` "anonymous matching limits the combined result and preserves the full count" | Passed |
| At least 1,000 eligible products in the production database | 32,801 distinct styles, 3 brands, 23 categories, 12 fibers, read on 2026-12-13. See [catalogue release](catalogue-release.md) | Passed on that date; repeat on Atlas is Open |

## I02–I03 · Vision and DOROTA

| Requirement | Evidence | Status |
| --- | --- | --- |
| Label percentages need user confirmation | `vision.test.js` "label handoff needs explicit review and uses Cemre’s version 1 payload"; "manual correction and exact 100% validation" | Passed |
| OCR works under the production security policy | `tests/deploy/vercel.test.js`; production build with the `vercel.json` headers read a rendered Turkish label (60% pamuk, 40% polyester) | Passed with a synthetic label |
| OCR on a photographed Turkish label | Needs the team's photo | Open |
| Palette is editable, Mirror needs consent, no exact fiber is derived from an image | `vision.test.js` "edited palettes are renormalized …", "no request without consent …"; `api.test.js` "Mirror rejects image uploads without explicit consent and stores no image data" | Passed |
| DOROTA tools use real records, changes need approval, invalid tools and denials write nothing | `dorota.test.js` "executes searchPerfumes and grounds references only from tool evidence", "rejects unknown tools, invalid tool arguments and raw MongoDB operators", "proposal approval saves preferences once, rejects cross-user and double approve", "cancel keeps preferences unchanged …" | Passed with a scripted model |
| Manual path when AI is off | `api.test.js` "deterministic mode works with AI disabled and returns verified perfume references" | Passed |
| One live Gemini message and one live Mirror request | Needs a free-tier key and confirmation that billing is off | Open |

## I04–I05 · Look and Runway

| Requirement | Evidence | Status |
| --- | --- | --- |
| Fabric and scent saved, looks pin immutable revisions, old look unchanged | `archive.test.js` "updates and restore are versioned, pins survive and foreign requests are opaque" | Passed |
| Signature changes only after approval | `dorota.test.js` proposal tests; `signature.test.js` "preference save, override, optimistic conflict and clear are versioned" | Passed |
| Reload, three slots, PDF with source and date | `berra.spec.js` "archive, immutable pins, collection slots, reduced motion and Turkish PDF" | Passed |
| Same texture on the garment | `studio.browser.spec.js` "sign-in, permitted fibers, 60/40 blend, evidence, render, revision and record ownership" | Passed |

## I06–I07 · Forensics and Climate

| Requirement | Evidence | Status |
| --- | --- | --- |
| Scale, operator review, server score, millimetre layout without collisions, PDF | `loomtrace.spec.js`; `inspections.test.js` "the server computes the score …"; `cutting.test.js` "all placements stay in bounds, avoid defects and each other, and respect grain" | Passed with a synthetic swatch |
| Loomtrace on a photographed fabric with a ruler | Needs the team's photo. Known accuracy on 500 public test images: precision 6.33%, recall 11.35% in photo mode. See [Forensics evidence](caglar.md). Operator approval stays mandatory | Open |
| Live climate data, cache miss then hit | Real Open-Meteo request on 2026-12-23: first call `cacheHit: false`, 0.58 s; same query again `cacheHit: true`, about 6 ms. `platform.integration.test.js` "forecast miss then cache hit through the real gateway" | Passed |
| Precipitation probability shown | `domain.test.js` "precipitation probability keeps the daily maximum and leaves missing hours unknown"; `climate.browser.spec.js` | Passed |
| Saved look IDs, owner only, unknown days stay unknown | `platform.integration.test.js` "real saved design and owned look feed compatibility …"; `api.test.js` "plans: owner CRUD, privacy rounding, revisions …"; `capsule.test.js` "partly unknown forecast keeps unknown days explicit …" | Passed |
| Core works when weather is off | `platform.integration.test.js` "with weather switched off climate reports 503 while catalogue, library and saved designs keep working" | Passed |
| Travel plan in the Digital Passport | `travel-passport.spec.js`; the exported PDF text was read and shows the pinned version, dates and limitation | Passed |

## I08 · Failure and release

| Requirement | Evidence | Status |
| --- | --- | --- |
| Catalogues work with providers off | `gateway.test.js` "verified library and versioned fragrance reads are Mongo-only …" and the offline ranking test | Passed |
| Provider 429 and 503, fresh cache makes no call | `gateway.test.js` "weather fresh cache, per-key lease across instances …"; climate `api.test.js` "provider 503, 429 and malformed payloads surface typed errors" | Passed |
| AI isolation and no replay | `gateway.test.js` "AI private turns never cache, optional structured cache isolates owners, and tool suggestions cannot replay" | Passed |
| No leaked keys | `api.test.js` "client scent-ai feature contains no provider secrets or API key references"; `dorota.test.js` "… never leaks the API key" | Passed |
| CI on the pull request | The pull request has not been opened yet | Open |
| Public client, API and sign-in | Deployment has not been done yet | Open |
| p95 response time of 2 s or less on the deployed system | Needs the deployment. A local workstation reading Atlas measured 1,052 ms p95 for matching on 2026-12-09 | Open |

## Manual walkthrough

The production build was served with the security headers of `vercel.json` against a temporary database and real Open-Meteo data, at 1440 and 375 px. These 15 steps passed at both widths without failed requests, page errors or horizontal overflow: register, design a fabric, fingerprint, garment, Material DNA, Reverse Alchemy, fragrance, look, runway, passport PDF, Loomtrace scan and score, climate, travel plan with save and reopen, DOROTA, sign out.

Defects found this way and fixed with tests: the production policy blocked label OCR, and overcast weather was labelled "Partly cloudy".

## Code review

An AI review agent read the server, the contracts and almost all client code after the merge. It found no missing ownership check, injection or session defect. Sixteen defects were fixed, including lost sign-in destinations, box coordinates rejected at the region edge, a cut plan that stayed visible after the inspection changed, constellation metadata that never appeared, and DOROTA losing the conversation between messages. The fixes for Gemini tool rounds were tested with a scripted model only.

Known and accepted: an expired session shows an error and does not sign the user out automatically, and Signature DNA can recommend a perfume that contains an avoided note.

Screenshots are in [final](final). Records named "Test-only" and the fragrance records come from test data. The forecast is real.
