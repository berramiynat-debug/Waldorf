import { readFile } from 'node:fs/promises'
import { performance } from 'node:perf_hooks'
import { parseArgs } from 'node:util'
import mongoose from 'mongoose'
import { Market } from '@waldorf/contracts'
import { config } from '../../server/src/config/env.js'
import { connectDb } from '../../server/src/config/db.js'
import { UserModel } from '../../server/src/modules/platform/models/auth.js'
import { catalogueQueryPlan } from '../../server/src/services/data/release.js'
import { catalogueReleaseReport, getProduct, readNotes, readPerfumes, readProducts } from '../../server/src/services/data/index.js'
import { measureProviderRequests } from '../../server/src/services/data/http.js'
import { matchMaterial } from '../../server/src/modules/discovery/services/match.js'

const { values } = parseArgs({ options: {
  environment: { type: 'string' }, market: { type: 'string', default: 'TR' },
  'match-input': { type: 'string' }, iterations: { type: 'string', default: '20' },
} })
if (!['isolated-test', 'production'].includes(values.environment)) throw new Error('Specify the reviewed database environment.')
const market = Market.parse(values.market)
const iterations = Number(values.iterations)
if (!Number.isInteger(iterations) || iterations < 1 || iterations > 100) throw new Error('Use 1 to 100 probe iterations.')
if (process.env.EXTERNAL_REQUESTS_ENABLED === 'true' || process.env.PROVIDER_PAID_ENABLED === 'true') {
  throw new Error('Disable external provider requests before running the catalogue probe.')
}

try {
  await connectDb(config().mongoUri, { autoIndex: false, autoCreate: false })
  const email = process.env.CATALOG_IMPORT_OPERATOR?.trim().toLowerCase()
  const operator = email && await UserModel.findOne({ email, role: 'admin' }).select('_id').lean()
  if (!operator) throw new Error('The named report operator is not registered as admin.')
  const ctx = { userId: String(operator._id), role: 'admin', requestId: 'catalogue-evidence' }
  const summary = await catalogueReleaseReport(ctx)
  const query = { market, scope: 'fashion', limit: 20 }
  const match = values['match-input'] ? JSON.parse(await readFile(values['match-input'], 'utf8')) : null

  const results = await measureProviderRequests(async () => {
    const latency = { products: [], matches: [] }
    let observed
    for (let i = 0; i < iterations; i += 1) {
      const start = performance.now()
      observed = await readProducts(query)
      latency.products.push(performance.now() - start)
      if (match) {
        const beginMatch = performance.now()
        await matchMaterial({ ...match, market, page: 1, limit: 20 }, ctx)
        latency.matches.push(performance.now() - beginMatch)
      }
    }
    const first = observed
    const lastPage = Math.max(1, Math.ceil(first.meta.total / query.limit))
    const last = await readProducts({ ...query, page: lastPage })
    const selected = first.data[0] && await getProduct(first.data[0].id)
    const empty = await readProducts({ ...query, q: 'zz-waldorf-release-no-match-zz' })
    const brand = first.meta.brands.find(row => row.value)?.value
    const filtered = brand ? await readProducts({ ...query, brand }) : null
    const matchResults = match ? await matchMaterial({ ...match, market, page: 1, limit: 20 }, ctx) : null
    const [perfumes, notes] = await Promise.all([readPerfumes({ limit: 1 }), readNotes({ limit: 1 })])
    const p95 = samples => samples.length ? Number(samples.sort((a, b) => a - b)[Math.ceil(samples.length * .95) - 1].toFixed(2)) : null
    return {
      market, iterations, p95Milliseconds: { products: p95(latency.products), matches: p95(latency.matches) },
      total: first.meta.total, lastPage, firstPageRows: first.data.length, lastPageRows: last.data.length,
      selectedProductId: selected?.id ?? null, emptySearch: empty.meta.total,
      brandFilter: filtered && { brand, total: filtered.meta.total },
      matches: matchResults && { totalCandidates: matchResults.totalCandidates, bestMatchId: matchResults.matches[0]?.id ?? null },
      perfumes: perfumes.meta.total, notes: notes.meta.total, queryPlan: await catalogueQueryPlan(market),
    }
  })
  console.log(JSON.stringify({ environment: values.environment, ...summary, probe: results.data,
    providerRequests: results.providerRequests, providerHosts: results.counts }, null, 2))
  if (values.environment === 'production' && (!summary.thresholdsMet || !summary.fragrance.reconciled || results.providerRequests !== 0 ||
      !results.data.matches?.bestMatchId || results.data.emptySearch !== 0 || !results.data.lastPageRows ||
      results.data.p95Milliseconds.products > 2000 || results.data.p95Milliseconds.matches > 2000)) process.exitCode = 1
} catch (error) {
  console.error(error.code ?? error.name, error.message)
  process.exitCode = 1
} finally {
  await mongoose.disconnect()
}
