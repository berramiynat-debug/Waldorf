# Vision panels (Mirror, Label Decoder, Chromatic Extraction)

**Photographed labels.** Check every extracted value against the label, especially when a line is tilted or blurred. The local English photo trial on 2026-12-20 needed a manual correction even after cropping. OCR confidence is not proof of composition. Confirm each row and the full review before importing. See [the recorded run](../evidence/caglar.md).

Owner: Çağlar. Client-only module `client/src/features/vision`; `index.js` exports `MirrorPanel`, `LabelDecoderPanel` and `ChromaticExtractionPanel` (props: none). Discovery mounts them lazily inside its dialog. There is no vision server route; `server/src/modules/vision` is unchanged.

## Hand-off to Fabric Lab

All panels use Cemre's port: `navigate('/fabric', { state: { materialHandoff } })`.

- Palette: `{ kind: 'palette', payload: { version: 1, sourceRef, colors: [{ hex: '#RRGGBB', proportion }] } }`, proportions renormalized to sum 1 (±0.005).
- Label: `{ kind: 'label', payload: { version: 1, sourceRef, reviewed: true, composition: [{ fiberId, pct }] } }`, shell only, exactly 100 %, unique library fibre IDs, sent only after the operator ticks the review box.
- Mirror pattern: `setDraft('fabric', { ...fabricDraft, pattern: { ...pattern, kind } })` from `useWorkspace`; refused when no fabric draft exists.

## Chromatic Extraction

`extractPaletteResult(rgba, { k = 5, maxIterations = 20, mergeDeltaE = 6 })` in `palette.js` returns a PaletteResult: `{ colors: [{ hex, proportion, count, lab }], sampledCount, validCount, method: 'kmeans-lab-d65-v1', k, iterations, mergeDeltaE }`.

- sRGB → CIE L*a*b* (D65) per pixel; k-means in Lab, K 2–12, ≤ 20 Lloyd iterations with early stop, seeded from a stable 512-bin histogram (deterministic, no randomness).
- Up to 50,000 pixels. Larger crops use 25,000 adjacent pairs with deterministic xorshift32 jitter across equal strata. Histogram and Lloyd steps share exactly the same offsets. Alpha below 128 is excluded. An all-transparent crop returns `colors: []`. Ratios estimate the visible sample, so sparse colours can be missed.
- Clusters closer than ΔE76 6 are merged; display hex = mean sRGB of member pixels; sorted by population, ties by hex.
- Proportions sum to 1; edited palettes are renormalized to 4 decimals for the hand-off. Colours describe the photo, not a calibrated colorimeter reading.

## Image intake (all panels and Loomtrace)

`image.js`: PNG/JPEG/WebP only, checked by magic bytes (declared MIME must match; SVG rejected); ≤ 10 MiB; header width/height read before decoding (PNG IHDR, JPEG SOFn, WebP VP8/VP8L/VP8X) and limited to 16 MP; `createImageBitmap(..., { imageOrientation: 'from-image' })` applies EXIF orientation; preview ≤ 1024 px; SHA-256 of the file kept in memory for reports; metadata and pixels are never stored or uploaded. A newer file selection discards a slower earlier decode.

## Label Decoder

Fibre names can precede either percentage syntax, including `Pamuk %60 Polyester %40` and `Cotton: 60% / Polyester: 40%`. Match full normalized aliases. Ambiguous fragments or unmatched percent signs require review. Source spans are zero-based, half-open UTF-16 offsets within the original line. Changing the crop or image invalidates OCR, row approval, palette output and Mirror consent. Typing cancels pending recognition.

Optional OCR with Tesseract.js (crop, rotate 0/90/180/270°, grayscale contrast stretch, optional black/white threshold, cancel and retry) (`tur+eng`, language data from `VITE_TESSDATA_URL` or `/tessdata`) or typed text. Parser handles `%60 pamuk` and `60% cotton`, decimal commas, Turkish dotted capitals and the sections shell/ana kumaş, lining/astar, filling/dolgu. Terms are matched against `GET /library` fibre names and synonyms; unknown terms need a manual choice. Parts: shell, lining, filling, trim, other — never merged. Each row keeps its source line and character span; unknown terms stay as text with `fiberId: null`. `assessComposition(rows)` gives `complete` (all mapped, unique, exactly 100), `partial` (e.g. 70 + 20) or `unknown` (no rows) plus conflicts `UNMAPPED`, `DUPLICATE_FIBER`, `INVALID_PERCENT`, `OVER_100`. Each row needs operator confirmation and the whole label an explicit review; the result is labelled user_confirmed/observed, not verified. Only a complete shell is transferred. Care symbols are not interpreted. Label text is not persisted.

## The Mirror

Default, local only (`measure.js`, `mirror-region-stats-v1`): for the selected region, mean colour, normalized RGB (r : g : b chromaticity), mean luma Y′ (Rec.709 weights on 8-bit gamma-encoded values; display contrast, not physical luminance), σ(Y′) and RMS contrast, and edge density = share of interior pixels with 3 × 3 Sobel magnitude on Y′ above a user threshold (default 64). No fibre, brand, authenticity or composition inference. The region palette can be sent to Fabric Lab.

Optional: sends a photo to Deniz's `POST /dorota` only after explicit consent: `{ message, imageBase64 (without data URL prefix), consentImage: true, context: { feature: 'mirror' } }`. Only an `extractStyle` proposal is read; `pattern` must be one of the Fabric Lab pattern kinds, `styleTags` are de-duplicated plain words. 0 / 408 / 429 / 503 / `FEATURE_UNAVAILABLE` switch to manual mode, where the user picks the pattern themself. Deniz's Dorota accepts this request from `fb992a8` and answers `{ proposals: [{ tool: 'extractStyle', args }] }` (checked with a mocked AI response, not live).
