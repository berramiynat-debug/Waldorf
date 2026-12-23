import { afterEach, expect, test } from 'vitest'
import { ProductQuery } from '@waldorf/contracts'
import { configureClimatePorts } from '../ports.js'
import { loadCatalogProducts } from '../services/candidates.js'
import { syntheticProduct } from './fixtures.js'

afterEach(() => configureClimatePorts(null))

test('garment candidates never include home textiles, with or without a category', async () => {
  const rows = [{ ...syntheticProduct({ category: 'trousers' }), kind: 'fashion' }, { ...syntheticProduct({ category: 'bedding' }), kind: 'home' }]
  configureClimatePorts({ readProducts: async input => {
    const query = ProductQuery.parse(input)
    const data = rows.filter(row => (!query.scope || row.kind === query.scope) && (!query.category || row.category === query.category))
    return { data, meta: { page: query.page, limit: query.limit, total: data.length } }
  } })
  for (const category of [undefined, 'trousers']) {
    const { products, scope } = await loadCatalogProducts({ market: 'TR', category }, {})
    expect(products.map(row => row.category)).toEqual(['trousers'])
    expect(scope.total).toBe(1)
  }
})
