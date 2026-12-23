# Berra handoff

| Course topic from the assignment matrix | Implementation | Verification |
| --- | --- | --- |
| Ch1 semantic HTML and form controls | client/src/app/Shell.jsx, client/src/features/platform/AuthPage.jsx | foundation.spec.js, keyboard navigation |
| Ch2 CSS cascade, responsive layout and motion | client/src/ui/tokens.css, features/platform/platform.css | 360/768/1440 browser captures |
| Ch3 arrays and events | CollectionForm.jsx, Wardrobe.jsx, History.jsx | filtered archive, reorder, timed history |
| Ch4 REST, storage and async | apiClient.js, WorkspaceProvider.jsx, platform/controllers/archive.js | zone-separated draft/session data, auth and owner integration |
| Ch5 React router, HOC and state | router.jsx, AuthProvider.jsx, design and collection forms | reload and protected-route E2E |

Be ready to explain why a 32-byte bearer token is unrelated to the stored hash, why logout deletes a session, and why bcrypt work is separate from token hashing. Follow a PATCH from the controller through a transaction that advances a design pointer and inserts an immutable revision. A concurrent PATCH with the old expectedVersion returns 409. Demonstrate that deleting the visible design leaves the owner’s historic pins readable. Explain the per-user write that prevents concurrent look deletion from creating dangling collection slots.

The original slides archive was not supplied. These mappings use the revision booklet’s topic ranges.
