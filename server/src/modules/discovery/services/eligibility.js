import { Composition } from '@waldorf/contracts'

const evidenceFields = ['canonicalKey', 'identityEvidence', 'shellEvidence', 'dataVersion',
  'brand', 'category', 'provider', 'externalId', 'source.license', 'source.url', 'source.fetchedAt']

export const storedShellEvidence = { $and: [
  { $eq: ['$status', 'published'] },
  { $eq: ['$shellVerified', true] },
  { $in: ['$catalogKind', ['fashion', 'home']] },
  { $in: ['$source.mode', ['manual', 'snapshot']] },
  ...['provider', 'externalId', 'url'].map(key => ({ $eq: ['$' + key, '$source.' + key] })),
  ...evidenceFields.map(key => {
    const field = '$' + key
    return { $cond: [{ $eq: [{ $type: field }, 'string'] }, { $ne: [{ $trim: { input: field } }, ''] }, false] }
  }),
] }

export function completeShell(product) {
  const parts = product.garmentParts?.filter(item => item.part === 'shell')
  if (parts?.length !== 1) return null
  return Composition.safeParse(parts[0].composition).data ?? null
}

export function validShellComposition(product, fiberIds) {
  const shell = completeShell(product)
  return shell?.every(item => item.pct > 0 && fiberIds.has(item.fiberId)) ? shell : null
}

export function verifiedComposition(product, fiberIds) {
  return product.verifiedShell ? validShellComposition(product, fiberIds) : null
}
