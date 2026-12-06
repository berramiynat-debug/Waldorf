export function config(env = process.env) {
  const production = env.NODE_ENV === 'production'
  const origin = env.CLIENT_ORIGIN || (production ? '' : 'http://localhost:5173,http://127.0.0.1:5173')
  const origins = origin.split(',').map(value => value.trim()).filter(Boolean)
  if (!origins.length || origins.some(value => {
    const url = new URL(value)
    return url.origin !== value || (production ? url.protocol !== 'https:' : !['http:', 'https:'].includes(url.protocol))
  })) throw new Error('Provide exact CLIENT_ORIGIN URL(s). HTTPS is required in production.')
  const trustProxy = Number(env.TRUST_PROXY_HOPS || 0)
  if (!Number.isInteger(trustProxy) || trustProxy < 0 || trustProxy > 5) throw new Error('Invalid TRUST_PROXY_HOPS.')
  const port = Number(env.PORT || 3000)
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('Invalid PORT.')
  if (production && !env.MONGODB_URI) throw new Error('MONGODB_URI is required in production.')
  return {
    port, origins, trustProxy, production,
    mongoUri: env.MONGODB_URI || 'mongodb://127.0.0.1:27017/waldorf_dev?replicaSet=waldorf',
  }
}
