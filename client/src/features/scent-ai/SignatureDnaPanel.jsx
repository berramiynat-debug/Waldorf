import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { api } from '../../services/apiClient.js'
import { useAuth } from '../../app/AuthProvider.jsx'
import { Button, EmptyState, ErrorState, Field, LoadingState, Panel, SourceBadge } from '../../ui/index.jsx'
import { formatPct, toFragranceSpec } from './fragranceUtils.js'

const LAYERS = [
  { key: 'top', label: 'Top' },
  { key: 'heart', label: 'Heart' },
  { key: 'base', label: 'Base' },
]

function parseList(value) {
  if (Array.isArray(value)) return value.map(item => String(item).trim()).filter(Boolean)
  return String(value || '').split(',').map(item => item.trim()).filter(Boolean)
}

function joinList(value) {
  if (Array.isArray(value)) return value.join(', ')
  return typeof value === 'string' ? value : ''
}

function preferencesFromPayload(data) {
  const root = data?.profile ?? data?.signature ?? data ?? {}
  const source = data?.preferences ?? root?.preferences ?? root ?? {}
  return {
    favoriteNotes: joinList(source?.favoriteNotes),
    avoidedNotes: joinList(source?.avoidedNotes),
    favoriteHouses: joinList(source?.favoriteHouses),
    styleContext: typeof source?.styleContext === 'string' ? source.styleContext : '',
  }
}

function versionFromPayload(data) {
  const root = data?.profile ?? data?.signature ?? data ?? {}
  const value = data?.preferencesVersion ?? data?.version ?? root?.preferencesVersion ?? root?.version ??
    root?.preferences?.version ?? data?.preferences?.version
  return Number.isInteger(value) ? value : null
}

function normalizeFrequency(value, count, total) {
  const number = typeof value === 'string' ? Number(value) : value
  if (typeof number === 'number' && Number.isFinite(number)) {
    return number > 1 ? number / 100 : Math.min(1, Math.max(0, number))
  }
  if (total > 0) return Math.min(1, Math.max(0, count / total))
  return 0
}

function extractProfile(data) {
  const root = data?.profile ?? data?.signature ?? data ?? {}
  const layersSource = root?.layers ?? root?.layerCounts ?? root?.counts ?? root?.layerDistribution ??
    data?.layers ?? data?.layerCounts ?? data?.counts ?? data?.layerDistribution ?? {}
  const readRaw = layer => layersSource?.[layer] ?? root?.[layer] ?? data?.[layer]
  const layerRows = LAYERS.map(({ key, label }) => {
    const raw = readRaw(key)
    let count = 0
    let rawFrequency
    if (typeof raw === 'number') count = raw
    else if (Array.isArray(raw)) count = raw.length
    else if (raw && typeof raw === 'object') {
      count = Number(raw.count ?? raw.total ?? raw.noteCount ?? raw.notes ?? raw.occurrences ?? 0) || 0
      rawFrequency = raw.frequency ?? raw.normalized ?? raw.rate ?? raw.share ?? raw.proportion
    }
    return { key, label, count, rawFrequency }
  })
  const sumCounts = layerRows.reduce((sum, row) => sum + row.count, 0)
  const declaredTotal = Number(root?.total ?? root?.totalCount ?? data?.total ?? data?.totalCount ?? data?.totalLayerNotes)
  const total = Number.isFinite(declaredTotal) && declaredTotal > 0 ? declaredTotal : sumCounts
  const rows = layerRows.map(row => ({
    ...row,
    frequency: normalizeFrequency(row.rawFrequency, row.count, total),
  }))
  rows.push({
    key: 'total', label: 'Total', count: total,
    frequency: total > 0 ? normalizeFrequency(root?.totalFrequency ?? data?.totalFrequency, total, total) : 0,
  })

  const rawContributions = data?.contributingDesigns ?? data?.contributingRevisions ?? data?.contributions ??
    data?.designs ?? root?.contributingDesigns ?? root?.contributingRevisions ?? root?.contributions ?? root?.designs ?? []
  const contributions = Array.isArray(rawContributions)
    ? rawContributions.map((item, index) => {
      if (typeof item === 'string') return { key: item + '-' + index, label: item, meta: '' }
      const label = item?.name ?? item?.designName ?? item?.title ?? item?.designId ?? item?.revisionId ?? 'Design ' + (index + 1)
      const metaParts = []
      if (item?.revisionId) metaParts.push('revision ' + item.revisionId)
      if (item?.version !== undefined && item?.version !== null) metaParts.push('v' + item.version)
      if (item?.kind) metaParts.push(item.kind)
      if (item?.updatedAt || item?.createdAt) metaParts.push(String(item.updatedAt ?? item.createdAt).slice(0, 10))
      return { key: String(item?.id ?? item?.revisionId ?? item?.designId ?? index), label: String(label), meta: metaParts.join(' · ') }
    })
    : []

  const rawRecommendations = data?.recommendations ?? data?.twins ?? data?.suggestions ?? data?.matches ??
    root?.recommendations ?? root?.twins ?? []
  const recommendations = Array.isArray(rawRecommendations)
    ? rawRecommendations.map((item, index) => {
      const candidate = item?.perfume ?? item?.candidate ?? item?.fragrance ?? item ?? {}
      const id = String(candidate.id ?? item?.perfumeId ?? item?.id ?? '')
      const groundingValue = item?.reason ?? item?.explanation ?? item?.grounding ?? item?.groundedIn ?? item?.basis ?? candidate?.reason
      const grounding = Array.isArray(groundingValue)
        ? groundingValue.map(value => typeof value === 'string' ? value : JSON.stringify(value)).join(', ')
        : typeof groundingValue === 'string' ? groundingValue
          : groundingValue && typeof groundingValue === 'object' ? JSON.stringify(groundingValue) : ''
      return {
        key: id || 'recommendation-' + index,
        id,
        name: candidate.name ?? item?.name ?? 'Unnamed fragrance',
        house: candidate.house ?? item?.house ?? candidate.brand ?? 'Unknown house',
        source: candidate.source ?? item?.source ?? null,
        score: item?.score ?? item?.similarityScore ?? null,
        coverage: item?.coverage ?? null,
        grounding,
      }
    })
    : []

  return { rows, total, contributions, recommendations }
}

function formatMetricPct(value) {
  const number = typeof value === 'string' ? Number(value) : value
  if (typeof number !== 'number' || !Number.isFinite(number)) return '—'
  const percent = number > 1 ? number : number * 100
  const rounded = Math.round(percent * 10) / 10
  return (Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1)) + '%'
}

export default function SignatureDnaPanel({ pyramid, validSpec }) {
  const { user, pending } = useAuth()
  const specResult = useMemo(() => validSpec || toFragranceSpec(pyramid), [validSpec, pyramid])
  const specKey = specResult.success ? JSON.stringify(specResult.data) : ''
  const userId = user?.id ?? ''

  const [state, setState] = useState({ loading: false, error: null, data: null })
  const [reloadKey, setReloadKey] = useState(0)
  const [prefs, setPrefs] = useState({ favoriteNotes: '', avoidedNotes: '', favoriteHouses: '', styleContext: '' })
  const [version, setVersion] = useState(null)
  const [saveState, setSaveState] = useState({ pending: false, error: null, notice: '' })

  useEffect(() => {
    if (!userId) return
    const controller = new AbortController()
    setState(previous => ({ ...previous, loading: true, error: null }))
    const specs = specKey ? [JSON.parse(specKey)] : []
    api('/signature/suggest', {
      method: 'POST',
      body: { action: 'compute', specs },
      signal: controller.signal,
    }).then(data => {
      if (controller.signal.aborted) return
      setState({ loading: false, error: null, data })
      setPrefs(preferencesFromPayload(data))
      setVersion(versionFromPayload(data))
    }).catch(error => {
      if (controller.signal.aborted) return
      setState(previous => ({ ...previous, loading: false, error }))
    })
    return () => controller.abort()
  }, [userId, specKey, reloadKey])

  if (pending) return <Panel><LoadingState>Checking your session…</LoadingState></Panel>

  if (!user) {
    return <Panel className="signature-panel">
      <div className="section-heading">
        <div>
          <p className="eyebrow">Signature DNA · S4</p>
          <h2>Private preference profile</h2>
        </div>
      </div>
      <EmptyState>
        <p>Sign in to build your private Signature DNA profile from your saved fragrance designs and stated preferences. No profile data is invented for signed-out visitors.</p>
        <p><Link to="/login" state={{ from: '/perfume?tab=signature' }}>Sign in to view Signature DNA</Link></p>
      </EmptyState>
    </Panel>
  }

  const profile = state.data ? extractProfile(state.data) : null
  const expectedVersion = version ?? profile?.version ?? 1

  function updatePref(field, value) {
    setPrefs(previous => ({ ...previous, [field]: value }))
  }

  async function submitPreferences(action) {
    setSaveState({ pending: true, error: null, notice: '' })
    const preferences = {
      favoriteNotes: parseList(prefs.favoriteNotes).map(item => item.toLowerCase()),
      avoidedNotes: parseList(prefs.avoidedNotes).map(item => item.toLowerCase()),
      favoriteHouses: parseList(prefs.favoriteHouses),
      styleContext: prefs.styleContext.trim() || null,
    }
    const nestedBody = action === 'savePreferences'
      ? { action, expectedVersion, preferences }
      : { action, expectedVersion }
    const flatBody = action === 'savePreferences'
      ? { action, expectedVersion, ...preferences }
      : { action, expectedVersion }
    try {
      let response
      try {
        response = await api('/signature/suggest', { method: 'POST', body: nestedBody })
      } catch (error) {
        if (action === 'savePreferences' && (error?.status === 400 || error?.status === 422)) {
          response = await api('/signature/suggest', { method: 'POST', body: flatBody })
        } else throw error
      }
      const nextVersion = versionFromPayload(response) ?? (Number.isInteger(response?.version) ? response.version : null)
      if (nextVersion !== null) setVersion(nextVersion)
      if (action === 'clearPreferences') {
        setPrefs({ favoriteNotes: '', avoidedNotes: '', favoriteHouses: '', styleContext: '' })
        setSaveState({ pending: false, error: null, notice: 'Preferences cleared.' })
      } else {
        setSaveState({ pending: false, error: null, notice: 'Preferences saved.' })
      }
      setReloadKey(value => value + 1)
    } catch (error) {
      setSaveState({ pending: false, error, notice: '' })
    }
  }

  return <div className="stack scent-module">
    <Panel className="signature-panel">
      <div className="section-heading">
        <div>
          <p className="eyebrow">Signature DNA · S4</p>
          <h2>Your private preference profile</h2>
        </div>
        <Button variant="quiet" className="small-button" onClick={() => setReloadKey(value => value + 1)}
          disabled={state.loading}>{state.loading ? 'Refreshing…' : 'Refresh profile'}</Button>
      </div>
      <p className="small-note">This profile is computed only from your own saved designs, your current workspace draft (when non-empty), and the preferences you save below. It is never shared publicly.</p>

      {state.loading && !state.data && <LoadingState>Computing your Signature DNA…</LoadingState>}
      {state.error && !state.data && <ErrorState error={state.error} onRetry={() => setReloadKey(value => value + 1)} />}
      {state.loading && state.data && <p role="status" className="small-note status-line">Refreshing your profile…</p>}
      {state.error && state.data && <ErrorState error={state.error} onRetry={() => setReloadKey(value => value + 1)} />}

      {profile && <div className="signature-content">
        <section aria-labelledby="dna-frequency-heading" className="dna-section">
          <h3 id="dna-frequency-heading">Layer-aware note frequencies</h3>
          <p className="small-note">Denominator: {profile.total} layer note {profile.total === 1 ? 'entry' : 'entries'} (top + heart + base) across contributing designs, revisions, and the current draft.</p>
          <ul className="dna-bars" aria-label="Layer frequency bar chart">
            {profile.rows.map(row => <li key={row.key} className="dna-bar-row">
              <div className="dna-bar-head">
                <span>{row.label}</span>
                <span className="mono-note">{row.count} · {formatPct(row.frequency)}</span>
              </div>
              <div className="dna-bar-track" aria-hidden="true">
                <span className={'dna-bar-fill dna-bar-' + row.key} style={{ width: formatPct(row.frequency) }} />
              </div>
            </li>)}
          </ul>
          <div className="table-scroll">
            <table className="dna-table">
              <caption>Layer counts and normalized frequencies (denominator: {profile.total})</caption>
              <thead>
                <tr><th scope="col">Layer</th><th scope="col">Count</th><th scope="col">Normalized frequency</th></tr>
              </thead>
              <tbody>
                {profile.rows.map(row => <tr key={row.key}>
                  <th scope="row">{row.label}</th>
                  <td>{row.count}</td>
                  <td>{formatPct(row.frequency)}</td>
                </tr>)}
              </tbody>
            </table>
          </div>
        </section>

        <div className="columns signature-columns">
          <section aria-labelledby="dna-contributors-heading">
            <h3 id="dna-contributors-heading">Contributing designs & revisions</h3>
            {profile.contributions.length === 0
              ? <EmptyState>No saved fragrance designs or revisions are contributing yet. Save a design in Fragnet to build your history.</EmptyState>
              : <ul className="contributor-list">
                {profile.contributions.map(item => <li key={item.key}>
                  <strong>{item.label}</strong>
                  {item.meta && <span className="mono-note">{item.meta}</span>}
                </li>)}
              </ul>}
          </section>

          <section aria-labelledby="dna-preferences-heading">
            <h3 id="dna-preferences-heading">Preferences</h3>
            <form className="stack" onSubmit={event => { event.preventDefault(); submitPreferences('savePreferences') }}>
              <Field label="Favorite notes (comma separated)" id="signature-favorite-notes">
                <input id="signature-favorite-notes" type="text" value={prefs.favoriteNotes}
                  placeholder="bergamot, rose, sandalwood"
                  onChange={event => updatePref('favoriteNotes', event.target.value)} />
              </Field>
              <Field label="Avoided notes (comma separated)" id="signature-avoided-notes">
                <input id="signature-avoided-notes" type="text" value={prefs.avoidedNotes}
                  placeholder="oud, patchouli" onChange={event => updatePref('avoidedNotes', event.target.value)} />
              </Field>
              <Field label="Favorite houses (comma separated)" id="signature-favorite-houses">
                <input id="signature-favorite-houses" type="text" value={prefs.favoriteHouses}
                  placeholder="Maison Lumen" onChange={event => updatePref('favoriteHouses', event.target.value)} />
              </Field>
              <Field label="Style context" id="signature-style-context">
                <textarea id="signature-style-context" rows={2} maxLength={120} value={prefs.styleContext}
                  placeholder="Evening, cool weather, understated elegance…"
                  onChange={event => updatePref('styleContext', event.target.value)} />
              </Field>
              {saveState.notice && <p role="status" className="small-note status-line">{saveState.notice}</p>}
              {saveState.error && <ErrorState error={saveState.error} />}
              <div className="actions">
                <Button type="submit" disabled={saveState.pending}>{saveState.pending ? 'Saving…' : 'Save Preferences'}</Button>
                <Button variant="quiet" disabled={saveState.pending}
                  onClick={() => submitPreferences('clearPreferences')}>Clear Preferences</Button>
              </div>
            </form>
          </section>
        </div>

        <section aria-labelledby="dna-recommendations-heading">
          <h3 id="dna-recommendations-heading">Grounded Twin recommendations</h3>
          {profile.recommendations.length === 0
            ? <EmptyState>No grounded recommendations yet. Add favorite notes or save designs so Twin matches can be grounded in your profile.</EmptyState>
            : <ul className="signature-recommendations">
              {profile.recommendations.map(item => <li key={item.key} className="recommendation-card">
                <div className="section-heading">
                  <div>
                    <h4>{item.name}</h4>
                    <p className="small-note">{item.house}</p>
                  </div>
                  <dl className="metric-grid compact-metrics">
                    <div><dt>Score</dt><dd>{formatMetricPct(item.score)}</dd></div>
                    <div><dt>Coverage</dt><dd>{formatMetricPct(item.coverage)}</dd></div>
                  </dl>
                </div>
                {item.source && <SourceBadge source={item.source} />}
                <p className="small-note">{item.grounding || 'Grounded in your saved fragrance designs and stated preferences.'}</p>
                {item.id && <Link className="button button-quiet small-button"
                  to={'/perfume?tab=twin&perfume=' + encodeURIComponent(item.id)}>Open in Fragrance Twin</Link>}
              </li>)}
            </ul>}
        </section>
      </div>}
    </Panel>
  </div>
}
