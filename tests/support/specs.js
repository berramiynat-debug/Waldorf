// Test-only designs. No catalog or live provider data is implied.
export const fabric = {
  composition: [{ fiberId: 'cotton', pct: 60 }, { fiberId: 'wool', pct: 35 }, { fiberId: 'elastane', pct: 5 }],
  structure: 'plain', pattern: { kind: 'solid', colors: ['#000000'], scale: 1, angleDeg: 0, repeat: 1 },
  weave: { rows: 2, cols: 2, cells: [0, 1, 1, 0], warpColor: '#000000', weftColor: '#354C41' },
  targetGsm: null, use: null, modelId: 'dress', sources: [],
}
export const fragrance = { top: [{ noteId: 'bergamot', intensity: 3 }], heart: [], base: [], bottleStyle: 'glass', sources: [] }
export const nowSource = () => ({
  provider: 'test-fixture', externalId: '987654321', url: 'https://www.zara.com/tr/test-p0987654321.html',
  fetchedAt: new Date().toISOString(), mode: 'snapshot', license: 'Fixture only', rights: 'allowed',
})
export const productEvidence = externalId => ({
  status: 'published', catalogKind: 'fashion', canonicalKey: 'fixture-' + externalId,
  dataVersion: 'fixture-v1', shellVerified: true, shellEvidence: 'Synthetic test vector',
  identityEvidence: 'Synthetic test identifier',
})
export const productData = () => ({
  provider: 'test-fixture', externalId: '987654321', brand: 'zara', market: 'TR', name: 'Test-only jacket',
  category: 'jackets', url: 'https://www.zara.com/tr/test-p0987654321.html', pattern: 'solid', structure: null,
  garmentParts: [
    { part: 'shell', composition: [{ fiberId: 'cotton', pct: 65 }, { fiberId: 'wool', pct: 30 }, { fiberId: 'elastane', pct: 5 }] },
    { part: 'lining', composition: [{ fiberId: 'viscose', pct: 100 }] },
  ],
  colorHex: '#333333', price: 1200, currency: 'TRY', imageUrl: null, source: nowSource(),
})
