import { useEffect, useState } from 'react'
import { Button } from '../../../ui/index.jsx'
import { formatInstant } from '../format.js'

export const REFRESH_COOLDOWN_MS = 60_000

/** Data freshness, provider attribution and a refresh control with a cooldown (no polling). */
export function Freshness({ forecast, onRefresh, refreshing, lastRequestAt }) {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 15_000)
    return () => clearInterval(timer)
  }, [])
  const stale = forecast.stale || (forecast.freshUntil && now >= Date.parse(forecast.freshUntil))
  const wait = lastRequestAt ? Math.max(0, REFRESH_COOLDOWN_MS - (now - lastRequestAt)) : 0
  return <div className={'climate-freshness' + (stale ? ' is-stale' : '')} role="status">
    <p><strong>{stale ? 'Stale forecast' : 'Forecast'}</strong> · model output, not observations · fetched {formatInstant(forecast.fetchedAt, forecast.timezone)}
      {forecast.freshUntil && <> · fresh until {formatInstant(forecast.freshUntil, forecast.timezone)}</>}
      {forecast.cacheHit && ' · served from the shared cache'}</p>
    {stale && <p>This forecast is older than its freshness window. Refresh before relying on it.</p>}
    <p className="source">{forecast.attribution} <a href="https://open-meteo.com/" target="_blank" rel="noreferrer">Weather data by Open-Meteo.com</a></p>
    {onRefresh && <Button variant="quiet" onClick={onRefresh} disabled={refreshing || wait > 0}>
      {refreshing ? 'Refreshing…' : wait > 0 ? `Refresh available in ${Math.ceil(wait / 1000)} s` : 'Refresh forecast'}</Button>}
  </div>
}
