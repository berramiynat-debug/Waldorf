const MAX_SAMPLES = 50_000;

export function extractPalette(rgba, limit = 5) {
  if (!(rgba instanceof Uint8ClampedArray) || rgba.length % 4 !== 0 || !Number.isInteger(limit) || limit < 1 || limit > 12) {
    throw new RangeError('Invalid palette input.');
  }
  const bins = new Map();
  const stride = Math.max(1, Math.ceil(rgba.length / 4 / MAX_SAMPLES)) * 4;
  let count = 0;
  for (let i = 0; i < rgba.length; i += stride) {
    if (rgba[i + 3] < 128) continue;
    const [r, g, b] = rgba.subarray(i, i + 3);
    const key = (r >> 5) * 64 + (g >> 5) * 8 + (b >> 5);
    const bin = bins.get(key) ?? { r: 0, g: 0, b: 0, count: 0, key };
    bin.r += r;
    bin.g += g;
    bin.b += b;
    bin.count++;
    bins.set(key, bin);
    count++;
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

/**
 * Deterministic k-means (Rev.04 G06): seeded from the histogram palette above, at most `maxIterations`
 * Lloyd steps over a bounded, evenly strided sample of opaque pixels. Same image -> same palette.
 */
export function kmeansPalette(rgba, k = 5, maxIterations = 20) {
  if (!Number.isInteger(maxIterations) || maxIterations < 1 || maxIterations > 20) throw new RangeError('Use 1 to 20 iterations.');
  const seeds = extractPalette(rgba, k);
  if (!seeds.length) return [];
  const stride = Math.max(1, Math.ceil(rgba.length / 4 / MAX_SAMPLES)) * 4;
  const samples = [];
  for (let i = 0; i < rgba.length; i += stride) if (rgba[i + 3] >= 128) samples.push(i);
  let centers = seeds.map(({ hex }) => [1, 3, 5].map(offset => parseInt(hex.slice(offset, offset + 2), 16)));
  const labels = new Uint8Array(samples.length);
  for (let iteration = 0; iteration < maxIterations; iteration++) {
    const sums = centers.map(() => [0, 0, 0, 0]);
    let changed = iteration === 0;
    samples.forEach((offset, index) => {
      let best = 0;
      let distance = Infinity;
      centers.forEach((center, label) => {
        const squared = (rgba[offset] - center[0]) ** 2 + (rgba[offset + 1] - center[1]) ** 2 + (rgba[offset + 2] - center[2]) ** 2;
        if (squared < distance) { distance = squared; best = label; }
      });
      if (labels[index] !== best) changed = true;
      labels[index] = best;
      const sum = sums[best];
      sum[0] += rgba[offset]; sum[1] += rgba[offset + 1]; sum[2] += rgba[offset + 2]; sum[3]++;
    });
    // An empty cluster keeps its previous centre so the result stays deterministic.
    centers = centers.map((center, label) => sums[label][3] ? sums[label].slice(0, 3).map(value => value / sums[label][3]) : center);
    if (!changed) break;
  }
  const counts = centers.map(() => 0);
  for (const label of labels) counts[label]++;
  const toHex = center => '#' + center.map(value => Math.round(value).toString(16).padStart(2, '0')).join('').toUpperCase();
  const merged = new Map();
  centers.forEach((center, label) => {
    if (!counts[label]) return;
    const hex = toHex(center);
    merged.set(hex, (merged.get(hex) ?? 0) + counts[label]);
  });
  return [...merged].map(([hex, count]) => ({ hex, proportion: count / samples.length }))
    .sort((a, b) => b.proportion - a.proportion || (a.hex < b.hex ? -1 : 1));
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
