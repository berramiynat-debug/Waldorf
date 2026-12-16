# SE 3355 traceability · Cemre

The WALDORF 6.0 project proposal supplied for this assignment describes the Fabric Lab on pp. 11–12, fingerprint and Runway on p. 21, team ownership on p. 37, and the Studio acceptance gate on p. 45. Individual course slides and the teacher's separate rubric were unavailable in this workspace.

| Technique | Implemented file or boundary | Evidence path |
| --- | --- | --- |
| React state, events and component composition | `Studio.jsx`, `draft.js`, `Fibers.jsx` | Undo/redo, local draft recovery, revision editing, keyboard reorder |
| Responsive styling and existing Tailwind integration | `material.css`, shared `ui/index.jsx` and `tokens.css` | Preserved token palette, grid-to-stack mobile layout, tab focus, labeled controls |
| HTML forms and DOM input | `Fibers.jsx`, `PatternAtelier.jsx`, `Loom.jsx` | Invalid total, slider and numeric inputs, normalize, cell edit |
| Fetch, JSON, REST, authorization | Shared `apiClient.js`, `Studio.jsx`, material router | Authenticated validation/profile, revision save conflict, synthetic contract suite |
| MongoDB and transactions | Shared Platform design and revision service | Studio passes expected version to Platform. Isolated browser test reads resulting revision list. |
| Canvas and client file export | `pattern.js`, `texture.js`, `PatternAtelier.jsx` | Deterministic periodic tile cases and PNG download scenario |
| WebGL and progressive fallback | `garmentScene.js`, `GarmentPreview.jsx` | Texture lifecycle, context loss callback, pattern-aware fallback and keyboard camera controls |
| Dataset provenance and limitations | `Fibers.jsx`, `Fingerprint.jsx`, `profile.js` | Source links and statuses, units, exact observation counts, missing measurements |
| User testing and integration | `client/src/features/material/tests`, `server/src/modules/material/tests` | Node test results and blocked external gates in [completion report](../evidence/cemre.md) |

Paths without an explicit prefix refer to `client/src/features/material` unless they are described as shared. Full slide-by-slide traceability and team sign-off remain pending.
