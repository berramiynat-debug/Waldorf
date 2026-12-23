const known = value => Number.isFinite(value) && value > 0

/**
 * Rows of the mass comparison chart: the user's targets beside each compared library sample, all in g/m².
 * `share` is the bar length relative to the largest known mass. A missing mass keeps `value` and `share` null,
 * so the chart can say "Unavailable" and never draws it as zero.
 */
export function massBars(profile, pinned) {
  const target = source => source?.propertyMetrics.find(metric => metric.key === 'target-gsm')?.value ?? null
  const rows = [
    { key: 'target', label: 'Your target', kind: 'target', value: target(profile) },
    ...(pinned ? [{ key: 'pinned', label: 'Pinned target', kind: 'target', value: target(pinned) }] : []),
    ...profile.comparedSamples.map(row => ({ key: row.id, label: row.name, kind: 'sample', value: row.measuredGsm })),
  ].map(row => ({ ...row, value: known(row.value) ? row.value : null }))
  const largest = Math.max(0, ...rows.map(row => row.value ?? 0))
  return rows.map(row => ({ ...row, share: row.value === null ? null : row.value / largest }))
}
