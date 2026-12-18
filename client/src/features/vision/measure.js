// The Mirror's local region measurements (Çağlar spec V1). Pure and deterministic; no fibre, brand or
// authenticity inference. Conventions:
// - normalized RGB (chromaticity) r = R / (R + G + B) on 8-bit sRGB values, averaged per pixel;
// - luma Y' = 0.2126 R' + 0.7152 G' + 0.0722 B' on gamma-encoded 8-bit values (display contrast, not physical
//   luminance); contrast = standard deviation of Y', RMS contrast = std / mean;
// - texture: share of interior pixels whose 3 × 3 Sobel gradient magnitude on Y' exceeds `edgeThreshold`.
export const MEASURE_METHOD = 'mirror-region-stats-v1'

export function measureRegion(rgba, width, height, { edgeThreshold = 64 } = {}) {
  if (!(rgba instanceof Uint8ClampedArray) || !Number.isInteger(width) || !Number.isInteger(height) || width < 1 || height < 1
    || rgba.length !== width * height * 4 || width * height > 4_194_304) throw new RangeError('Invalid region.')
  if (!Number.isFinite(edgeThreshold) || edgeThreshold <= 0) throw new RangeError('Edge threshold must be positive.')
  const luma = new Float32Array(width * height).fill(NaN)
  const rgb = [0, 0, 0]
  const chroma = [0, 0, 0]
  let pixels = 0
  let sum = 0
  let squares = 0
  for (let p = 0; p < width * height; p++) {
    const i = p * 4
    if (rgba[i + 3] < 128) continue
    const [r, g, b] = [rgba[i], rgba[i + 1], rgba[i + 2]]
    const y = 0.2126 * r + 0.7152 * g + 0.0722 * b
    luma[p] = y
    rgb[0] += r; rgb[1] += g; rgb[2] += b
    const total = r + g + b
    if (total) { chroma[0] += r / total; chroma[1] += g / total; chroma[2] += b / total } else chroma.forEach((_, c) => { chroma[c] += 1 / 3 })
    sum += y
    squares += y * y
    pixels++
  }
  if (!pixels) return { method: MEASURE_METHOD, pixels: 0, meanRgb: null, meanHex: null, normalizedRgb: null,
    lumaMean: null, lumaStd: null, rmsContrast: null, edgeDensity: null, edgeThreshold }
  let edges = 0
  let interior = 0
  for (let y = 1; y < height - 1; y++) {
    for (let x = 1; x < width - 1; x++) {
      const at = (dx, dy) => luma[(y + dy) * width + x + dx]
      const window = [at(-1, -1), at(0, -1), at(1, -1), at(-1, 0), at(1, 0), at(-1, 1), at(0, 1), at(1, 1)]
      if (Number.isNaN(at(0, 0)) || window.some(Number.isNaN)) continue
      const gx = window[2] + 2 * window[4] + window[7] - window[0] - 2 * window[3] - window[5]
      const gy = window[5] + 2 * window[6] + window[7] - window[0] - 2 * window[1] - window[2]
      interior++
      if (Math.hypot(gx, gy) > edgeThreshold) edges++
    }
  }
  const mean = sum / pixels
  const std = Math.sqrt(Math.max(0, squares / pixels - mean * mean))
  const meanRgb = rgb.map(value => value / pixels)
  return {
    method: MEASURE_METHOD, pixels, edgeThreshold,
    meanRgb: meanRgb.map(value => Math.round(value * 10) / 10),
    meanHex: '#' + meanRgb.map(value => Math.round(value).toString(16).padStart(2, '0')).join('').toUpperCase(),
    normalizedRgb: chroma.map(value => Math.round(value / pixels * 10000) / 10000),
    lumaMean: mean, lumaStd: std, rmsContrast: mean ? std / mean : null,
    edgeDensity: interior ? edges / interior : null,
  }
}
