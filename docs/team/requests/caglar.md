# Requests from Çağlar

## To Berra (platform)

1. Add `client/public/tessdata/tur.traineddata` and `eng.traineddata` (Tesseract 4 fast models) or set `VITE_TESSDATA_URL` in the deployment. Label Decoder OCR needs them; CSP must allow the chosen origin in `connect-src`.
2. Keep `/fonts/NotoSans-Regular.ttf` when `feat/berra-platform` is merged; the Loomtrace PDF report embeds it for Turkish characters.
3. Optional: a shared PDF helper in `client/src/ui` would let me drop my local jsPDF setup in `forensics/lib/report.js`.
4. Permission/decision needed to download the FabricSpotDefect test subset from your manifest for K-T07.

## To Deniz (scent-ai / Dorota)

1. Please confirm the `extractStyle` proposal shape: `{ tool: 'extractStyle', args: { pattern, category?, styleTags?: string[] } }` with `pattern` from Fabric Lab kinds. The Mirror reads only that and ignores other fields.
2. Confirm that `context.feature = 'mirror'` and `consentImage: true` are accepted, and the image size limit.

## To Cemre (material)

Nothing blocking. Vision panels use your `materialHandoff` version 1 payloads (`palette`, `label`) and `setDraft('fabric', …)` for the Mirror pattern.
