# Platform delivery evidence · 6 December 2026

## Local baseline and branch

- Local foundation candidate `b2a4602aa88aa2e5efe2b8f2f688ac3b6d7ad3ac`. A fresh local clone of main ran npm ci and npm run check under Node 22.22.0. Three Mongo/auth tests and three contract tests passed, along with lint and Vite build.
- Berra’s API and UI work is committed on `draft/berra-platform` pending the approved remote baseline. A read-only `git ls-remote --symref origin` found no refs. Human review, course approvals, first main bootstrap, dev/integration, baseline-v1 and the official feature PR are pending. No remote write or hosting deployment was performed.
- PR draft: [scope and review](../team/berra-platform-pr.md). Implementation and schemas: [platform](../api/platform.md), [Discovery](../api/discovery.md), [shared contracts](../api/contracts.md).

## Acceptance

| ID | Local test and remaining gate |
| --- | --- |
| B-T01 | Clean install and build on the local baseline. Mongo replica-set health responds with the real JSON status. Shared stubs expose gated module interfaces. No runtime secret belongs in the checkout. Approved baseline publication is pending. |
| B-T02 | Real Mongo-backed registration, normalized duplicate email, invalid password, hashed token/password, account expiry, logout and revoked session. Foreign user design, revision, look and collection access return 404. |
| B-T03 | Fabric and fragrance create and reload. Concurrent update gives one 200 and one 409. Invalid kind leaves history unchanged. Restore creates a new version while historic look pins survive edits and soft deletion. |
| B-T04 | Browser archive search, favorite, edit, restore and confirmed soft delete. Drag-and-drop and native selection assign slots, and the saved order/lighting survive reload. The API refuses to delete a referenced look. |
| B-T05 | Three DB-backed saved looks, skip curtain and schematic 2D. The generated Lookbook and Digital Passport each rendered on one page and their extracted text preserved Turkish names and source details. Cemre’s actual renderer and live texture update remain pending. |
| B-T06 | Edge captures at 360, 768 and 1440 px and reduced-motion mode. Native modal Escape and focus return were exercised. Vercel and Render templates and Atlas setup instructions are present. Public cross-origin browser validation remains pending. |
| B-T07 | Match and Reverse use an explicit isolated fixture, and the draft transfer preserves the exact shell. Runway and owner CRUD use the real test Mongo process. The live retailer journey and I01–I08 final integration are pending provider authorization and the four teammate merges. |

## Reproduction

```text
npm ci
npm run check
npm run test:e2e -- --trace off
npm audit --audit-level=low
node scripts/smoke/met.js
```

This Windows run used Node 22.22.0, Vitest 5.1.2, MongoDB 8.0.12 in isolated replica sets, and installed Edge through PLAYWRIGHT_CHANNEL=msedge. The environment cached the official Mongo binary. A disk-space failure on an earlier concurrent test attempt was addressed by clearing stale test-owned replica sets and running the tests in sequence. Vite warns about the main bundle size and emits a dependency annotation warning. The production build exits successfully.

The media are browser-generated test evidence. Runway examples use user-created test designs and a labeled fixture catalog record. See [Discovery results and provider status](berra-discovery.md).

## Observed results and files

Tested code SHA `409587e75241b381a6e2d4589422920d3d87651f`. The final check passed 13 service and algorithm tests and three contract tests. All six Edge tests passed in 53.7 seconds. The complete dependency audit reported zero vulnerabilities.

- [Check output](berra-media/test-check.txt) and [Edge output](berra-media/test-e2e.txt)
- [Artifact hashes and verification manifest](berra-media/manifest.json)
- Library captures [360](berra-media/library-360.png), [768](berra-media/library-768.png) and [1440](berra-media/library-1440.png)
- Runway captures [360](berra-media/runway-360.png), [768](berra-media/runway-768.png) and [1440](berra-media/runway-1440.png)
- [Captured library network response](berra-media/library-network-record.json)
- [Digital Passport](berra-media/digital-passport.pdf) and [Lookbook](berra-media/waldorf-lookbook.pdf)
