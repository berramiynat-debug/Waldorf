// Only a digest of the original file stays in this tab. The server DTO has no image identity.
// This prevents accidental substitutions, not deliberate changes to browser storage.
const validDigest = value => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value)
const key = item => 'waldorf:inspection-source:' + item.ownerId + ':' + item.id
const version = item => [item.revision ?? '', item.updatedAt].join('/')

export function sameInspectionVersion(opened, returned) {
  return opened.id === returned.id && opened.ownerId === returned.ownerId &&
    opened.revision === returned.revision && opened.updatedAt === returned.updatedAt
}

export function rememberSource(item, digest) {
  if (!validDigest(digest)) return
  try {
    sessionStorage.setItem(key(item), JSON.stringify({ version: version(item), digest }))
  } catch {
    // Storage can be unavailable. The open inspection still has its in-memory digest.
  }
}

export function readSource(item) {
  try {
    const stored = JSON.parse(sessionStorage.getItem(key(item)))
    return stored?.version === version(item) && validDigest(stored.digest) ? stored.digest : null
  } catch {
    return null
  }
}

export function matchesSource(item, photo, digest) {
  return validDigest(digest) && photo?.sha256 === digest &&
    photo.originalWidth === item.imageSize.w && photo.originalHeight === item.imageSize.h
}
