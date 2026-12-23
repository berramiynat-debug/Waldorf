import { resolvePort } from '../ports.js'

export const WARDROBE_LOOK_PAGES = 3
export const WARDROBE_PRODUCT_CAP = 120
export const CATALOG_PAGE_SIZE = 100
export const CATALOG_MAX_PAGES = 3
export const DEFAULT_CAPSULE_CATEGORIES = Object.freeze(['tshirt_polo', 'sweater_cardigan', 'trousers', 'outerwear_jacket',
  'outerwear_coat', 'dresses'])

/**
 * Owned wardrobe items: real catalogue products referenced by the actor's saved looks (Berra `looks.list`).
 * Products are re-read through the catalogue service, so withdrawn rows drop out instead of being shown.
 */
export async function loadWardrobeProducts(ctx) {
  const listLooks = await resolvePort('listLooks')
  const getProduct = await resolvePort('getProduct')
  const refs = []
  let looksRead = 0
  let lookTotal = 0
  for (let page = 1; page <= WARDROBE_LOOK_PAGES; page++) {
    const { data, meta } = await listLooks({ page, limit: 100 }, ctx)
    looksRead += data.length
    lookTotal = meta?.total ?? looksRead
    for (const look of data) for (const id of look.productRefs ?? []) if (!refs.includes(id)) refs.push(id)
    if (looksRead >= lookTotal || !data.length) break
  }
  const truncated = refs.length > WARDROBE_PRODUCT_CAP || looksRead < lookTotal
  const ids = refs.slice(0, WARDROBE_PRODUCT_CAP)
  const products = []
  const unavailable = []
  for (let index = 0; index < ids.length; index += 10) {
    const batch = await Promise.allSettled(ids.slice(index, index + 10).map(id => getProduct(id)))
    batch.forEach((row, offset) => {
      if (row.status === 'fulfilled') products.push({ ...row.value, origin: 'wardrobe' })
      else if (row.reason?.status === 404) unavailable.push(ids[index + offset])
      else throw row.reason
    })
  }
  return { products, scope: { source: 'wardrobe', looksRead, lookTotal, referenced: refs.length,
    evaluated: products.length, unavailable, truncated } }
}

/** Bounded catalogue candidates through Berra's DB-only read service. Never calls an external catalogue. */
export async function loadCatalogProducts({ market, category, maxPages = CATALOG_MAX_PAGES, pageSize = CATALOG_PAGE_SIZE }, ctx) {
  const readProducts = await resolvePort('readProducts')
  const products = []
  let total = 0
  for (let page = 1; page <= maxPages; page++) {
    const query = { market, scope: 'fashion', page, limit: pageSize }
    if (category) query.category = category
    const { data, meta } = await readProducts(query, ctx)
    total = meta?.total ?? data.length
    products.push(...data.map(row => ({ ...row, origin: 'catalog' })))
    if (products.length >= total || data.length < pageSize) break
  }
  return { products, scope: { source: 'catalog', market, category: category ?? null, evaluated: products.length, total,
    truncated: products.length < total, note: products.length < total
      ? 'Ranking covers the evaluated candidate set, not the whole catalogue.' : null } }
}

export async function loadCapsuleCatalog({ market, categories }, ctx) {
  const list = categories?.length ? categories : DEFAULT_CAPSULE_CATEGORIES
  const products = []
  const scopes = []
  for (const category of list) {
    const { products: rows, scope } = await loadCatalogProducts({ market, category, maxPages: 1, pageSize: 40 }, ctx)
    products.push(...rows)
    scopes.push(scope)
  }
  return { products, scope: { source: 'catalog', market, categories: list, defaultCategories: !categories?.length,
    evaluated: products.length, perCategory: scopes.map(({ category, evaluated, total, truncated }) => ({ category, evaluated, total, truncated })) } }
}
