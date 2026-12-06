import { Id, ProductQuery } from '@waldorf/contracts'
import { ProductModel, productDto, publicCatalog } from '../models/product.js'
import { findPage, literalSearch } from '../../../utils/paged.js'
import { notFound } from '../../../utils/http.js'

export async function readProducts(input) {
  const options = ProductQuery.parse(input)
  const filter = { ...publicCatalog(), market: options.market }
  for (const field of ['brand', 'category']) {
    if (options[field]) filter[field] = options[field].toLowerCase()
  }
  if (options.q) filter.$and = [{ $or: [{ name: literalSearch(options.q) }, { url: options.q }] }]
  const { items, meta } = await findPage(ProductModel, filter, options, { 'source.fetchedAt': -1, _id: 1 })
  return { data: items.map(productDto), meta }
}

export const listProducts = readProducts

export async function getProduct(id) {
  const doc = await ProductModel.findOne({ ...publicCatalog(), _id: Id.parse(id) }).lean()
  if (!doc) throw notFound()
  return productDto(doc)
}
