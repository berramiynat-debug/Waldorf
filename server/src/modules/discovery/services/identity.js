import { z } from 'zod'

const reference = z.string().trim().regex(/^[a-z0-9][a-z0-9._/-]{0,119}$/i)
const kinds = ['fashion', 'home', 'other']

export function canonicalBrand(value) {
  if (!value) return null
  const brand = value.normalize('NFKC').trim().toLowerCase()
  const compact = brand.replace(/[\s-]/g, '').replaceAll('&', 'and')
  return ['zarahome', 'massimodutti', 'pullandbear'].includes(compact) ? compact : brand
}

export const canonicalLookup = row => row.canonicalKey && { market: row.market, canonicalKey: row.canonicalKey }
export const canonicalLookupKey = row => 'canonical:' + JSON.stringify([row.market, row.canonicalKey])

export function validCanonicalIds(previous, row) {
  const providerKey = JSON.stringify([row.provider, row.brand, row.market, row.externalId])
  const provider = previous.get(providerKey)
  const canonical = row.canonicalKey && previous.get(canonicalLookupKey(row))
  return [provider, canonical && String(canonical._id) !== String(provider?._id) ? canonical : null].filter(Boolean)
}

export function reviewedIdentity(raw, brand, format, policy) {
  const home = brand === 'zarahome'
  if (format !== 'normalized' || raw.canonicalId === undefined) return home ? { catalogKind: 'home' } : null
  const id = reference.safeParse(raw.canonicalId).data
  const evidence = typeof raw.identityEvidence === 'string' && raw.identityEvidence.trim()
  const shellEvidence = typeof raw.shellEvidence === 'string' && raw.shellEvidence.trim()
  const kind = raw.catalogKind
  if (!id || !evidence || evidence.length > 300 || !kinds.includes(kind) || (home && kind !== 'home') ||
      (raw.shellVerified === true && (!shellEvidence || shellEvidence.length > 300)) || policy.storage !== 'persistent') return false
  return { canonicalKey: JSON.stringify([brand, id.toLowerCase()]), catalogKind: kind,
    identityEvidence: evidence, shellVerified: raw.shellVerified === true, shellEvidence: shellEvidence || null }
}
