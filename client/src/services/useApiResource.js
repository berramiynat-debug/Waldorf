import { useCallback, useEffect, useState } from 'react'
import { apiEnvelope } from './apiClient.js'

export function useDebouncedPath(path) {
  const [value, set] = useState(path)
  useEffect(() => {
    const timer = setTimeout(() => set(path), 250)
    return () => clearTimeout(timer)
  }, [path])
  return value
}

export function useCatalogMarket() {
  const [selection, setMarket] = useState(null)
  const available = useApiResource('/products/markets')
  const markets = available.data ?? []
  const preferred = ['TR', 'GB'].find(code => markets.includes(code)) ?? markets[0] ?? 'TR'
  return { market: selection ?? preferred, setMarket, markets, loading: selection === null && available.loading }
}

export function useApiResource(path, { all = false } = {}) {
  const [request, refresh] = useState(0)
  const [result, setResult] = useState(null)
  useEffect(() => {
    if (!path) return
    const controller = new AbortController()
    const options = { signal: controller.signal }
    async function load() {
      const first = await apiEnvelope(path, options)
      if (!all || !first.meta) return first
      const chunks = [first.data]
      for (let page = first.meta.page + 1; (page - 1) * first.meta.limit < first.meta.total; page += 1) {
        const query = new URL(path, 'https://waldorf.invalid')
        query.searchParams.set('page', String(page))
        chunks.push((await apiEnvelope(query.pathname + query.search, options)).data)
      }
      return { ...first, data: chunks.flat() }
    }
    load().then(envelope => {
      if (!controller.signal.aborted) setResult({ path, request, ...envelope })
    }).catch(error => {
      if (!controller.signal.aborted) setResult({ path, request, error })
    })
    return () => controller.abort()
  }, [path, request, all])
  const reload = useCallback(() => refresh(value => value + 1), [])
  const current = result?.path === path && result?.request === request ? result : null
  return { data: current?.data, meta: current?.meta, error: current?.error, loading: Boolean(path && !current), reload }
}
