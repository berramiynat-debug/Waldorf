import { useId, useMemo, useState } from 'react'
import { Button, Dialog, ErrorState, Field } from '../../../ui/index.jsx'
import { climateApi, isPending } from '../api.js'
import { citySearchDates } from '../format.js'

const browserZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'
const zones = () => {
  try { return Intl.supportedValuesOf('timeZone') } catch { return ['UTC', 'Europe/Istanbul', 'Europe/London'] }
}

export function describeLocation(location) {
  if (!location) return 'No location selected'
  const where = location.label ?? location.city ?? 'Selected point'
  return location.coordinates ? `${where} (${location.coordinates.latitude}, ${location.coordinates.longitude}; ${location.timezone ?? 'timezone from forecast'})` : where
}

/**
 * Chooses a forecast location without any unapproved geocoder: city names resolve through the shared
 * weather gateway (Open-Meteo geocoding via the server), coordinates can be typed, and device
 * geolocation is requested only after explicit consent. Children, such as the dates, join the same row.
 */
export function LocationPicker({ value, onChange, children }) {
  const id = useId()
  const [mode, setMode] = useState('city')
  const [city, setCity] = useState('')
  const [lat, setLat] = useState('')
  const [lon, setLon] = useState('')
  const [zone, setZone] = useState(browserZone)
  const [candidates, setCandidates] = useState([])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  const [consent, setConsent] = useState(false)
  const zoneList = useMemo(zones, [])

  function choose(location) {
    setCandidates([])
    setError(null)
    onChange(location)
  }

  async function findCity(event) {
    event.preventDefault()
    if (city.trim().length < 2) return setError('Enter at least two characters.')
    setBusy(true)
    setError(null)
    setCandidates([])
    try {
      const result = await climateApi.forecast({ city: city.trim(), ...citySearchDates() })
      if (result.kind === 'disambiguation') {
        if (!result.locations.length) setError('No matching locations were found.')
        setCandidates(result.locations)
      } else if (result.kind === 'forecast') {
        const where = result.forecast.location
        choose({ label: [where.name, where.admin1, where.country].filter(Boolean).join(', '),
          coordinates: { latitude: where.latitude, longitude: where.longitude }, timezone: where.timezone })
      } else setError(result.reason ?? 'No forecast is available for this location.')
    } catch (problem) {
      setError(problem.code === 'WEATHER_LOCATION_NOT_FOUND' ? 'No matching locations were found.'
        : isPending(problem) ? 'City search is not available right now. Enter coordinates instead.'
          : problem)
    } finally {
      setBusy(false)
    }
  }

  function useCoordinates(event) {
    event.preventDefault()
    const latitude = Number(lat)
    const longitude = Number(lon)
    if (lat === '' || !Number.isFinite(latitude) || latitude < -90 || latitude > 90) return setError('Latitude must be between -90 and 90.')
    if (lon === '' || !Number.isFinite(longitude) || longitude < -180 || longitude > 180) return setError('Longitude must be between -180 and 180.')
    choose({ label: 'Coordinates', coordinates: { latitude, longitude }, timezone: zone })
  }

  function locate() {
    setConsent(false)
    if (!navigator.geolocation) return setError('This browser cannot share a location. Search for a city instead.')
    setBusy(true)
    navigator.geolocation.getCurrentPosition(position => {
      setBusy(false)
      const round = value => Math.round(value * 100) / 100
      choose({ label: 'Current location (approximate)', geolocated: true, timezone: browserZone(),
        coordinates: { latitude: round(position.coords.latitude), longitude: round(position.coords.longitude) } })
    }, problem => {
      setBusy(false)
      setError(problem.code === 1 ? 'Location permission was denied. Search for a city or enter coordinates instead.'
        : 'Your location could not be determined. Search for a city or enter coordinates instead.')
    }, { enableHighAccuracy: false, timeout: 10000, maximumAge: 600000 })
  }

  return <div className="stack climate-location">
    <div className="actions">
      <div className="words" role="group" aria-label="Location input">
        <button type="button" aria-pressed={mode === 'city'} onClick={() => setMode('city')}>City</button>
        <button type="button" aria-pressed={mode === 'coordinates'} onClick={() => setMode('coordinates')}>Coordinates</button>
      </div>
      <Button variant="text" onClick={() => setConsent(true)} disabled={busy}>Use my location</Button>
    </div>
    <div className="climate-bar">{mode === 'city' ? <form className="climate-inline" onSubmit={findCity}>
      <Field label="City" id={id + '-city'}><input id={id + '-city'} value={city} maxLength={100} autoComplete="address-level2"
        onChange={event => setCity(event.target.value)} placeholder="e.g. İzmir" /></Field>
      <Button type="submit" variant={value ? 'quiet' : 'primary'} disabled={busy}>{busy ? 'Searching…' : 'Find city'}</Button>
    </form> : <form className="climate-inline" onSubmit={useCoordinates}>
      <Field label="Latitude" id={id + '-lat'}><input id={id + '-lat'} inputMode="decimal" value={lat} onChange={event => setLat(event.target.value)} /></Field>
      <Field label="Longitude" id={id + '-lon'}><input id={id + '-lon'} inputMode="decimal" value={lon} onChange={event => setLon(event.target.value)} /></Field>
      <Field label="Timezone" id={id + '-zone'}><select id={id + '-zone'} value={zone} onChange={event => setZone(event.target.value)}>
        {zoneList.map(item => <option key={item} value={item}>{item}</option>)}</select></Field>
      <Button type="submit" variant={value ? 'quiet' : 'primary'}>Use coordinates</Button>
    </form>}{children}</div>
    {candidates.length > 0 && <fieldset className="climate-candidates">
      <legend>Several places match. Choose one:</legend>
      {candidates.map(item => <Button key={`${item.latitude},${item.longitude}`} variant="quiet" onClick={() => choose({
        label: [item.name, item.admin1, item.country].filter(Boolean).join(', '),
        coordinates: { latitude: item.latitude, longitude: item.longitude }, timezone: item.timezone ?? undefined })}>
        {[item.name, item.admin1, item.country].filter(Boolean).join(', ')} · {item.latitude.toFixed(2)}, {item.longitude.toFixed(2)}
      </Button>)}
    </fieldset>}
    {error && <ErrorState error={error} />}
    <p className="climate-muted" aria-live="polite">Selected: <strong>{describeLocation(value)}</strong></p>
    <Dialog open={consent} onClose={() => setConsent(false)} title="Share your location?">
      <div className="stack">
        <p>Your browser will ask for permission. Waldorf rounds the coordinates to about 1 km and sends them to its server,
          which requests the forecast from Open-Meteo with those rounded coordinates. They are not saved unless you save a trip,
          which stores them more coarsely (about 10 km).</p>
        <div className="actions"><Button onClick={locate}>Allow once</Button><Button variant="quiet" onClick={() => setConsent(false)}>Cancel</Button></div>
      </div>
    </Dialog>
  </div>
}
