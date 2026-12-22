import { useMemo, useState } from 'react'
import { api } from '../../services/apiClient.js'
import { Button, EmptyState, ErrorState, Field, LoadingState, Panel, SourceBadge } from '../../ui/index.jsx'
import { PYRAMID_LAYERS, toFragranceSpec } from './fragranceUtils.js'

const LIMIT = 10
const LAYER_LABELS = { top: 'Top', heart: 'Heart', base: 'Base' }

function toList(value) {
  if (!Array.isArray(value)) return []
  return value.map(item => {
    if (typeof item === 'string') return item
    if (item && typeof item === 'object') return String(item.noteId ?? item.id ?? item.name ?? '')
    return String(item)
  }).filter(Boolean)
}

function toPercentNumber(value) {
  const number = typeof value === 'string' ? Number(value) : value
  if (typeof number !== 'number' || !Number.isFinite(number)) return null
  return number > 0 && number <= 1 ? number * 100 : number
}

function formatMetricPct(value) {
  const percent = toPercentNumber(value)
  if (percent === null) return '—'
  const rounded = Math.round(percent * 10) / 10
  return (Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1)) + '%'
}

function formatRaw(value) {
  if (value === null || value === undefined || value === '') return '—'
  if (typeof value === 'number') return Number.isInteger(value) ? String(value) : value.toFixed(3).replace(/0+$/, '').replace(/\.$/, '')
  return String(value)
}

function normalizeLayer(rawLayer, userNoteIds, candidateLayer) {
  const raw = rawLayer && typeof rawLayer === 'object' && !Array.isArray(rawLayer) ? rawLayer : {}
  const rawStatus = typeof raw.status === 'string' ? raw.status : ''
  const skipped = rawStatus === 'skipped_user_empty' || (userNoteIds.length === 0 && rawStatus === '')
  const unknown = !skipped && (
    candidateLayer === null || rawLayer === null || raw.unknown === true || raw.candidateUnknown === true ||
    raw.unknownLayer === true || rawStatus === 'unknown' || rawStatus === 'unknown_candidate' ||
    raw.candidateNotes === null || raw.candidateLayer === null || raw.candidate === null
  )
  const matched = toList(raw.commonNotes ?? raw.matched ?? raw.common ?? raw.matchedNotes ?? raw.shared ?? raw.intersection ?? (Array.isArray(rawLayer) ? rawLayer : undefined))
  const missingSource = raw.missingNotes ?? raw.missing ?? raw.missingUser ?? raw.missingUserNotes ?? raw.userOnly ?? raw.onlyUser ?? raw.notInCandidate
  const missing = missingSource !== undefined
    ? toList(missingSource)
    : userNoteIds.filter(noteId => !matched.includes(noteId))
  return {
    unknown,
    skipped,
    matched,
    missing,
    userNoteIds,
    status: skipped ? 'skipped' : unknown ? 'unknown' : matched.length === 0 ? 'no-overlap' : 'matched',
  }
}

function normalizeResult(rawResult, index, fallbackAlgorithm) {
  const candidate = rawResult?.perfume ?? rawResult?.candidate ?? rawResult?.fragrance ?? rawResult ?? {}
  const id = String(candidate.id ?? rawResult?.perfumeId ?? rawResult?.id ?? 'result-' + index)
  const breakdownSource = rawResult?.breakdown?.layers ?? rawResult?.explanation?.layers ?? rawResult?.layerBreakdown ??
    rawResult?.breakdown ?? rawResult?.layers ?? rawResult?.layerMatches ?? {}
  return {
    id,
    name: candidate.name ?? rawResult?.name ?? 'Unnamed fragrance',
    house: candidate.house ?? rawResult?.house ?? candidate.brand ?? 'Unknown house',
    externalId: candidate.externalId ?? null,
    source: candidate.source ?? rawResult?.source ?? null,
    top: candidate.top === null ? null : Array.isArray(candidate.top) ? candidate.top : undefined,
    heart: candidate.heart === null ? null : Array.isArray(candidate.heart) ? candidate.heart : undefined,
    base: candidate.base === null ? null : Array.isArray(candidate.base) ? candidate.base : undefined,
    score: rawResult?.score ?? rawResult?.similarityScore ?? rawResult?.matchScore ?? null,
    coverage: rawResult?.coverage ?? rawResult?.coverageScore ?? null,
    rankScore: rawResult?.rankScore ?? rawResult?.rank ?? rawResult?.rankingScore ?? null,
    algorithmVersion: rawResult?.algorithmVersion ?? fallbackAlgorithm,
    layers: {
      top: breakdownSource?.top ?? breakdownSource?.TOP ?? undefined,
      heart: breakdownSource?.heart ?? breakdownSource?.HEART ?? undefined,
      base: breakdownSource?.base ?? breakdownSource?.BASE ?? undefined,
    },
    raw: rawResult,
  }
}

function extractMatches(payload) {
  const data = payload?.data ?? payload
  const rawResults = Array.isArray(data) ? data
    : Array.isArray(data?.results) ? data.results
      : Array.isArray(data?.matches) ? data.matches
        : Array.isArray(data?.twins) ? data.twins
          : Array.isArray(data?.items) ? data.items
            : []
  const algorithmVersion = data?.algorithmVersion ?? payload?.meta?.algorithmVersion ?? data?.meta?.algorithmVersion ?? rawResults[0]?.algorithmVersion ?? 'unknown'
  const declaredTotal = payload?.meta?.total ?? data?.meta?.total ?? data?.total ?? data?.totalCandidates
  const total = declaredTotal ?? rawResults.length
  return {
    results: rawResults.map((result, index) => normalizeResult(result, index, algorithmVersion)),
    algorithmVersion,
    total: Number.isFinite(total) ? total : rawResults.length,
    hasTotal: Number.isFinite(declaredTotal),
  }
}

function layerBadgeLabel(status) {
  if (status === 'unknown') return 'Unknown (null)'
  if (status === 'no-overlap') return 'No overlap'
  if (status === 'skipped') return 'Not in your pyramid'
  return 'Overlap'
}

function LayerBreakdown({ layer, layerData }) {
  return <div className="twin-layer">
    <div className="twin-layer-heading">
      <h4>{LAYER_LABELS[layer]}</h4>
      <span className={'layer-badge layer-badge-' + layerData.status}>{layerBadgeLabel(layerData.status)}</span>
    </div>
    {layerData.skipped
      ? <p className="small-note">Your pyramid has no {LAYER_LABELS[layer].toLowerCase()} notes, so this layer is not compared.</p>
      : layerData.unknown
        ? <div className="twin-layer-lists">
          <p className="small-note">Candidate catalog layer is unknown (null); overlap cannot be verified.</p>
          {layerData.missing.length > 0 && <div>
            <span className="mini-label">Your notes in this layer</span>
            <ul className="inline-pills">{layerData.missing.map(noteId => <li key={noteId} className="note-chip note-chip-missing">{noteId}</li>)}</ul>
          </div>}
        </div>
        : <div className="twin-layer-lists">
          <div>
            <span className="mini-label">Matched common notes</span>
            {layerData.matched.length > 0
              ? <ul className="inline-pills">{layerData.matched.map(noteId => <li key={noteId} className="note-chip note-chip-matched">{noteId}</li>)}</ul>
              : <p className="small-note no-overlap-note">No overlap</p>}
          </div>
          <div>
            <span className="mini-label">Your notes missing from candidate</span>
            {layerData.missing.length > 0
              ? <ul className="inline-pills">{layerData.missing.map(noteId => <li key={noteId} className="note-chip note-chip-missing">{noteId}</li>)}</ul>
              : <p className="small-note">None</p>}
          </div>
        </div>}
  </div>
}

function CompareCard({ result, pyramid }) {
  return <article className="compare-card">
    <h4>{result.name}</h4>
    <p className="small-note">{result.house}</p>
    <dl className="metric-grid compact-metrics">
      <div><dt>Score</dt><dd>{formatMetricPct(result.score)}</dd></div>
      <div><dt>Coverage</dt><dd>{formatMetricPct(result.coverage)}</dd></div>
      <div><dt>Rank score</dt><dd>{formatRaw(result.rankScore)}</dd></div>
    </dl>
    {PYRAMID_LAYERS.map(layer => {
      const userNoteIds = pyramid[layer].map(item => item.noteId)
      const candidateLayer = result[layer]
      const layerData = normalizeLayer(result.layers[layer], userNoteIds, candidateLayer)
      return <div key={layer} className="compare-layer">
        <span className="mini-label">{LAYER_LABELS[layer]} · {layerBadgeLabel(layerData.status)}</span>
        {layerData.skipped
          ? <p className="small-note">No {LAYER_LABELS[layer].toLowerCase()} notes in your pyramid.</p>
          : layerData.unknown
            ? <p className="small-note">Catalog layer unknown (null).</p>
            : <p className="small-note">
              Matched: {layerData.matched.length ? layerData.matched.join(', ') : 'none'} · Missing: {layerData.missing.length ? layerData.missing.join(', ') : 'none'}
            </p>}
      </div>
    })}
  </article>
}

export default function FragranceTwinPanel({ pyramid, validSpec, onOpenPerfume, onOpenFragnet }) {
  const specResult = useMemo(() => validSpec || toFragranceSpec(pyramid), [validSpec, pyramid])
  const [house, setHouse] = useState('')
  const [state, setState] = useState({
    loading: false, error: null, results: [], algorithmVersion: '', total: 0, hasTotal: false, page: 1, submittedSpecKey: '',
  })
  const [compareIds, setCompareIds] = useState([])
  const [compareNotice, setCompareNotice] = useState('')

  const specKey = specResult.success ? JSON.stringify(specResult.data) : ''

  async function runMatch(pageToLoad = 1) {
    if (!specResult.success) return
    setState(previous => ({ ...previous, loading: true, error: null }))
    try {
      const filters = house.trim() ? { house: house.trim() } : {}
      const payload = await api('/matches/fragrance', {
        method: 'POST',
        body: { spec: specResult.data, filters, page: pageToLoad, limit: LIMIT },
      })
      const extracted = extractMatches(payload)
      setState({
        loading: false,
        error: null,
        results: extracted.results,
        algorithmVersion: extracted.algorithmVersion || 'unknown',
        total: extracted.total,
        hasTotal: extracted.hasTotal,
        page: pageToLoad,
        submittedSpecKey: specKey,
      })
      setCompareIds(previous => previous.filter(id => extracted.results.some(result => result.id === id)))
    } catch (error) {
      setState(previous => ({ ...previous, loading: false, error }))
    }
  }

  function toggleCompare(id, checked) {
    setCompareNotice('')
    setCompareIds(previous => {
      if (checked) {
        if (previous.includes(id)) return previous
        if (previous.length >= 2) {
          setCompareNotice('Compare supports up to 2 fragrances at a time. Uncheck one first.')
          return previous
        }
        return [...previous, id]
      }
      return previous.filter(item => item !== id)
    })
  }

  const selectedForCompare = state.results.filter(result => compareIds.includes(result.id))
  const staleResults = state.submittedSpecKey && specKey && state.submittedSpecKey !== specKey
  const totalPages = state.hasTotal ? Math.max(1, Math.ceil(state.total / LIMIT)) : null

  return <div className="stack scent-module">
    <Panel className="twin-panel">
      <div className="section-heading">
        <div>
          <p className="eyebrow">Fragrance Twin · S2</p>
          <h2>Catalog similarity matcher</h2>
        </div>
      </div>
      <p className="disclaimer twin-disclaimer">Similarity reflects catalog note overlap only, not identical scent or shopping advice.</p>

      {!specResult.success
        ? <EmptyState>
          <span>Add at least one note in the Fragnet pyramid before finding catalog twins.</span>
          {onOpenFragnet && <div className="actions"><Button variant="quiet" onClick={onOpenFragnet}>Open Fragnet</Button></div>}
        </EmptyState>
        : <div className="twin-controls">
          <Field label="House (optional)" id="twin-house-filter">
            <input id="twin-house-filter" type="search" value={house} placeholder="Filter by house…"
              onChange={event => setHouse(event.target.value)} />
          </Field>
          <div className="twin-action">
            <Button onClick={() => runMatch(1)} disabled={state.loading}>
              {state.loading ? 'Searching…' : 'Find Fragrance Twins'}
            </Button>
          </div>
        </div>}

      <p className="small-note">Comparing {pyramid.top.length} top · {pyramid.heart.length} heart · {pyramid.base.length} base notes.</p>
      {staleResults && <p className="small-note notice-inline" role="status">Your pyramid changed since these results. Run Find Fragrance Twins again to refresh.</p>}

      {state.loading && <LoadingState>Matching against the archival catalog…</LoadingState>}
      {state.error && <ErrorState error={state.error} onRetry={() => runMatch(state.page)} />}

      {!state.loading && !state.error && specResult.success && !state.submittedSpecKey &&
        <EmptyState>Ready when you are. Choose Find Fragrance Twins to compare your pyramid with catalog records.</EmptyState>}

      {!state.loading && !state.error && state.submittedSpecKey && state.results.length === 0 &&
        <EmptyState>No catalog fragrances matched these notes{house.trim() ? ' for the selected house' : ''}.</EmptyState>}

      {state.results.length > 0 && <div className="twin-results">
        <div className="twin-results-meta">
          <span className="count-pill">{state.total} {state.total === 1 ? 'result' : 'results'}</span>
          <span className="mono-note">algorithm {state.algorithmVersion}</span>
        </div>
        {compareNotice && <p className="small-note notice-inline" role="status">{compareNotice}</p>}
        <ul className="twin-result-list">
          {state.results.map(result => {
            const compareDisabled = !compareIds.includes(result.id) && compareIds.length >= 2
            return <li key={result.id} className="twin-result-card">
              <div className="twin-card-head">
                <div>
                  <button type="button" className="link-button twin-name-button"
                    onClick={() => onOpenPerfume?.(result.id)}>{result.name}</button>
                  <p className="twin-house">{result.house}</p>
                </div>
                <div className="twin-card-badges">
                  {result.source && <SourceBadge source={result.source} />}
                  <span className="mono-note">v {result.algorithmVersion}</span>
                </div>
              </div>

              <dl className="metric-grid">
                <div className="metric-card">
                  <dt>Score</dt>
                  <dd>{formatMetricPct(result.score)}</dd>
                </div>
                <div className="metric-card">
                  <dt>Coverage</dt>
                  <dd>{formatMetricPct(result.coverage)}</dd>
                </div>
                <div className="metric-card">
                  <dt>Rank score</dt>
                  <dd>{formatRaw(result.rankScore)}</dd>
                </div>
                <div className="metric-card">
                  <dt>Algorithm version</dt>
                  <dd className="metric-small">{result.algorithmVersion}</dd>
                </div>
              </dl>

              <div className="twin-layers">
                {PYRAMID_LAYERS.map(layer => {
                  const userNoteIds = pyramid[layer].map(item => item.noteId)
                  const layerData = normalizeLayer(result.layers[layer], userNoteIds, result[layer])
                  return <LayerBreakdown key={layer} layer={layer} layerData={layerData} />
                })}
              </div>

              <div className="twin-card-footer">
                <label className={'compare-toggle' + (compareDisabled ? ' is-disabled' : '')}>
                  <input type="checkbox" checked={compareIds.includes(result.id)} disabled={compareDisabled}
                    onChange={event => toggleCompare(result.id, event.target.checked)} />
                  <span>Compare</span>
                </label>
                <Button variant="quiet" className="small-button" onClick={() => onOpenPerfume?.(result.id)}>
                  View details
                </Button>
              </div>
            </li>
          })}
        </ul>

        {(state.page > 1 || (totalPages ? state.page < totalPages : state.results.length === LIMIT)) &&
          <div className="pagination">
            <Button variant="quiet" className="small-button" disabled={state.loading || state.page <= 1}
              onClick={() => runMatch(state.page - 1)}>Previous</Button>
            <span className="small-note">Page {state.page}{totalPages ? ' of ' + totalPages : ''}</span>
            <Button variant="quiet" className="small-button" disabled={state.loading || (totalPages ? state.page >= totalPages : state.results.length < LIMIT)}
              onClick={() => runMatch(state.page + 1)}>Next</Button>
          </div>}
      </div>}
    </Panel>

    {selectedForCompare.length > 0 && <Panel className="twin-compare-panel">
      <h3>Side-by-side comparison {selectedForCompare.length < 2 ? '(select one more)' : ''}</h3>
      <div className="compare-grid">
        {selectedForCompare.map(result => <CompareCard key={result.id} result={result} pyramid={pyramid} />)}
      </div>
    </Panel>}
  </div>
}
