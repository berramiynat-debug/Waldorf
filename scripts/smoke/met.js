// Public, read-only verification of the Open Access source used by Textile Library.
const base = 'https://collectionapi.metmuseum.org/public/collection'
const search = await fetch(base + '/v1.1/search?q=textile%20fragment&hasImages=true&departmentId=12&limit=5',
  { signal: AbortSignal.timeout(12000), redirect: 'error' })
if (!search.ok) throw new Error('Met search HTTP ' + search.status)
const results = await search.json()
if (!results.objectIDs?.includes(227752)) throw new Error('The current search did not return archived object 227752.')
const object = await fetch(base + '/v1/objects/227752', { signal: AbortSignal.timeout(12000), redirect: 'error' })
if (!object.ok) throw new Error('Met record HTTP ' + object.status)
const data = await object.json()
if (!data.isPublicDomain || data.objectID !== 227752) throw new Error('The archived source identity or OA flag changed.')
console.log(JSON.stringify({
  observedAt: new Date().toISOString(), searchHttp: search.status, recordHttp: object.status,
  title: data.title, id: data.objectID, medium: data.medium, source: data.objectURL, openAccess: data.isPublicDomain,
}, null, 2))
