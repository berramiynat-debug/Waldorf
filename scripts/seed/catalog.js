import { readFile, stat } from 'node:fs/promises'
import { parseArgs } from 'node:util'
import mongoose from 'mongoose'
import { config } from '../../server/src/config/env.js'
import { connectDb } from '../../server/src/config/db.js'
import { UserModel } from '../../server/src/modules/platform/models/auth.js'
import { importCatalog, importFragranceDataset, importTextileDataset, initializeGateway } from '../../server/src/services/data/index.js'
import { ApiError } from '../../server/src/utils/http.js'
import { digest } from '../../server/src/services/data/policy.js'

const { values, positionals } = parseArgs({
  allowPositionals: true, options: {
    file: { type: 'string' }, 'dry-run': { type: 'boolean' }, kind: { type: 'string', default: 'products' },
    source: { type: 'string' }, version: { type: 'string' }, format: { type: 'string' },
    stage: { type: 'boolean' }, publish: { type: 'string' },
    'collected-at': { type: 'string' }, brand: { type: 'string' }, market: { type: 'string' },
  },
})
const file = values.file ?? positionals[0]
const loaders = { products: importCatalog, fragrance: importFragranceDataset, textiles: importTextileDataset }
const dryRun = values['dry-run'] ?? false
if (Number(dryRun) + Number(Boolean(values.stage)) + Number(Boolean(values.publish)) > 1 ||
    (values.kind !== 'products' && (values.stage || values.publish))) {
  throw new Error('Choose one import phase. Staging and publication approvals apply to products.')
}
if (!file || !Object.hasOwn(loaders, values.kind) || (await stat(file)).size > 3 * 1024 * 1024) {
  throw new Error('Provide a supported catalogue and a JSON file up to 3 MiB.')
}
const bytes = await readFile(file)
let parsed
try { parsed = JSON.parse(bytes.toString('utf8').replace(/^\uFEFF/, '')) }
catch { throw new Error('The import file is not valid JSON.') }
const email = process.env.CATALOG_IMPORT_OPERATOR?.trim().toLowerCase()
if (!email) throw new Error('Set CATALOG_IMPORT_OPERATOR to a registered administrator email.')
const settings = config()
try {
  await connectDb(settings.mongoUri, { autoIndex: false, autoCreate: false })
  const admin = await UserModel.findOne({ email, role: 'admin' }).select('_id').lean()
  if (!admin) throw new Error('The named catalogue operator is not registered as admin.')
  const ctx = { userId: String(admin._id), role: 'admin', requestId: 'catalogue-cli' }
  if (!dryRun) await initializeGateway()
  const input = values.kind !== 'products' ? parsed : Array.isArray(parsed) ? {
    records: parsed, source: values.source ?? process.env.CATALOG_LICENSED_PROVIDER ?? process.env.CATALOG_PROVIDER,
    version: values.version, collectedAt: values['collected-at'], market: values.market, brand: values.brand, format: values.format, dryRun,
  } : { ...parsed, dryRun }
  if (values.kind === 'products') Object.assign(input, { stage: values.stage ?? input.stage, approval: values.publish ?? input.approval })
  if (values.kind === 'products' && !Array.isArray(input.records)) throw new Error('The CLI accepts local files only.')
  const result = await loaders[values.kind](input, ctx, { dryRun, fileHash: digest(bytes) })
  console.log(JSON.stringify(result, null, 2))
} catch (error) {
  console.error(error.code ?? error.name, error instanceof ApiError ? error.message : 'Import configuration, schema, or database validation failed.')
  process.exitCode = 1
} finally {
  await mongoose.disconnect()
}
