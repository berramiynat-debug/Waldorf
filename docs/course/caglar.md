# Course notes — Çağlar

Course techniques used in my part and where they are:

- **HTML tables with `rowspan`, `colspan`, `thead`/`tbody`/`tfoot`**: `client/src/features/forensics/QualityTable.jsx` (strip rows spanned, server totals in the footer).
- **Forms and validation**: number inputs with `min`/`step`, required roll ID, labelled controls in `Loomtrace.jsx` and `GhostCut.jsx`; server-side Zod validation via shared contracts.
- **Canvas**: `ImageStage.jsx` draws the photo, mask/heat overlays and boxes; pointer drawing for regions.
- **SVG**: Ghost Cut layout with draggable, keyboard-movable pieces and an SVG download.
- **Web Workers and transferable buffers**: `lib/detect.worker.js`, `useScan.js` (progress, cancel).
- **Fetch / REST**: `api()` client against `/api/v1/inspections` and `/cut-plans`; status codes 201, 204, 404, 409, 422, 429.
- **Express + MongoDB**: router, auth middleware, rate limit, Mongoose models, transactions with a lock document.
- **Testing**: Vitest unit tests, Supertest API tests on an in-memory replica set.
- **Accessibility**: labels for every control, `role="alert"`/`status` messages, focusable SVG pieces with arrow keys and R.
