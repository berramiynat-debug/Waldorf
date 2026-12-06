import { Composition, Currency, Hex, PatternKind, Structures } from '@waldorf/contracts'
import { ProductData } from '../models/product.js'
import { fiberAlias, searchKey } from './library.js'

export const hosts = Object.freeze({
  zara: ['zara.com', 'www.zara.com'],
  bershka: ['bershka.com', 'www.bershka.com'],
  massimodutti: ['massimodutti.com', 'www.massimodutti.com'],
  stradivarius: ['stradivarius.com', 'www.stradivarius.com'],
  oysho: ['oysho.com', 'www.oysho.com'],
  pullandbear: ['pullandbear.com', 'www.pullandbear.com'],
})
function text(value) {
  return typeof value === 'string' ? value.replace(/[\p{Cc}\p{Cf}<>]/gu, '').trim().slice(0, 120) || null : null
}
function valid(schema, value) {
  return schema.safeParse(value).data ?? null
}
export function allowedProductUrl(value, brand, market) {
  if (!Object.hasOwn(hosts, brand) || typeof value !== 'string' || value.length > 1500) return null
  try {
    const url = new URL(value)
    if (url.protocol !== 'https:' || url.username || url.password || url.port ||
        !hosts[brand].includes(url.hostname) || url.pathname.split('/')[1]?.toUpperCase() !== market) return null
    url.hash = ''
    const colorId = url.searchParams.get('v1')
    url.search = ''
    if (/^\d{1,18}$/.test(colorId ?? '')) url.searchParams.set('v1', colorId)
    return url.href
  } catch { return null }
}

const partLabels = new Map([
  ['shell', 'shell'], ['outer shell', 'shell'], ['outer', 'shell'], ['exterior', 'shell'], ['dis', 'shell'], ['dis kumas', 'shell'],
  ['lining', 'lining'], ['forro', 'lining'], ['astar', 'lining'],
  ['filling', 'filling'], ['padding', 'filling'], ['relleno', 'filling'], ['dolgu', 'filling'],
])

function canonicalFiber(label, percentage, lookup) {
  const fiberId = typeof label === 'string' ? lookup(label) : null
  const pct = typeof percentage === 'string' && /^\d+(?:[.,]\d{1,2})?%?$/.test(percentage.trim())
    ? Number(percentage.trim().replace(',', '.').replace('%', '')) : percentage
  return fiberId ? { fiberId, pct } : null
}
function parseVector(value, lookup) {
  if (!Array.isArray(value)) return null
  const list = value.map(item => canonicalFiber(item?.material ?? item?.fiber ?? item?.name ?? item?.label ?? item?.fiberId,
    item?.percentage ?? item?.percent ?? item?.pct ?? item?.value, lookup))
  return valid(Composition, list)
}

export function parseParts(raw, lookup = fiberAlias) {
  if (!raw || typeof raw !== 'object') return []
  const entries = Array.isArray(raw) ? raw : Object.entries(raw).map(([part, composition]) => ({ part, composition }))
  return entries.slice(0, 30).filter(item => item && typeof item === 'object').map(item => ({
    part: partLabels.get(searchKey(String(item.part ?? item.name ?? item.label ?? item.area ?? ''))) ?? 'other',
    composition: parseVector(item.composition ?? item.materials ?? item.fibers ?? item.components, lookup),
  }))
}

export function normalizeProduct(raw, { provider, brand, market, rightsReference, fetchedAt, lookup = fiberAlias }) {
  if (!raw || typeof raw !== 'object') return null
  const id = raw.product_id ?? raw.productId
  if ((typeof id !== 'string' && !Number.isSafeInteger(id)) || !/^\d{1,18}$/.test(String(id))) return null
  const url = allowedProductUrl(raw.url ?? raw.product_url, brand, market)
  if (!url || (raw.country && String(raw.country).toUpperCase() !== market) ||
      (raw.brand && String(raw.brand).toLowerCase() !== brand)) return null
  const name = text(raw.name ?? raw.title)
  if (!name) return null
  const color = Array.isArray(raw.colors)
    ? raw.colors.find(entry => entry?.name && entry.name === raw.color_name) :
      undefined
  const source = { provider, externalId: String(id), url, fetchedAt, mode: 'snapshot', license: rightsReference, rights: 'allowed' }
  const price = raw.price
  return valid(ProductData, {
    provider, externalId: String(id), market, brand, name,
    category: text(raw.category_name ?? raw.family_name_en ?? raw.family_name ?? raw.category)?.toLowerCase() ?? null, url,
    garmentParts: parseParts(raw.composition, lookup),
    pattern: valid(PatternKind, raw.pattern), structure: valid(Structures, raw.structure),
    colorHex: valid(Hex, raw.color_hex ?? color?.hex),
    price: typeof price === 'number' && Number.isFinite(price) && price >= 0 ? price : null,
    currency: valid(Currency, raw.currency), imageUrl: null, source,
  })
}
