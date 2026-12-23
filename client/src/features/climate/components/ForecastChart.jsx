import { useId, useMemo, useState } from 'react'
import { Field } from '../../../ui/index.jsx'
import { useWidth } from '../../../ui/useWidth.js'
import { dayLabel, linePath, measure, niceRange, wallHour, windValue } from '../format.js'

const H = 280
const PAD = { left: 40, right: 60, top: 14, bottom: 30 }
// Shape tells the series apart, so the chart also reads without its colors.
const samples = {
  temperature: <path className="chart-temp" d="M0 9H34" />,
  precipitation: <path className="chart-rain" d="M4 18V6h7v12zM14 18V1h7v17zM24 18V9h7v9z" />,
  wind: <path className="chart-wind" d="M0 9H34" />,
}

/**
 * Hourly forecast chart in the forecast's local time. Missing values are gaps, never zeros.
 * The data table below is the accessible equivalent of the chart.
 */
export function ForecastChart({ forecast, windUnit = 'km/h' }) {
  const id = useId()
  const days = forecast.daily.map(day => day.date)
  const [chosenDay, setDay] = useState('all')
  const [chosenHour, setHour] = useState('')
  const [series, setSeries] = useState({ temperature: true, precipitation: true, wind: false })
  // A reload can drop the chosen day or hour; fall back instead of drawing an empty chart.
  const day = chosenDay === 'all' || days.includes(chosenDay) ? chosenDay : 'all'
  const hours = useMemo(() => forecast.hourly.filter(hour => day === 'all' || hour.date === day), [forecast, day])
  const hourIndex = hours.findIndex(hour => hour.time === chosenHour)
  const inspected = hourIndex >= 0 ? hours[hourIndex] : null
  const [host, W] = useWidth()
  const innerW = W - PAD.left - PAD.right
  const innerH = H - PAD.top - PAD.bottom
  const temps = hours.map(hour => hour.temperatureC)
  const winds = hours.map(hour => windValue(hour.windKmh, windUnit))
  const rain = hours.map(hour => hour.precipitationMm)
  const tRange = niceRange(temps) ?? { min: 0, max: 1 }
  const wRange = niceRange(winds, 0) ?? { min: 0, max: 1 }
  const rMax = Math.max(1, ...rain.filter(Number.isFinite))
  const step = hours.length > 1 ? innerW / (hours.length - 1) : innerW
  const missing = temps.filter(value => !Number.isFinite(value)).length
  const tickEvery = Math.max(1, Math.ceil(hours.length / Math.max(2, Math.floor(innerW / (day === 'all' ? 100 : 60)))))
  const summary = `Hourly forecast for ${day === 'all' ? 'all days' : dayLabel(day)}. Temperature ${tRange.min} to ${tRange.max} °C` +
    `${missing ? `, ${missing} hours missing` : ''}. A data table follows.`

  return <div className="stack climate-chart">
    <div className="section-heading">
    <div className="words" role="group" aria-label="Day">
      <button type="button" aria-pressed={day === 'all'} onClick={() => setDay('all')}>All days</button>
      {days.map(date => <button key={date} type="button" aria-pressed={day === date} onClick={() => setDay(date)}>{dayLabel(date)}</button>)}
    </div>
    <fieldset className="climate-legend">
      <legend className="sr-only">Series</legend>
      {[['temperature', 'Temperature (°C)'], ['precipitation', 'Precipitation (mm)'], ['wind', `Wind (${windUnit})`]].map(([key, label]) =>
        <label key={key}><input type="checkbox" checked={series[key]}
          onChange={event => setSeries(value => ({ ...value, [key]: event.target.checked }))} />
          <svg width="34" height="18" aria-hidden="true">{samples[key]}</svg>{label}</label>)}
    </fieldset>
    </div>
    <div ref={host}><svg viewBox={`0 0 ${W} ${H}`} role="img" aria-labelledby={id + '-desc'} className="climate-svg" height={H}>
      <desc id={id + '-desc'}>{summary}</desc>
      <g transform={`translate(${PAD.left},${PAD.top})`}>
        <rect width={innerW} height={innerH} className="chart-frame" />
        {series.precipitation && rain.map((value, index) => Number.isFinite(value) && value > 0 &&
          <rect key={index} className="chart-rain" x={index * step - Math.max(1, step * 0.35)} width={Math.max(2, step * 0.7)}
            y={innerH - (value / rMax) * innerH} height={(value / rMax) * innerH} />)}
        {series.temperature && <path className="chart-temp" d={linePath(temps, { width: innerW, height: innerH, ...tRange })} />}
        {series.wind && <path className="chart-wind" d={linePath(winds, { width: innerW, height: innerH, ...wRange })} />}
        {hours.map((hour, index) => index % tickEvery === 0 && <text key={hour.time} className="chart-tick" x={index * step}
          y={innerH + 18} textAnchor="middle">{day === 'all' ? hour.time.slice(5, 10) + ' ' : ''}{wallHour(hour.time)}</text>)}
        <text className="chart-tick" x={-8} y={8} textAnchor="end">{tRange.max}°</text>
        <text className="chart-tick" x={-8} y={innerH} textAnchor="end">{tRange.min}°</text>
        {series.precipitation && <text className="chart-tick" x={innerW - 6} y={14} textAnchor="end">{Math.round(rMax * 10) / 10} mm max</text>}
        {series.wind && [[wRange.max, 8], [wRange.min, innerH]].map(([value, y]) => <text key={y} className="chart-tick" x={innerW + 6} y={y}>{value} {windUnit}</text>)}
        {inspected && <line className="chart-marker" x1={hourIndex * step} x2={hourIndex * step} y1={0} y2={innerH} />}
      </g>
    </svg></div>
    <div className="climate-inline">
      <Field label="Inspect an hour" id={id + '-hour'}><select id={id + '-hour'} value={inspected ? chosenHour : ''}
        onChange={event => setHour(event.target.value)}>
        <option value="">Choose an hour</option>
        {hours.map(hour => <option key={hour.time} value={hour.time}>{hour.time.replace('T', ' ')}</option>)}</select></Field>
      <p aria-live="polite" className="climate-readout">{inspected ? <>{inspected.time.replace('T', ' ')} · {measure(inspected.temperatureC, '°C')} ·
        humidity {measure(inspected.humidityPct, '%', 0)} · wind {measure(windValue(inspected.windKmh, windUnit), windUnit)} ·
        precipitation {measure(inspected.precipitationMm, 'mm')} · chance of precipitation {measure(inspected.precipitationProbabilityPct, '%', 0)} · {inspected.weatherLabel ?? 'conditions unknown'}</> : 'No hour selected.'}</p>
    </div>
    <p className="climate-muted">Times are local to {forecast.timezone}. Gaps mark hours without data.
      {forecast.precipitationProbabilityAvailable ? '' : ' The provider returned no precipitation probability for these hours.'}</p>
    <details>
      <summary>Show hourly data table</summary>
      <div className="table-scroll"><table>
        <caption className="sr-only">Hourly forecast values</caption>
        <thead><tr><th scope="col">Local time</th><th scope="col">Temperature</th><th scope="col">Humidity</th>
          <th scope="col">Wind</th><th scope="col">Precipitation</th><th scope="col">Chance</th><th scope="col">Conditions</th></tr></thead>
        <tbody>{hours.map(hour => <tr key={hour.time}>
          <th scope="row">{hour.time.replace('T', ' ')}</th><td>{measure(hour.temperatureC, '°C')}</td><td>{measure(hour.humidityPct, '%', 0)}</td>
          <td>{measure(windValue(hour.windKmh, windUnit), windUnit)}</td><td>{measure(hour.precipitationMm, 'mm')}</td>
          <td>{measure(hour.precipitationProbabilityPct, '%', 0)}</td>
          <td>{hour.weatherLabel ?? (hour.weatherCode === null ? 'n/a' : 'WMO ' + hour.weatherCode)}</td></tr>)}</tbody>
      </table></div>
    </details>
  </div>
}
