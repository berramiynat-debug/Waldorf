// Detector evaluation (Rev.04 K-T07): greedy one-to-one matching by IoU at a fixed threshold.
// Reports TP/FP/FN, precision, recall and mean IoU of matches. No accuracy claim beyond the evaluated set.

export function iou(a, b) {
  const w = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x)
  const h = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y)
  if (w <= 0 || h <= 0) return 0
  const overlap = w * h
  return overlap / (a.w * a.h + b.w * b.h - overlap)
}

export function evaluateDetections(predicted, truth, threshold = 0.5) {
  const pairs = []
  predicted.forEach((p, pi) => truth.forEach((t, ti) => {
    const value = iou(p, t)
    if (value >= threshold) pairs.push([value, pi, ti])
  }))
  pairs.sort((a, b) => b[0] - a[0] || a[1] - b[1] || a[2] - b[2])
  const usedP = new Set()
  const usedT = new Set()
  const matches = []
  for (const [value, pi, ti] of pairs) {
    if (usedP.has(pi) || usedT.has(ti)) continue
    usedP.add(pi)
    usedT.add(ti)
    matches.push(value)
  }
  const tp = matches.length
  const fp = predicted.length - tp
  const fn = truth.length - tp
  return {
    threshold, tp, fp, fn,
    precision: predicted.length ? tp / predicted.length : null,
    recall: truth.length ? tp / truth.length : null,
    meanIoU: tp ? matches.reduce((sum, value) => sum + value, 0) / tp : null,
  }
}
