import { readFile, stat } from 'node:fs/promises'
import mongoose from 'mongoose'
import { z } from 'zod'
import { config } from '../../server/src/config/env.js'
import { connectDb } from '../../server/src/config/db.js'
import { ProductData, ProductModel, saveCatalog } from '../../server/src/modules/discovery/models/product.js'
import { allowedProductUrl } from '../../server/src/modules/discovery/services/normalize.js'

const { CATALOG_RIGHTS_REFERENCE: rights, CATALOG_RETENTION_HOURS: retention } = process.env
const file = process.argv[2]
if (!file || !rights || (await stat(file)).size > 512000) throw new Error('Supply a bounded import file and documented rights reference.')
const items = z.array(ProductData).min(1).max(20).parse(JSON.parse(await readFile(file, 'utf8')))
const rows = items.map(row => {
  const url = allowedProductUrl(row.url, row.brand.toLowerCase(), row.market)
  if (!url || !['manual', 'snapshot'].includes(row.source.mode) || row.source.rights !== 'allowed' || row.source.license !== rights ||
      row.provider !== row.source.provider || row.externalId !== row.source.externalId ||
      (row.source.url !== null && allowedProductUrl(row.source.url, row.brand.toLowerCase(), row.market) !== url)) {
    throw new Error('A record failed rights or provenance verification.')
  }
  return { ...row, brand: row.brand.toLowerCase(), category: row.category?.toLowerCase() ?? null, url, imageUrl: null,
    source: { ...row.source, url: row.source.url === null ? null : url } }
})
try {
  await connectDb(config().mongoUri)
  await ProductModel.init()
  console.log(JSON.stringify({ imported: await saveCatalog(rows, Number(retention)) }))
} finally {
  await mongoose.disconnect()
}
