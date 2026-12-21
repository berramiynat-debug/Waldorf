# Shared contracts

Named Zod exports in packages/contracts are the canonical wire schemas. Objects are strict except documented provider translation. IDs at private HTTP boundaries are lowercase Mongo ObjectId strings. Fiber and note IDs are lowercase slugs. Dates are UTC ISO strings. Source rights control publication. See the OpenAPI route registry.

## Client

- features/*/routes.jsx default-exports a RouteObject array. The shell imports static route definitions and the page implementations load lazily.
- app/WorkspaceProvider.jsx exports useWorkspace with fabricDraft, fragranceDraft, activeLook, setDraft(kind,spec), setActiveLook(look), clearDraft(kind). Drafts use tab-local session storage scoped to a verified account or guest. A guest draft can carry over to the signed-in account when it has no draft of that kind. Signing out or switching accounts clears the previous account's drafts in the tab. Legacy unscoped drafts lack an owner and are left unread.
- Fashion Discovery can create a FabricSpec using fibers from /library. Reverse Alchemy can transfer server-verified shell evidence through the workspace or open /wardrobe?draft=fabric for authenticated saving. The optional catalogOrigin in FabricSpec is validated at creation and retained through edits and restores. Studio links use /fabric?designId=<id> and Runway accepts /runway?designId=<id> for saved fabric. Both resolve ownership through GET /designs/:id.
- services/apiClient.js exports api(path,{method,body,signal,token}) and apiEnvelope with the same options. Paths are relative to /api/v1.
- features/material/index.js exports GarmentPreview({spec,modelId,lighting="day",camera,interactive=true}); texture.js exports browser-only renderTexture(spec,{size=512}). Runway forwards its portrait, wide or detail preset as `camera`.
- features/scent-ai/index.js exports DorotaPanel. features/vision/index.js exports MirrorPanel, LabelDecoderPanel and ChromaticExtractionPanel.

## Server

Feature index.js default-exports its Express Router with relative routes under /api/v1. Shared services return DTOs and accept ctx={userId,role,requestId}. Platform exports createDesign, updateDesign and getRevision from services/designs.js, and createLook from services/looks.js. Discovery exports matchMaterial from services/match.js. Scent-ai exports matchFragrance, and Forensics exports scoreInspection(input,profile). Baseline-only business stubs fail with HTTP 503 FEATURE_UNAVAILABLE.

## Rev.03 shared data interfaces

Provider requests and credentials stay in server/src/services/data. See [Data Gateway](data-gateway.md) for administrative import shapes, indexed persistence, freshness, cache isolation and quota semantics. Existing Source, Product, Library, FabricSpec and owner route contracts are preserved.
