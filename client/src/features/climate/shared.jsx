import { useEffect, useId, useState } from 'react'
import { NavLink } from 'react-router-dom'
import { Field } from '../../ui/index.jsx'
import { climateApi } from './api.js'
import { conditionsError } from './input.js'

export { conditionsError, conditionsPayload, emptyConditions, toApiLocation } from './input.js'

export function ClimateNav() {
  return <nav className="climate-subnav" aria-label="Climate rooms">
    <NavLink to="/climate" end>Climate Couture</NavLink>
    <NavLink to="/climate/travel">Travel Capsule</NavLink>
  </nav>
}

/** Shared read-only policy: fiber list, category slots and versions published by the server. */
export function usePolicy() {
  const [policy, setPolicy] = useState(null)
  const [error, setError] = useState(null)
  useEffect(() => {
    const controller = new AbortController()
    climateApi.policy({ signal: controller.signal }).then(setPolicy).catch(problem => {
      if (!controller.signal.aborted) setError(problem)
    })
    return () => controller.abort()
  }, [])
  return { policy, error }
}

/** Manual planning assumption editor. Always labeled as an assumption, never as a forecast. */
export function ConditionsEditor({ value, onChange, legend = 'Planning assumption (not a forecast)' }) {
  const id = useId()
  const set = (key, next) => onChange({ ...value, [key]: next })
  const error = conditionsError(value)
  return <fieldset className="climate-prefs">
    <legend>{legend}</legend>
    <div className="climate-grid">
      {[['temperatureMinC', 'Min temperature (°C)'], ['temperatureMaxC', 'Max temperature (°C)'], ['humidityMeanPct', 'Humidity (%) optional'],
        ['windMaxKmh', 'Max wind (km/h) optional'], ['precipitationTotalMm', 'Precipitation (mm) optional']].map(([key, label]) =>
        <Field key={key} label={label} id={`${id}-${key}`}><input id={`${id}-${key}`} type="number" step="0.1" value={value[key]}
          onChange={event => set(key, event.target.value)} /></Field>)}
    </div>
    {error && <p className="error" role="alert">{error}</p>}
  </fieldset>
}
