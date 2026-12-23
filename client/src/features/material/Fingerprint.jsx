import { useEffect, useState } from 'react'
import { EmptyState, ErrorState, LoadingState, SourceBadge } from '../../ui/index.jsx'
import { api } from '../../services/apiClient.js'
import { massBars } from './massBars.js'
import { canonicalPattern, RENDERER_VERSION } from './pattern.js'

const names = {
  'target-gsm': 'Target mass per area', 'observed-gsm': 'Matched sample mass per area',
  'thermal-conductivity': 'Thermal conductivity', 'tensile-strength': 'Tensile strength',
  comfort: 'Comfort', stretch: 'Stretch', drape: 'Drape',
}

function useProfile(spec) {
  const request = spec ? JSON.stringify({ spec }) : ''
  const [result, setResult] = useState(null)
  const [attempt, retry] = useState(0)
  useEffect(() => {
    if (!request) return
    const controller = new AbortController()
    const timer = setTimeout(() => {
      api('/material/profile', { method: 'POST', body: JSON.parse(request), signal: controller.signal })
        .then(data => { if (!controller.signal.aborted) setResult({ request, attempt, data }) })
        .catch(error => { if (!controller.signal.aborted) setResult({ request, attempt, error }) })
    }, 280)
    return () => { clearTimeout(timer); controller.abort() }
  }, [request, attempt])
  return { ready: Boolean(request), result: result?.request === request && result?.attempt === attempt ? result : null,
    retry: () => retry(value => value + 1) }
}

function FingerprintMark({ spec }) {
  const request = spec ? JSON.stringify([
    RENDERER_VERSION,
    [...spec.composition].sort((a, b) => a.fiberId.localeCompare(b.fiberId, 'en')),
    spec.structure, canonicalPattern(spec.pattern), spec.weave,
  ]) : ''
  const [mark, setMark] = useState(null)
  useEffect(() => {
    if (!request || !crypto.subtle) return
    let active = true
    crypto.subtle.digest('SHA-256', new TextEncoder().encode(request)).then(bytes => {
      const id = Array.from(new Uint8Array(bytes), byte => byte.toString(16).padStart(2, '0')).join('')
      if (active) setMark({ request, id })
    }).catch(() => { if (active) setMark(null) })
    return () => { active = false }
  }, [request])
  if (!request || !mark || mark.request !== request) return null
  return <details className="material-mark"><summary>Design fingerprint</summary>
    <div className="material-mark-grid" aria-hidden="true">
      {Array.from(mark.id, (digit, i) => <span key={i} style={{ opacity: (Number.parseInt(digit, 16) + 2) / 17 }} />)}
    </div>
    <p className="machine">{mark.id}</p>
    <p className="muted">SHA-256 of normalized blend, structure and pattern geometry. Changes to these fields regenerate the mark.</p>
  </details>
}

function MetricValue({ metric }) {
  if (!metric || metric.status === 'unavailable') return <>Unavailable</>
  if (metric.status === 'observed') return <>{metric.sampleCount} matching sample{metric.sampleCount === 1 ? '' : 's'}</>
  return <>{metric.value} {metric.unit} ({metric.status.replaceAll('_', ' ')})</>
}

function SampleTable({ rows, count }) {
  if (!rows.length) return <EmptyState>No permitted library observations share this construction.</EmptyState>
  return <div className="stack">
    <p>Showing {rows.length} of {count} construction matches. Composition distance runs from 0 to 200 percentage points. Lower means closer.</p>
    <div className="table-scroll"><table>
      <thead><tr><th scope="col">Observed fabric</th><th scope="col">Blend distance</th><th scope="col">Mass (g/m²)</th><th scope="col">Reference</th></tr></thead>
      <tbody>{rows.map(row => <tr key={row.id}>
        <th scope="row">{row.name}</th><td>{row.distance ?? 'Unknown'}</td><td>{row.measuredGsm ?? 'Unavailable'}</td>
        <td><SourceBadge source={row.source} />{' '}{row.source.url &&
          <a href={row.source.url} target="_blank" rel="noreferrer">Open source</a>}</td>
      </tr>)}</tbody>
    </table></div>
  </div>
}

function MassChart({ profile, pinned }) {
  const rows = massBars(profile, pinned)
  return <figure className="material-chart">
    <figcaption><h3>Mass per area (g/m²)</h3>
      <p>Your target is your own entry. Sample values were reported by their sources. Bars start at zero.</p></figcaption>
    <ul className="material-bars">
      {rows.map(row => <li key={row.key} className={'is-' + row.kind}>
        <span className="material-bar-name">{row.label}</span>
        <span className="material-bar-track" aria-hidden="true">
          {row.value !== null && <span className="material-bar" style={{ width: row.share * 100 + '%' }} />}</span>
        <span className="material-bar-value">{row.value === null ? 'Unavailable' : row.value + ' g/m²'}</span>
      </li>)}
    </ul>
  </figure>
}

export default function Fingerprint({ spec, referenceSpec, pinned }) {
  const current = useProfile(spec)
  const baseline = useProfile(referenceSpec)
  const profile = current.result?.data
  const other = baseline.result?.data
  const observed = profile?.propertyMetrics.find(metric => metric.key === 'observed-gsm')
  const observedReference = other?.propertyMetrics.find(metric => metric.key === 'observed-gsm')
  const missing = profile?.propertyMetrics.filter(metric => metric.status === 'unavailable' && !metric.key.endsWith('-gsm')) ?? []
  return <div className="stack">
    {!current.ready && <EmptyState>Complete a valid blend to load the evidence profile.</EmptyState>}
    {current.ready && !current.result && <LoadingState>Comparing permitted textile observations…</LoadingState>}
    {current.result?.error && <ErrorState error={current.result.error} onRetry={current.retry} />}
    {pinned && !baseline.ready && <p>The pinned draft has an incomplete composition.</p>}
    {baseline.ready && !baseline.result && <LoadingState>Reading the pinned baseline…</LoadingState>}
    {baseline.result?.error && <ErrorState error={baseline.result.error} onRetry={baseline.retry} />}
    {profile && <>
      {!!missing.length && <p>No permitted measurement exists for {new Intl.ListFormat('en', { type: 'disjunction' }).format(missing.map(metric => names[metric.key].toLowerCase()))}.</p>}
      <MassChart profile={profile} pinned={other} />
      <details><summary>Property evidence and methods</summary>
        <div className="table-scroll"><table>
          <thead><tr><th scope="col">Metric</th><th scope="col">Current draft</th>{other && <th scope="col">Pinned draft</th>}
            <th scope="col">Method</th></tr></thead>
          <tbody>{profile.propertyMetrics.map(metric => <tr key={metric.key}>
            <th scope="row">{names[metric.key]}</th><td><MetricValue metric={metric} /></td>
            {other && <td><MetricValue metric={other.propertyMetrics.find(row => row.key === metric.key)} /></td>}
            <td>{metric.method ?? (metric.status === 'user_entered' ? 'User input' : 'Unavailable')}</td>
          </tr>)}</tbody>
        </table></div>
        {Number.isFinite(observed?.coverage) && <label className="stack">Current blend coverage for exact matches
          <span><meter min="0" max="1" value={observed.coverage} /> {observed.coverage * 100}%</span></label>}
        {Number.isFinite(observedReference?.coverage) && <label className="stack">Pinned blend coverage for exact matches
          <span><meter min="0" max="1" value={observedReference.coverage} /> {observedReference.coverage * 100}%</span></label>}
      </details>
      <details><summary>Observed library samples</summary>
        <p>Observed mass values belong to the source samples. The library omits measurement methods, so values stay separate.</p>
        <SampleTable rows={profile.comparedSamples} count={profile.comparableCount} />
      </details>
    </>}
    <FingerprintMark spec={spec} />
  </div>
}
