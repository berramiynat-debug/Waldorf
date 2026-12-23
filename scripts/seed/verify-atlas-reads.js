import assert from 'node:assert/strict'
import { Composition } from '@waldorf/contracts'
import { matchMaterial } from '../../server/src/modules/discovery/services/match.js'
import { catalogueReleaseReport, catalogueQueryPlan } from '../../server/src/services/data/release.js'
import { measureProviderRequests } from '../../server/src/services/data/http.js'

export async function catalogProbe(ctx, { readProducts, getProduct, market }) {
  const initial = performance.now()
  const result = await measureProviderRequests(async () => {
    const release = await catalogueReleaseReport(ctx)
    const query = { market, scope: 'fashion', limit: 20 }
    const first = await readProducts(query)
    const brand = first.data[0].brand
    const [last, filtered, empty, selected] = await Promise.all([
      readProducts({ ...query, page: Math.ceil(first.meta.total / query.limit) }),
      readProducts({ ...query, brand }),
      readProducts({ ...query, q: 'zz-waldorf-master-no-match-zz' }),
      getProduct(first.data[0].id),
    ])
    assert(first.data.length && last.data.length && filtered.data.every(row => row.brand === brand))
    assert.equal(empty.meta.total, 0)
    assert.equal(selected.id, first.data[0].id)
    const composition = Composition.parse(selected.garmentParts.find(row => row.part === 'shell').composition)
    const start = performance.now()
    const matches = await matchMaterial({ market, page: 1, limit: 3, spec: {
      composition, structure: 'other',
      pattern: { kind: 'solid', colors: ['#808080'], scale: 1, angleDeg: 0, repeat: 1 },
      weave: { rows: 1, cols: 1, cells: [0], warpColor: '#808080', weftColor: '#808080' },
      modelId: 'dress', targetGsm: null, use: null, sources: [],
    }, weights: { composition: 1, structure: 0, pattern: 0, color: 0, use: 0 } }, ctx)
    const matchMs = Math.round(performance.now() - start)
    assert.equal(matches.totalCandidates, first.meta.total)
    assert.equal(matches.matches[0]?.score, 100)
    return { market, release: release.counts, thresholdsMet: release.thresholdsMet,
      p1: first.data.length, lastPageRows: last.data.length, brand, filteredTotal: filtered.meta.total,
      missingSearch: empty.meta.total, reverseSourceId: selected.id, candidates: matches.totalCandidates,
      matchScore: matches.matches[0].score, matchMs, queryPlan: await catalogueQueryPlan(market) }
  })
  assert.equal(result.providerRequests, 0)
  return { ...result.data, providerRequests: result.providerRequests, totalProbeMs: Math.round(performance.now() - initial) }
}
