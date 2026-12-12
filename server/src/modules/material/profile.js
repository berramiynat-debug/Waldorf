const unsupported = [
  ['thermal-conductivity', 'W/(m·K)'],
  ['tensile-strength', null],
  ['comfort', null],
  ['stretch', '%'],
  ['drape', null],
]

export function compositionDistance(first, second) {
  if (!first?.length || !second?.length) return null
  const right = new Map(second.map(item => [item.fiberId, Math.round(item.pct * 100)]))
  let distance = 0
  for (const item of first) {
    distance += Math.abs(Math.round(item.pct * 100) - (right.get(item.fiberId) ?? 0))
    right.delete(item.fiberId)
  }
  for (const absent of right.values()) distance += absent
  return distance / 100
}

export function estimateAdditiveProxy(composition, observations, { unit, method }) {
  if (!unit || !method) return null
  const lookup = new Map()
  const repeats = new Set()
  const evidence = []
  for (const row of observations) {
    if (row.unit !== unit || row.method !== method || !Number.isFinite(row.value) || row.source?.rights !== 'allowed') continue
    if (lookup.has(row.fiberId)) repeats.add(row.fiberId)
    lookup.set(row.fiberId, row)
  }
  let coverage = 0
  let weighted = 0
  for (const { fiberId, pct } of composition) {
    const row = lookup.get(fiberId)
    if (!row || repeats.has(fiberId) || pct <= 0) continue
    const share = Math.round(pct * 100)
    coverage += share
    weighted += share * row.value
    evidence.push(row.source)
  }
  return coverage && Number.isFinite(weighted) ? { value: weighted / coverage, unit, method, status: 'estimated',
    coverage: coverage / 10000, sampleCount: evidence.length, evidence } : null
}

export function buildProfile(spec, library) {
  const comparables = library.samples.filter(row => row.source.rights === 'allowed' && row.structure === spec.structure)
    .map(row => {
      const { id, name, structure, composition, source, measuredGsm } = row
      return { id, name, structure, measuredGsm, source, distance: compositionDistance(spec.composition, composition) }
    })
  comparables.sort((a, b) => (a.distance ?? Infinity) - (b.distance ?? Infinity) ||
    Number(b.measuredGsm !== null) - Number(a.measuredGsm !== null) || a.id.localeCompare(b.id, 'en'))
  const matched = comparables.filter(row => row.distance === 0 && Number.isFinite(row.measuredGsm))
  const observations = matched.map(row => ({ sampleId: row.id, value: row.measuredGsm, unit: 'g/m²',
    method: null, status: 'measured', source: row.source }))
  const propertyMetrics = [
    { key: 'target-gsm', value: spec.targetGsm, unit: 'g/m²', method: null,
      status: spec.targetGsm === null ? 'unavailable' : 'user_entered', coverage: null, sampleCount: 0, evidence: [] },
    { key: 'observed-gsm', value: null, unit: 'g/m²', method: null,
      status: matched.length ? 'observed' : 'unavailable', coverage: matched.length ? 1 : null,
      sampleCount: matched.length, evidence: observations.slice(0, 12) },
    ...unsupported.map(([key, unit]) => ({ key, value: null, unit, method: null, status: 'unavailable',
      coverage: null, sampleCount: 0, evidence: [] })),
  ]
  return { propertyMetrics, comparedSamples: comparables.slice(0, 12), comparableCount: comparables.length }
}
