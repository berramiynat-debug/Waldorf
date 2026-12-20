const MAX_SAMPLES = 50_000;

// Stratify the full crop into equal ranges of adjacent pairs. A fixed xorshift32
// seed jitters each selection independently of the pattern's period. Sampling
// both neighbours balances alternating pixels. Filter alpha only after selection.
function samplePixels(rgba, limit) {
  if (!(rgba instanceof Uint8ClampedArray) || rgba.length % 4 !== 0 || !Number.isInteger(limit) || limit < 1 || limit > 12) {
    throw new RangeError('Invalid palette input.');
  }
  const samples = []
  const pixels = rgba.length / 4
  const sampledCount = Math.min(pixels, MAX_SAMPLES)
  const take = i => { if (rgba[i + 3] >= 128) samples.push(i) }
  if (pixels <= MAX_SAMPLES) {
    for (let i = 0; i < rgba.length; i += 4) take(i)
  } else {
    let seed = 0x9e3779b9
    for (let pair = 0; pair < MAX_SAMPLES / 2; pair++) {
      seed ^= seed << 13
      seed ^= seed >>> 17
      seed ^= seed << 5
      const offset = Math.floor((pair + (seed >>> 0) / 2 ** 32) * pixels / MAX_SAMPLES) * 8
      take(offset)
      take((offset + 4) % rgba.length)
    }
  }
  return { samples, sampledCount }
}

export function extractPalette(rgba, limit = 5) {
  return histogram(rgba, samplePixels(rgba, limit).samples, limit)
}

function histogram(rgba, samples, limit) {
  const bins = new Map();
  const count = samples.length
  for (const i of samples) {
    const [r, g, b] = rgba.subarray(i, i + 3);
    const key = (r >> 5) * 64 + (g >> 5) * 8 + (b >> 5);
    const bin = bins.get(key) ?? { r: 0, g: 0, b: 0, count: 0, key };
    bin.r += r;
    bin.g += g;
    bin.b += b;
    bin.count++;
    bins.set(key, bin);
  }
  const ordered = [...bins.values()].sort((a, b) => b.count - a.count || a.key - b.key);
  const groups = ordered.slice(0, limit).map(bin => ({ ...bin }));
  for (const bin of ordered.slice(limit)) {
    let nearest;
    let distance = Infinity;
    for (const group of groups) {
      const squared = (group.r / group.count - bin.r / bin.count) ** 2
        + (group.g / group.count - bin.g / bin.count) ** 2 + (group.b / group.count - bin.b / bin.count) ** 2;
      if (squared < distance) {
        nearest = group;
        distance = squared;
      }
    }
    nearest.r += bin.r;
    nearest.g += bin.g;
    nearest.b += bin.b;
    nearest.count += bin.count;
  }
  return groups.sort((a, b) => b.count - a.count || a.key - b.key).map(group => ({
    hex: '#' + [group.r, group.g, group.b].map(value => Math.round(value / group.count).toString(16).padStart(2, '0')).join('').toUpperCase(),
    proportion: group.count / count,
  }));
}

export const PALETTE_METHOD = 'kmeans-lab-d65-v1'
export const MERGE_DELTA_E76 = 6

// sRGB (8-bit) → CIE L*a*b* with the D65 white point (IEC 61966-2-1 transfer, CIE 1976 formulas).
const linear = value => (value /= 255) <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4
const WHITE = [0.95047, 1, 1.08883]
const f = t => t > 216 / 24389 ? Math.cbrt(t) : (24389 / 27 * t + 16) / 116
export function srgbToLab(r, g, b) {
  const [R, G, B] = [r, g, b].map(linear)
  const xyz = [0.4124564 * R + 0.3575761 * G + 0.1804375 * B, 0.2126729 * R + 0.7151522 * G + 0.072175 * B,
    0.0193339 * R + 0.119192 * G + 0.9503041 * B].map((value, index) => f(value / WHITE[index]))
  return [116 * xyz[1] - 16, 500 * (xyz[0] - xyz[1]), 200 * (xyz[1] - xyz[2])]
}
/** CIE 1976 colour difference ΔE*ab (Euclidean distance in L*a*b*). */
export const deltaE76 = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2])
const hexOf = rgb => '#' + rgb.map(value => Math.round(value).toString(16).padStart(2, '0')).join('').toUpperCase()

/**
 * PaletteResult (Çağlar spec V2). Deterministic k-means in L*a*b* (D65): seeded from the stable histogram
 * palette above, at most `maxIterations` Lloyd steps (early stop when no label changes) over the same
 * stratified sample (alpha ≥ 128). Clusters closer than `mergeDeltaE` ΔE76 are merged.
 * The display hex is the mean sRGB of the member pixels. Sorted by population, ties by hex.
 */
export function extractPaletteResult(rgba, { k = 5, maxIterations = 20, mergeDeltaE = MERGE_DELTA_E76 } = {}) {
  if (!Number.isInteger(k) || k < 2 || k > 12) throw new RangeError('Use 2 to 12 colors.')
  if (!Number.isInteger(maxIterations) || maxIterations < 1 || maxIterations > 20) throw new RangeError('Use 1 to 20 iterations.')
  const { samples, sampledCount } = samplePixels(rgba, k)
  const seeds = histogram(rgba, samples, k)
  const empty = { colors: [], sampledCount, validCount: samples.length, method: PALETTE_METHOD, k, iterations: 0, mergeDeltaE }
  if (!seeds.length) return empty
  const labs = samples.map(offset => srgbToLab(rgba[offset], rgba[offset + 1], rgba[offset + 2]))
  let centers = seeds.map(({ hex }) => srgbToLab(...[1, 3, 5].map(offset => parseInt(hex.slice(offset, offset + 2), 16))))
  const labels = new Uint8Array(samples.length)
  let iterations = 0
  for (; iterations < maxIterations; iterations++) {
    const sums = centers.map(() => [0, 0, 0, 0])
    let changed = iterations === 0
    labs.forEach((lab, index) => {
      let best = 0
      let distance = Infinity
      centers.forEach((center, label) => {
        const squared = (lab[0] - center[0]) ** 2 + (lab[1] - center[1]) ** 2 + (lab[2] - center[2]) ** 2
        if (squared < distance) { distance = squared; best = label }
      })
      if (labels[index] !== best) changed = true
      labels[index] = best
      const sum = sums[best]
      sum[0] += lab[0]; sum[1] += lab[1]; sum[2] += lab[2]; sum[3]++
    })
    // An empty cluster keeps its previous centre so the result stays deterministic.
    centers = centers.map((center, label) => sums[label][3] ? sums[label].slice(0, 3).map(value => value / sums[label][3]) : center)
    if (!changed) { iterations++; break }
  }
  let clusters = centers.map((lab, label) => ({ lab, rgb: [0, 0, 0], count: 0, label }))
  samples.forEach((offset, index) => {
    const cluster = clusters[labels[index]]
    cluster.count++
    for (let c = 0; c < 3; c++) cluster.rgb[c] += rgba[offset + c]
  })
  clusters = clusters.filter(cluster => cluster.count).sort((a, b) => b.count - a.count || a.label - b.label)
  const merged = []
  for (const cluster of clusters) {
    const near = merged.find(item => deltaE76(item.lab, cluster.lab) < mergeDeltaE)
    if (!near) { merged.push({ ...cluster, rgb: [...cluster.rgb] }); continue }
    const total = near.count + cluster.count
    near.lab = near.lab.map((value, c) => (value * near.count + cluster.lab[c] * cluster.count) / total)
    near.rgb = near.rgb.map((value, c) => value + cluster.rgb[c])
    near.count = total
  }
  const colors = merged.map(cluster => ({ hex: hexOf(cluster.rgb.map(value => value / cluster.count)), count: cluster.count,
    proportion: cluster.count / samples.length, lab: cluster.lab.map(value => Math.round(value * 100) / 100) }))
    .sort((a, b) => b.count - a.count || (a.hex < b.hex ? -1 : 1))
  return { ...empty, colors, iterations }
}

/** Compatibility helper: colours only, [{hex, proportion}], same algorithm as extractPaletteResult. */
export function kmeansPalette(rgba, k = 5, maxIterations = 20) {
  return extractPaletteResult(rgba, { k, maxIterations }).colors.map(({ hex, proportion }) => ({ hex, proportion }))
}

/** Renormalizes edited palette proportions so they sum to 1 (Cemre's handoff accepts ±0.005). */
export function normalizePalette(colors) {
  const unique = new Map();
  for (const { hex, proportion } of colors) {
    const key = hex.toUpperCase();
    if (!/^#[0-9A-F]{6}$/.test(key) || !(proportion > 0)) continue;
    unique.set(key, (unique.get(key) ?? 0) + proportion);
  }
  const total = [...unique.values()].reduce((sum, value) => sum + value, 0);
  if (!total) return [];
  const rows = [...unique].map(([hex, value]) => ({ hex, proportion: Math.round(value / total * 10000) / 10000 }));
  const drift = 1 - rows.reduce((sum, row) => sum + row.proportion, 0);
  rows[0].proportion = Math.round((rows[0].proportion + drift) * 10000) / 10000;
  return rows;
}
