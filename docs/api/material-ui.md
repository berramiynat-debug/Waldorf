# Cemre handoff and Material Studio API

## Run the feature

Use the repository Node version and lockfile. Once Berra's Platform has merged, start the isolated local replica set and load the existing development fixture with the repository's setup commands in [README](../../README.md). Start with `npm run dev`, sign in, and open `/fabric`. Saved designs use `/fabric?designId=<owned-design-id>`. Reverse Alchemy, Discovery and Wardrobe use the same workspace state and design IDs.

Fabric Lab imports new workspace transfers, including another transfer from the same catalog product. After a transfer, the Studio restores subsequent local edits on reload. The transferred design remains available in the shared workspace for Discovery, Wardrobe and Vision. Opening an owned design by ID keeps that design separate from new transfers.

Once the permitted Textile Library is available, the unsaved Studio draft shares its current valid canonical FabricSpec through the shared workspace provider, including when navigating to Discovery from the menu. Incomplete or invalid blends withdraw their previous shared snapshot while retaining local inputs. Mirror's motif-only transfer preserves the local design name, locked blend rows, local measurements, offsets and evidence. A genuinely different transferred specification starts a new working draft with Undo available. Self-publishing does not add to Undo history. Owned design revisions still require the explicit Open Material DNA action to share a copy.

Use `node client/src/features/material/tests/material-unit.mjs` for the dependency-free checks. Run `npm run check` for the shared build and suite. With Platform and Vision available, run `npx playwright test --config client/src/features/material/tests/playwright.config.js`. Add `--grep-invert "Mirror handoff"` to run the Studio scenarios on a Platform-only snapshot. The browser config starts the shared disposable Mongo replica set and uses the published Textile Library seed path. Required read-only production catalogue verification is a separate gate.

## REST and persistence

Base path `/api/v1`. See [owner OpenAPI](../../server/src/modules/material/openapi.yaml) and the Zod exports in [shared material contracts](../../packages/contracts/src/material.js). Shared package version is `1.0.0`.

| Call | Behavior |
| --- | --- |
| `GET /library` | Berra's permitted fiber, structure, motif and sample DTOs. Fiber cards and source details use this response. |
| `GET /library/technical-samples` | Berra's paginated sample rows, filters and dataset metadata. |
| `POST /material/validate` | Authenticated input `{spec: FabricSpec}`, output `{data:{spec}}`. Checks all fiber IDs against library rights and rejects unsafe Studio limits. |
| `POST /material/profile` | Same input. Output `{data:{propertyMetrics,comparedSamples,comparableCount}}`. Sample values and rights are retained. |
| `POST /designs` | Berra's `{kind:"fabric",name,spec}` and first immutable revision. |
| `GET /designs/:id`, `PATCH /designs/:id` | Owner-only record, then `{expectedVersion,name,spec}`. Conflict yields 409 and explicit reload. |
| `GET /designs/:id/revisions` | Owner-only revision list through Wardrobe and the shared API. |
| `POST /matches/material` | Open Material DNA transfers the validated workspace draft to Berra's Discovery. Its Find matches action sends `{spec,market,...}` and displays the ranked results. |

Owner derives from the authenticated session. The server preflight resolves permitted fiber IDs before the Studio saves. The shared design write validates the canonical FabricSpec separately. **Universal catalogue enforcement across direct design API callers** is a Platform change request because the current Platform write path validates syntax and catalog origin but lacks a permitted fiber lookup for general edits. See [owner requests](../team/requests/cemre.md).

Example request with a synthetic test composition and no catalog origin:

```json
{
  "spec": {
    "composition": [{ "fiberId": "cotton", "pct": 60 }, { "fiberId": "polyester", "pct": 40 }],
    "structure": "plain",
    "pattern": { "kind": "stripe", "colors": ["#A1AD98", "#354C41"], "scale": 1, "angleDeg": 0, "repeat": 1 },
    "weave": { "rows": 2, "cols": 2, "cells": [0, 1, 1, 0], "warpColor": "#A1AD98", "weftColor": "#354C41" },
    "targetGsm": 185,
    "use": null,
    "modelId": "dress",
    "sources": []
  }
}
```

A profile entry for this example may be
`{"key":"target-gsm","value":185,"unit":"g/m²","method":null,"status":"user_entered","coverage":null,"sampleCount":0,"evidence":[]}`.
Actual measured values come from permitted samples. IDs and sources in tests are synthetic unless expressly drawn from Berra's existing isolated reference seed.

## Public ports

| Owner and consumer | Input and output |
| --- | --- |
| Cemre → Berra Runway | `client/src/features/material/index.js` exports `GarmentPreview({spec,modelId,lighting="day",interactive=true,offsets?})`. `texture.js` exports `renderTexture(spec,{size=512,offsets?}) → THREE.CanvasTexture`. A caller creating a texture directly owns its disposal. |
| Cemre → Runway or Passport | `renderHandoff(spec) → {spec,modelId,rendererVersion,repeatScale}`. Pass the pinned shared revision's FabricSpec. `garmentScene.js` exports `mountGarment(host,{onFailure}) → {update,camera,dispose}` and `garmentAsset(modelId)`. |
| Çağlar → Cemre | `parsePaletteHandoff({version:1,sourceRef,colors:[{hex,proportion}]})`. Producer may send `navigate('/fabric',{state:{materialHandoff:{kind:'palette',payload}}})`. Ratios sum to 1 within 0.005. |
| Çağlar → Cemre | `parseLabelHandoff({version:1,sourceRef,reviewed:true,composition:[{fiberId,pct}]})`. Use the same handoff with `kind:'label'`. Incomplete reviewed compositions remain drafts. |
| Cemre → Çağlar Ghost Cut | `ghostCutHandoff(spec,widthMm) → {version:1,widthMm,structure,widthStatus}`. Width is optional user input in mm. |
| Cemre → Deniz Dorota | `server/src/modules/material/profile.js` exports `buildProfile(spec,library)` for deterministic comparison, and the authenticated profile API returns it. Registry integration awaits the Dorota owner. |
| Cemre → Berkan Climate | Consume canonical saved revision FabricSpec. Grade only fields the caller can substantiate from the available data. |

Example PaletteResult `{"version":1,"sourceRef":"synthetic-palette-1","colors":[{"hex":"#A1AD98","proportion":0.6},{"hex":"#354C41","proportion":0.4}]}`.
The Studio records transferred proportions and original label rows in its local draft and adds a manual, rights-unverified Source to canonical saves. Reverse CatalogOrigin is preserved verbatim in the design payload as historical evidence. Fabric Lab labels a blend as modified when its fiber IDs or percentages differ from that original. Modeled colors and construction are editable. Studio validates cached form fields and historical source links before restoring the draft.

## Rendering and evidence limits

Renderer `waldorf-pattern/1` uses canonical pattern parameters, periodic coordinate projections and a seeded motif generator. Woven yarn appearance uses the lift grid separately from the color pattern. Studio scale, zoom and repeat are visual. Local width, finish, density and phase offsets are intentionally draft-only until the shared DTO can store those fields. Shape and color data, composition, construction matrix, target GSM and use persist through the existing canonical schema.

Studio repeat dimensions are 1–32. Textures are 16–1024 px, PNG export is 1024² and texture dimensions on garments are 512². The local history keeps up to 40 undo snapshots. The authored lathe profiles and sleeves are built from parameters checked into `garmentScene.js` for this project, with no external model or image dependency. Their UV and shape scale is visual. The renderer uses capped DPR, demand rendering, resize observation and context-loss fallback. The 2D garment uses the same pattern and weave tile. Garment preview bounds legacy visual parameters to the supported range without changing the saved spec.

The profile retains per-sample GSM and exposes coverage only for exact blend/structure matches. The shared catalogue omits comparable test methods for pooled physical measurements and fiber proxy values. For this dataset, conductivity, strength, comfort, stretch and drape remain unavailable. Test-only compatible linear proxies exercise basis-point coverage and weighted reduction.
