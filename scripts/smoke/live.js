const base = process.env.SMOKE_API_BASE_URL
if (!base || new URL(base).protocol !== 'https:') {
  console.error('Set SMOKE_API_BASE_URL to the approved public HTTPS API base, including /api/v1.')
  process.exitCode = 1
} else {
  const response = await fetch(base.replace(/\/$/, '') + '/health', { signal: AbortSignal.timeout(8000), redirect: 'error' })
  const payload = await response.json()
  if (!response.ok || payload.data?.status !== 'ok' || payload.data?.db !== 'up') process.exitCode = 1
  console.log(JSON.stringify({ endpoint: '/health', status: response.status, data: payload.data }))
}
