# Vision panels (Mirror, Label Decoder, Chromatic Extraction)

Owner: Çağlar. Client-only module `client/src/features/vision`; `index.js` exports `MirrorPanel`, `LabelDecoderPanel` and `ChromaticExtractionPanel` (props: none). Discovery mounts them lazily inside its dialog. There is no vision server route; `server/src/modules/vision` is unchanged.

## Hand-off to Fabric Lab

All panels use Cemre's port: `navigate('/fabric', { state: { materialHandoff } })`.

- Palette: `{ kind: 'palette', payload: { version: 1, sourceRef, colors: [{ hex: '#RRGGBB', proportion }] } }`, proportions renormalized to sum 1 (±0.005).
- Label: `{ kind: 'label', payload: { version: 1, sourceRef, reviewed: true, composition: [{ fiberId, pct }] } }`, shell only, exactly 100 %, unique library fibre IDs, sent only after the operator ticks the review box.
- Mirror pattern: `setDraft('fabric', { ...fabricDraft, pattern: { ...pattern, kind } })` from `useWorkspace`; refused when no fabric draft exists.

## Chromatic Extraction

Image stays in the browser (PNG/JPEG/WebP ≤ 12 MB and ≤ 30 MP, preview ≤ 1024 px side, ≤ 50 000 sampled pixels). Seeded k-means (k = 5, ≤ 20 iterations, transparent pixels ignored) → deterministic colours with proportions. Users can remove colours; the rest is renormalized.

## Label Decoder

Optional OCR with Tesseract.js (`tur+eng`, language data from `VITE_TESSDATA_URL` or `/tessdata`) or typed text. Parser handles `%60 pamuk` and `60% cotton`, decimal commas, Turkish dotted capitals and the sections shell/ana kumaş, lining/astar, filling/dolgu. Terms are matched against `GET /library` fibre names and synonyms; unknown terms need a manual choice. Care symbols are not interpreted. Nothing is inferred: totals other than 100 % are invalid.

## The Mirror

Sends a photo to Deniz's `POST /dorota` only after explicit consent: `{ message, imageBase64 (without data URL prefix), consentImage: true, context: { feature: 'mirror' } }`. Only an `extractStyle` proposal is read; `pattern` must be one of the Fabric Lab pattern kinds, `styleTags` are de-duplicated plain words. 0 / 408 / 429 / 503 / `FEATURE_UNAVAILABLE` switch to manual mode, where the user picks the pattern themself.
