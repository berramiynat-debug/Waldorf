import { useCallback, useEffect, useId, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { useAuth } from '../../app/AuthProvider.jsx'
import { Button, EmptyState, ErrorState, Field, LoadingState, PageShell, Panel, RoomHeader, SourceBadge } from '../../ui/index.jsx'
import { climateApi, isPending } from './api.js'
import { addDays, dayLabel, formatInstant, isIsoDate, measure, todayIn, windValue } from './format.js'
import { LocationPicker } from './components/LocationPicker.jsx'
import { ForecastChart } from './components/ForecastChart.jsx'
import { Freshness } from './components/Freshness.jsx'
import { defaultPreferences, Preferences, validPreferences } from './components/Preferences.jsx'
import { FabricPicker } from './components/FabricPicker.jsx'
import { ScoreBreakdown, ScoreHeadline } from './components/ScoreBreakdown.jsx'
import { ClimateNav, conditionsError, conditionsPayload, ConditionsEditor, emptyConditions, toApiLocation, usePolicy } from './shared.jsx'
import './climate.css'

function DailyCards({ forecast, windUnit, selected, onSelect }) {
  return <ul className="cards climate-days" aria-label="Daily summary">
    {forecast.daily.map(day => <li key={day.date}><button type="button" className={'climate-day' + (selected === day.date ? ' is-selected' : '')}
      aria-pressed={selected === day.date} onClick={() => onSelect(day.date)}>
      <strong>{dayLabel(day.date)}</strong>
      <span>{measure(day.temperatureMinC, '°C')} – {measure(day.temperatureMaxC, '°C')}</span>
      <span>Rain {day.precipitationTotalMm === null ? 'n/a' : measure(day.precipitationTotalMm, 'mm')}{day.precipitationComplete ? '' : ' (incomplete)'}</span>
      <span>Chance of precipitation {measure(day.precipitationProbabilityMaxPct, '%', 0)}</span>
      <span>Humidity {measure(day.humidityMeanPct, '%', 0)} · wind ≤ {measure(windValue(day.windMaxKmh, windUnit), windUnit)}</span>
      {!day.complete && <span className="climate-badge status-unknown">{day.sampleCount}/{day.expectedHours} hours</span>}
    </button></li>)}
  </ul>
}

export default function ClimateCouturePage() {
  const auth = useAuth()
  return <PageShell room="navy" className="climate-room">
    <RoomHeader title="Climate Couture" description="Weather-aware dressing: a forecast for your place and day, a transparent comfort heuristic for your fabrics, and real archived garments ranked for the conditions." />
    <ClimateNav />
    {auth.pending && <LoadingState>Verifying your session…</LoadingState>}
    {auth.error && <ErrorState error={auth.error} onRetry={auth.retry} />}
    {auth.user && <ClimateWorkspace key={auth.user.id} />}
    {!auth.user && !auth.pending && !auth.error && <Panel>
      <h2>Plan what to wear</h2>
      <p><Link to="/login" state={{ from: '/climate' }}>Sign in to Climate Couture</Link> to load a forecast, compare fabrics and use your saved designs and looks.</p>
    </Panel>}
  </PageShell>
}

function ClimateWorkspace() {
  const id = useId()
  const { policy, error: policyError } = usePolicy()
  const [location, setLocation] = useState(null)
  const [startDate, setStartDate] = useState(() => todayIn())
  const [span, setSpan] = useState(3)
  const [windUnit, setWindUnit] = useState('km/h')
  const [forecastState, setForecastState] = useState({ status: 'idle' })
  const [requestedAt, setRequestedAt] = useState(null)
  const [selectedDate, setSelectedDate] = useState(null)
  const [contextMode, setContextMode] = useState('forecast')
  const [manual, setManual] = useState(emptyConditions)
  const [preferences, setPreferences] = useState(defaultPreferences)
  const [fabrics, setFabrics] = useState([])
  const [comparison, setComparison] = useState({ status: 'idle' })
  const [recommendation, setRecommendation] = useState({ status: 'idle' })
  const [source, setSource] = useState('catalog')
  const [category, setCategory] = useState('')
  const [market, setMarket] = useState('TR')
  const [page, setPage] = useState(1)
  const controller = useRef(null)

  const latest = useRef({ compare: 0, recommend: 0 })

  const loadForecast = useCallback(async () => {
    if (!location || !isIsoDate(startDate)) return
    controller.current?.abort()
    const abort = new AbortController()
    controller.current = abort
    setForecastState({ status: 'loading' })
    setRequestedAt(Date.now())
    const params = location.coordinates
      ? { latitude: location.coordinates.latitude, longitude: location.coordinates.longitude, timezone: location.timezone }
      : { city: location.city }
    try {
      const result = await climateApi.forecast({ ...params, startDate, endDate: addDays(startDate, span - 1) }, { signal: abort.signal })
      setForecastState({ status: 'ready', result })
      if (result.kind === 'forecast') setSelectedDate(date => result.forecast.coveredDates.includes(date) ? date : result.forecast.coveredDates[0] ?? null)
    } catch (problem) {
      if (problem.name !== 'AbortError') setForecastState({ status: 'error', error: problem })
    }
  }, [location, startDate, span])

  useEffect(() => {
    void loadForecast()
    return () => controller.current?.abort()
  }, [loadForecast])

  const forecast = forecastState.result?.kind === 'forecast' ? forecastState.result.forecast : null
  const forecastUsable = contextMode === 'forecast' && forecast && selectedDate
  const context = forecastUsable ? { kind: 'forecast', location: toApiLocation(location), date: selectedDate }
    : contextMode === 'manual' && !conditionsError(manual) ? { kind: 'manual', conditions: conditionsPayload(manual) } : null
  const contextNote = forecastUsable ? `Forecast for ${dayLabel(selectedDate)} at ${location.label ?? 'the selected location'}`
    : contextMode === 'manual' ? 'Your planning assumption (not a weather forecast)' : 'Choose a location with an available forecast day, or switch to a planning assumption.'

  // Only the newest response of each kind may update the page; an older, slower response is dropped.
  async function latestOnly(kind, setState, load) {
    const ticket = ++latest.current[kind]
    setState({ status: 'loading' })
    try {
      const result = await load()
      if (ticket === latest.current[kind]) setState({ status: 'ready', result })
    } catch (problem) {
      if (ticket === latest.current[kind]) setState({ status: 'error', error: problem })
    }
  }

  function compare() {
    if (!context || !fabrics.length || !validPreferences(preferences)) return
    void latestOnly('compare', setComparison, () => climateApi.compatibility({ context, preferences, fabrics: fabrics.map(item => item.ref) }))
  }

  function runRecommend(nextPage = 1) {
    if (!context || !validPreferences(preferences)) return
    setPage(nextPage)
    const body = { context, preferences, source, market: market.trim().toUpperCase() || 'TR', page: nextPage, limit: 12 }
    if (category) body.category = category
    void latestOnly('recommend', setRecommendation, () => climateApi.recommend(body))
  }

  const fibers = policy ? policy.fiberTraits.map(row => row.fiberId) : ['cotton']
  const categories = policy ? Object.keys(policy.categorySlots).sort() : []

  return <>
    {policyError && <ErrorState error={policyError} />}
    <div className="stack">
      <Panel aria-labelledby={id + '-where'}>
        <h2 id={id + '-where'}>1 · Place and dates</h2>
        <LocationPicker value={location} onChange={setLocation} />
        <div className="climate-inline">
          <Field label="First day" id={id + '-start'} error={isIsoDate(startDate) ? null : 'Enter a complete date.'}>
            <input id={id + '-start'} type="date" value={startDate} aria-invalid={!isIsoDate(startDate)}
              aria-describedby={isIsoDate(startDate) ? undefined : id + '-start-error'} onChange={event => setStartDate(event.target.value)} /></Field>
          <Field label="Days" id={id + '-span'}><select id={id + '-span'} value={span} onChange={event => setSpan(Number(event.target.value))}>
            {[1, 2, 3, 5, 7].map(value => <option key={value} value={value}>{value}</option>)}</select></Field>
          <Field label="Wind unit" id={id + '-wind'}><select id={id + '-wind'} value={windUnit} onChange={event => setWindUnit(event.target.value)}>
            <option value="km/h">km/h</option><option value="m/s">m/s</option></select></Field>
        </div>
      </Panel>

      <Panel aria-labelledby={id + '-forecast'} aria-busy={forecastState.status === 'loading'}>
        <h2 id={id + '-forecast'}>2 · Forecast</h2>
        {!location && <EmptyState>Choose a city, coordinates or your location to load a forecast.</EmptyState>}
        {forecastState.status === 'loading' && <LoadingState>Reading the forecast…</LoadingState>}
        {forecastState.status === 'error' && <ErrorState error={isPending(forecastState.error)
          ? 'Live weather is not available right now. Use a planning assumption below.'
          : forecastState.error.status === 429 ? 'The weather service is busy. Wait a minute and retry.' : forecastState.error} onRetry={loadForecast} />}
        {forecastState.result?.kind === 'unavailable' && <EmptyState>
          No forecast is available for these dates ({forecastState.result.beyond.length ? 'beyond the forecast horizon' : 'in the past'}).
          The shared gateway currently allows up to {forecastState.result.horizon.days} days ahead. Use a planning assumption instead.</EmptyState>}
        {forecastState.result?.kind === 'disambiguation' && <EmptyState>Several places match. Choose one above.</EmptyState>}
        {forecast && <>
          <p><strong>{forecast.location.name ?? location?.label}</strong> · {forecast.timezone} · {forecast.coveredDates.length} of {forecast.requestedDates.length} days covered</p>
          {forecastState.result.beyond.length > 0 && <p className="climate-muted">Beyond the forecast horizon: {forecastState.result.beyond.map(dayLabel).join(', ')}.</p>}
          {forecastState.result.past.length > 0 && <p className="climate-muted">Past dates have no forecast: {forecastState.result.past.map(dayLabel).join(', ')}.</p>}
          <Freshness forecast={forecast} onRefresh={loadForecast} refreshing={forecastState.status === 'loading'} lastRequestAt={requestedAt} />
          <DailyCards forecast={forecast} windUnit={windUnit} selected={selectedDate} onSelect={setSelectedDate} />
          <ForecastChart forecast={forecast} windUnit={windUnit} />
        </>}
      </Panel>

      <Panel aria-labelledby={id + '-context'}>
        <h2 id={id + '-context'}>3 · Conditions to dress for</h2>
        <div className="climate-segmented" role="radiogroup" aria-label="Condition source">
          <label><input type="radio" name={id + '-mode'} checked={contextMode === 'forecast'} onChange={() => setContextMode('forecast')} /> Selected forecast day</label>
          <label><input type="radio" name={id + '-mode'} checked={contextMode === 'manual'} onChange={() => setContextMode('manual')} /> Planning assumption</label>
        </div>
        {contextMode === 'manual' && <ConditionsEditor value={manual} onChange={setManual} />}
        <p aria-live="polite"><strong>Using:</strong> {contextNote}</p>
        <Preferences value={preferences} onChange={setPreferences} />
      </Panel>

      <Panel aria-labelledby={id + '-compare'}>
        <h2 id={id + '-compare'}>4 · Compare fabrics</h2>
        <FabricPicker fibers={fibers} value={fabrics} onChange={setFabrics} />
        <div className="actions"><Button onClick={compare} disabled={!context || !fabrics.length || comparison.status === 'loading' || !validPreferences(preferences)}>
          {comparison.status === 'loading' ? 'Comparing…' : 'Compare for these conditions'}</Button></div>
        {comparison.status === 'error' && <ErrorState error={comparison.error} onRetry={compare} />}
        {comparison.status === 'ready' && <CompareResult result={comparison.result} />}
      </Panel>

      <Panel aria-labelledby={id + '-recommend'}>
        <h2 id={id + '-recommend'}>5 · Garments for the conditions</h2>
        <p className="climate-muted">Ranks verified archived catalogue records or the products in your saved looks. Read from Waldorf’s database only; prices and stock are not current.</p>
        <div className="climate-inline">
          <Field label="Source" id={id + '-source'}><select id={id + '-source'} value={source} onChange={event => setSource(event.target.value)}>
            <option value="catalog">Verified catalogue</option><option value="wardrobe">My wardrobe (saved looks)</option></select></Field>
          <Field label="Category" id={id + '-category'}><select id={id + '-category'} value={category} onChange={event => setCategory(event.target.value)}>
            <option value="">All categories</option>{categories.map(item => <option key={item} value={item}>{item.replaceAll('_', ' ')}</option>)}</select></Field>
          {source === 'catalog' && <Field label="Market" id={id + '-market'}><input id={id + '-market'} value={market} maxLength={2} onChange={event => setMarket(event.target.value)} /></Field>}
          <Button onClick={() => runRecommend(1)} disabled={!context || recommendation.status === 'loading'}>Find garments</Button>
        </div>
        {recommendation.status === 'loading' && <LoadingState>Ranking garments…</LoadingState>}
        {recommendation.status === 'error' && <ErrorState error={isPending(recommendation.error)
          ? `${recommendation.error.message} Manual fabric comparison above keeps working.` : recommendation.error} onRetry={() => runRecommend(page)} />}
        {recommendation.status === 'ready' && <RecommendResult result={recommendation.result} onPage={runRecommend}
          onCompare={product => setFabrics(list => list.some(item => item.key === product.id) || list.length >= 6 ? list
            : [...list, { key: product.id, label: product.name + ' (catalogue)', ref: { type: 'product', productId: product.id } }])} />}
      </Panel>
    </div>
  </>
}

function Layers({ layers }) {
  return <ul className="climate-notes" aria-label="Layer suggestions">{layers.map(row => <li key={row.rule}>{row.text}</li>)}</ul>
}

/** The exact conditions, units, source and timestamp a score was computed from. */
function ConditionsSummary({ profile, assessment, policyVersion }) {
  const c = profile.conditions
  return <div className="climate-freshness" role="note">
    <p><strong>{profile.kind === 'manual' ? profile.label : `Forecast for ${profile.date}`}</strong>
      {profile.kind === 'forecast' && <> · fetched {formatInstant(profile.fetchedAt, profile.timezone)}{profile.stale ? ' · stale' : ''}
        {profile.dayComplete === false ? ' · incomplete day' : ''}</>}</p>
    <p>{measure(c.temperatureMinC, '°C')} – {measure(c.temperatureMaxC, '°C')} · humidity {measure(c.humidityMeanPct, '%', 0)} ·
      wind ≤ {measure(c.windMaxKmh, 'km/h')} · precipitation {measure(c.precipitationTotalMm, 'mm')}
      {assessment.known && <> · effective {measure(assessment.effectiveMinC, '°C')} – {measure(assessment.effectiveMaxC, '°C')}
        · {assessment.flags.join(', ') || 'within your comfort band'}</>}</p>
    <p className="source">Comfort band {assessment.preferences.lowerC}–{assessment.preferences.upperC} °C after sensitivity · policy {policyVersion}
      {profile.attribution ? ` · ${profile.attribution}` : ''}</p>
  </div>
}

function CompareResult({ result }) {
  const best = [...result.results].filter(row => row.result.rankValue !== null).sort((a, b) => b.result.rankValue - a.result.rankValue)[0]
  return <div className="stack" aria-live="polite">
    <ConditionsSummary profile={result.climateProfile} assessment={result.assessment} policyVersion={result.policyVersion} />
    <Layers layers={result.layers} />
    {best && <p>Best heuristic fit: <strong>{best.name}</strong></p>}
    <div className="columns">{result.results.map((row, index) => <article key={index} className="climate-card">
      <h3>{row.name}</h3><p className="climate-muted">{row.evidence}</p><ScoreBreakdown result={row.result} />
    </article>)}</div>
    <p className="climate-muted">{result.disclaimer}</p>
  </div>
}

function AddToLook({ product }) {
  const [state, setState] = useState({ status: 'idle' })
  async function open() {
    setState({ status: 'loading' })
    try {
      const { data } = await climateApi.looks()
      setState({ status: 'choose', looks: data })
    } catch (problem) {
      setState({ status: 'error', message: isPending(problem) ? 'Your saved looks are not available right now. Try again shortly.' : problem.message })
    }
  }
  async function add(look) {
    setState({ status: 'saving' })
    try {
      await climateApi.addProductToLook(look.id, product.id)
      setState({ status: 'done', name: look.name })
    } catch (problem) {
      setState({ status: 'error', message: problem.message })
    }
  }
  if (state.status === 'idle') return <Button variant="quiet" onClick={open}>Add to a look…</Button>
  if (state.status === 'loading' || state.status === 'saving') return <p role="status">Working…</p>
  if (state.status === 'done') return <p role="status">Added to “{state.name}”.</p>
  if (state.status === 'error') return <p className="error" role="alert">{state.message}</p>
  if (!state.looks.length) return <p className="climate-muted">You have no saved looks yet. Create one in the Wardrobe first.</p>
  return <div className="actions" role="group" aria-label="Choose a look">{state.looks.map(look =>
    <Button key={look.id} variant="quiet" onClick={() => add(look)}>{look.name}</Button>)}</div>
}

function RecommendResult({ result, onPage, onCompare }) {
  const { page, candidateScope: scope } = result
  const pages = Math.max(1, Math.ceil(page.total / page.limit))
  return <div className="stack" aria-live="polite">
    <Layers layers={result.layers} />
    <p className="climate-muted">Evaluated {scope.evaluated} {scope.source === 'wardrobe' ? 'wardrobe products' : `of ${scope.total} catalogue records`}
      {scope.truncated ? ' · ranking covers the evaluated set only' : ''} · {page.total} rankable, {page.unrankableTotal} without a verified shell composition · {result.rankingVersion}</p>
    {!result.items.length && <EmptyState>{scope.source === 'wardrobe' ? 'No products in your saved looks can be ranked. Try the verified catalogue.' : 'No garments match these filters.'}</EmptyState>}
    <ul className="cards">{result.items.map(row => <li key={row.product.id} className="climate-card">
      <h3>{row.product.name}</h3>
      <p>{row.product.brand} · {row.product.category?.replaceAll('_', ' ') ?? 'category unknown'} · <span className="climate-badge">archival record</span>
        {row.product.origin === 'wardrobe' && <span className="climate-badge">in your looks</span>}</p>
      <p>Shell: {row.product.shellComposition ? row.product.shellComposition.map(item => `${item.pct}% ${item.fiberId}`).join(', ') : 'unknown'}</p>
      <ScoreHeadline result={row} />
      {row.exposedInCold && <p className="error">Exposes skin; not suited to the expected cold.</p>}
      <details><summary>Why this score</summary><ScoreBreakdown result={row} /></details>
      <SourceBadge source={row.product.source} />
      <div className="actions">
        <a href={row.product.url} target="_blank" rel="noreferrer">Archived source</a>
        <Link to={'/discovery?product=' + encodeURIComponent(row.product.id)}>Open Discovery</Link>
        <Button variant="quiet" onClick={() => onCompare(row.product)}>Compare fabric</Button>
        <AddToLook product={row.product} />
      </div>
    </li>)}</ul>
    {pages > 1 && <nav className="actions" aria-label="Result pages">
      <Button variant="quiet" disabled={page.page <= 1} onClick={() => onPage(page.page - 1)}>Previous</Button>
      <span>Page {page.page} of {pages}</span>
      <Button variant="quiet" disabled={page.page >= pages} onClick={() => onPage(page.page + 1)}>Next</Button>
    </nav>}
    <p className="climate-muted">{result.disclaimer}</p>
  </div>
}
