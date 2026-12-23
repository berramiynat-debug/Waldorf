import { useMemo, useState } from 'react'
import { api } from '../../services/apiClient.js'
import { Button, EmptyState, ErrorState, Field, LoadingState, SourceBadge } from '../../ui/index.jsx'
import { PYRAMID_LAYERS, noteLabel, toFragranceSpec } from './fragranceUtils.js'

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

const STATUS_LABELS = { unknown: 'Unknown', 'no-overlap': 'No overlap', skipped: 'Not in your pyramid', matched: 'Overlap' }
const noteNames = ids => ids.map(noteLabel).join(', ')

function LayerBreakdown({ layer, layerData }) {
  return <div className="twin-layer">
    <h4>{LAYER_LABELS[layer]} <span className={'layer-badge-' + layerData.status}>{STATUS_LABELS[layerData.status]}</span></h4>
    {layerData.skipped
      ? <p className="muted">Your pyramid has no {LAYER_LABELS[layer].toLowerCase()} notes, so this layer is not compared.</p>
      : <>
        {layerData.unknown && <p className="muted">The catalog does not record this layer, so overlap cannot be verified.</p>}
        {layerData.matched.length > 0 && <p>In both: <strong>{noteNames(layerData.matched)}</strong></p>}
        {layerData.missing.length > 0 && <p>{layerData.unknown ? 'Your notes' : 'Only in yours'}: {noteNames(layerData.missing)}</p>}
      </>}
  </div>
}

/** Two results as columns of one table, so the same row is read across. */
function CompareTable({ results, pyramid }) {
  const layerText = (result, layer) => {
    const data = normalizeLayer(result.layers[layer], pyramid[layer].map(item => item.noteId), result[layer])
    if (data.skipped || data.unknown) return STATUS_LABELS[data.status]
    return `In both: ${noteNames(data.matched) || 'none'}. Only in yours: ${noteNames(data.missing) || 'none'}.`
  }
  return <div className="table-scroll"><table>
    <thead><tr><th scope="col">Measure</th>{results.map(result => <th key={result.id} scope="col">{result.name}, {result.house}</th>)}</tr></thead>
    <tbody>
      {[['Score', result => formatMetricPct(result.score)], ['Coverage', result => formatMetricPct(result.coverage)],
        ['Rank score', result => formatRaw(result.rankScore)],
        ...PYRAMID_LAYERS.map(layer => [LAYER_LABELS[layer], result => layerText(result, layer)])].map(([label, read]) =>
        <tr key={label}><th scope="row">{label}</th>{results.map(result => <td key={result.id}>{read(result)}</td>)}</tr>)}
    </tbody>
  </table></div>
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

  return <div className="stack">
    <section aria-labelledby="twin-title" className="stack">
      <h2 id="twin-title">Catalog similarity matcher</h2>
      <p>Similarity reflects catalog note overlap only, not identical scent or shopping advice.</p>

      {!specResult.success
        ? <EmptyState>
          <p>Add at least one note in the Fragnet pyramid before finding catalog twins.</p>
          {onOpenFragnet && <Button variant="quiet" onClick={onOpenFragnet}>Open Fragnet</Button>}
        </EmptyState>
        : <div className="twin-controls">
          <Field label="House (optional)" id="twin-house-filter">
            <input id="twin-house-filter" type="search" value={house} placeholder="Filter by house…"
              onChange={event => setHouse(event.target.value)} />
          </Field>
          <Button onClick={() => runMatch(1)} disabled={state.loading}>
            {state.loading ? 'Searching…' : 'Find Fragrance Twins'}
          </Button>
        </div>}

      {staleResults && <p role="status"><strong>Your pyramid changed since these results.</strong> Run Find Fragrance Twins again to refresh.</p>}
      {state.loading && <LoadingState>Matching against the archival catalog…</LoadingState>}
      {state.error && <ErrorState error={state.error} onRetry={() => runMatch(state.page)} />}
      {!state.loading && !state.error && specResult.success && !state.submittedSpecKey &&
        <EmptyState>Choose Find Fragrance Twins to compare your pyramid with catalog records.</EmptyState>}
      {!state.loading && !state.error && state.submittedSpecKey && state.results.length === 0 &&
        <EmptyState>No catalog fragrances matched these notes{house.trim() ? ' for the selected house' : ''}. Try other notes in Fragnet.</EmptyState>}

      {state.results.length > 0 && <>
        <p className="muted">{state.total} {state.total === 1 ? 'result' : 'results'} · algorithm {state.algorithmVersion}</p>
        {compareNotice && <p role="status">{compareNotice}</p>}
        <ul className="twin-results">
          {state.results.map(result => {
            const compareDisabled = !compareIds.includes(result.id) && compareIds.length >= 2
            return <li key={result.id} className="twin-result-card">
              <div className="twin-head">
                <h3><button type="button" className="twin-name-button" onClick={() => onOpenPerfume?.(result.id)}>{result.name}</button></h3>
                <p>{result.house}</p>
                {result.source && <SourceBadge source={result.source} />}
                {result.algorithmVersion !== state.algorithmVersion && <p className="muted">Algorithm {result.algorithmVersion}</p>}
              </div>
              <dl className="scent-metrics">
                <div className="metric-card"><dt>Score</dt><dd>{formatMetricPct(result.score)}</dd></div>
                <div className="metric-card"><dt>Coverage</dt><dd>{formatMetricPct(result.coverage)}</dd></div>
                <div className="metric-card"><dt>Rank score</dt><dd>{formatRaw(result.rankScore)}</dd></div>
              </dl>
              <div className="twin-layers">
                {PYRAMID_LAYERS.map(layer => <LayerBreakdown key={layer} layer={layer}
                  layerData={normalizeLayer(result.layers[layer], pyramid[layer].map(item => item.noteId), result[layer])} />)}
              </div>
              <div className="actions">
                <Button variant="text" onClick={() => onOpenPerfume?.(result.id)}>View details</Button>
                <label className="scent-check"><input type="checkbox" checked={compareIds.includes(result.id)} disabled={compareDisabled}
                  onChange={event => toggleCompare(result.id, event.target.checked)} />Compare<span className="sr-only"> {result.name}</span></label>
              </div>
            </li>
          })}
        </ul>

        {(state.page > 1 || (totalPages ? state.page < totalPages : state.results.length === LIMIT)) &&
          <div className="section-heading">
            <Button variant="text" disabled={state.loading || state.page <= 1}
              onClick={() => runMatch(state.page - 1)}>Previous</Button>
            <span className="muted">Page {state.page}{totalPages ? ' of ' + totalPages : ''}</span>
            <Button variant="text" disabled={state.loading || (totalPages ? state.page >= totalPages : state.results.length < LIMIT)}
              onClick={() => runMatch(state.page + 1)}>Next</Button>
          </div>}
      </>}
    </section>

    {selectedForCompare.length > 0 && <section className="section-rule stack" aria-labelledby="twin-compare-title">
      <h2 id="twin-compare-title">Side-by-side comparison</h2>
      {selectedForCompare.length < 2 && <p>Select one more result to compare it with {selectedForCompare[0].name}.</p>}
      <CompareTable results={selectedForCompare} pyramid={pyramid} />
    </section>}
  </div>
}
