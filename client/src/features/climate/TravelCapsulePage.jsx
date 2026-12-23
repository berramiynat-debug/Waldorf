import { useCallback, useEffect, useId, useRef, useState } from 'react'
import { MAX_TRIP_DAYS } from '@waldorf/contracts'
import { Button, Dialog, EmptyState, ErrorState, Field, LoadingState, PageShell, Panel, RoomHeader, SourceBadge } from '../../ui/index.jsx'
import { climateApi, isPending } from './api.js'
import { addDays, capsuleExport, dayLabel, formatInstant, isIsoDate, percent, slotLabel, todayIn } from './format.js'
import { conditionsError, emptyConditions, makeInput } from './input.js'
import { LocationPicker } from './components/LocationPicker.jsx'
import { defaultPreferences, Preferences, validPreferences } from './components/Preferences.jsx'
import { ClimateNav, ConditionsEditor, usePolicy } from './shared.jsx'
import './climate.css'

const dayCount = (start, end) => Math.round((Date.parse(end) - Date.parse(start)) / 86_400_000) + 1

export default function TravelCapsulePage() {
  const id = useId()
  const { policy } = usePolicy()
  const [destination, setDestination] = useState(null)
  const [startDate, setStartDate] = useState(() => addDays(todayIn(), 1))
  const [endDate, setEndDate] = useState(() => addDays(todayIn(), 3))
  const [limit, setLimit] = useState(6)
  const [includeCatalog, setIncludeCatalog] = useState(false)
  const [categories, setCategories] = useState([])
  const [market, setMarket] = useState('TR')
  const [preferences, setPreferences] = useState(defaultPreferences)
  const [locked, setLocked] = useState([])
  const [excluded, setExcluded] = useState([])
  const [assumptions, setAssumptions] = useState({})
  const [run, setRun] = useState({ status: 'idle' })
  const [lastInput, setLastInput] = useState(null)
  const [plan, setPlan] = useState(null)
  const [refreshKey, setRefreshKey] = useState(0)

  const datesValid = isIsoDate(startDate) && isIsoDate(endDate)
  const days = datesValid ? dayCount(startDate, endDate) : 0
  const dateError = !datesValid ? 'Choose complete departure and return dates.' : days < 1 ? 'The return date is before the departure date.'
    : days > MAX_TRIP_DAYS ? `Plan at most ${MAX_TRIP_DAYS} days.` : null
  const state = { destination, startDate, endDate, limit, preferences, includeCatalog, market, categories, locked, excluded, assumptions }
  const tripAssumptions = Object.entries(assumptions).filter(([date]) => !dateError && date >= startDate && date <= endDate)
  const assumptionError = tripAssumptions.map(([, value]) => conditionsError(value)).find(Boolean)
  const latestRun = useRef(0)

  async function generate() {
    if (!destination || dateError || assumptionError || !validPreferences(preferences)) return
    const input = makeInput(state)
    const ticket = ++latestRun.current
    setRun({ status: 'loading' })
    try {
      const result = await climateApi.capsule(input)
      if (ticket !== latestRun.current) return
      setRun({ status: 'ready', result })
      setLastInput(input)
    } catch (problem) {
      if (ticket === latestRun.current) setRun({ status: 'error', error: problem })
    }
  }

  function toggle(list, setList, other, setOther, itemId) {
    if (list.includes(itemId)) setList(list.filter(value => value !== itemId))
    else {
      setList([...list, itemId])
      setOther(other.filter(value => value !== itemId))
    }
  }

  function loadPlan(saved) {
    const input = saved.input
    const restored = {
      destination: input.destination, startDate: input.startDate, endDate: input.endDate, limit: input.limit,
      preferences: { ...defaultPreferences, ...input.preferences }, includeCatalog: input.includeCatalog, market: input.market,
      categories: input.catalogCategories ?? [], locked: input.locked, excluded: input.excluded,
      assumptions: Object.fromEntries(input.manualAssumptions.map(row => [row.date, { ...emptyConditions, ...Object.fromEntries(
        Object.entries(row.conditions).map(([key, value]) => [key, value ?? ''])) }])),
    }
    latestRun.current += 1 // a run still in flight must not replace the plan being opened
    setPlan(saved)
    setDestination(restored.destination)
    setStartDate(restored.startDate)
    setEndDate(restored.endDate)
    setLimit(restored.limit)
    setIncludeCatalog(restored.includeCatalog)
    setCategories(restored.categories)
    setMarket(restored.market)
    setPreferences(restored.preferences)
    setLocked(restored.locked)
    setExcluded(restored.excluded)
    setAssumptions(restored.assumptions)
    setRun({ status: 'ready', result: { ...saved.result, forecastSnapshot: saved.forecastSnapshot } })
    // Compare like with like: the restored state rebuilt through the same function as every new run.
    setLastInput(makeInput(restored))
  }

  const result = run.status === 'ready' ? run.result : null
  const uncovered = result ? [...result.weather.unknownDates, ...result.weather.manualDates] : []
  const dirty = lastInput && JSON.stringify(makeInput(state)) !== JSON.stringify(lastInput)

  return <PageShell room="navy" className="climate-room">
    <RoomHeader title="Travel Capsule" description="Plan a small, weather-aware capsule from your own wardrobe, with optional archived catalogue suggestions. Uses the forecast where it exists and your labeled assumptions elsewhere." />
    <ClimateNav />
    <div className="stack">
      <Panel aria-labelledby={id + '-trip'}>
        <h2 id={id + '-trip'}>Trip</h2>
        {plan && <p className="climate-badge">Editing saved plan “{plan.name}” · revision {plan.version}</p>}
        <LocationPicker value={destination} onChange={setDestination} />
        <div className="climate-inline">
          <Field label="Departure (local date)" id={id + '-start'}><input id={id + '-start'} type="date" value={startDate} onChange={event => setStartDate(event.target.value)} /></Field>
          <Field label="Return (inclusive)" id={id + '-end'}><input id={id + '-end'} type="date" value={endDate} onChange={event => setEndDate(event.target.value)} /></Field>
          <Field label="Item limit" id={id + '-limit'}><input id={id + '-limit'} type="number" min={0} max={40} value={limit}
            onChange={event => setLimit(Math.max(0, Math.min(40, Math.trunc(Number(event.target.value) || 0))))} /></Field>
        </div>
        {dateError && <p className="error" role="alert">{dateError}</p>}
        <label className="climate-check"><input type="checkbox" checked={includeCatalog} onChange={event => setIncludeCatalog(event.target.checked)} />
          Include suggestions from the verified catalogue (labeled “not owned”)</label>
        {includeCatalog && <fieldset className="climate-prefs"><legend>Catalogue categories (up to 6; default is a 6-category layering sample)</legend>
          <div className="climate-checks">{policy && Object.keys(policy.categorySlots).sort().map(item => <label key={item} className="climate-check">
            <input type="checkbox" checked={categories.includes(item)} disabled={!categories.includes(item) && categories.length >= 6}
              onChange={event => setCategories(event.target.checked ? [...categories, item] : categories.filter(value => value !== item))} />
            {item.replaceAll('_', ' ')}</label>)}</div>
          <Field label="Market" id={id + '-market'}><input id={id + '-market'} value={market} maxLength={2} onChange={event => setMarket(event.target.value)} /></Field>
        </fieldset>}
        <Preferences value={preferences} onChange={setPreferences} />
        {uncovered.length > 0 && <fieldset className="climate-prefs">
          <legend>Days without a forecast</legend>
          <p className="climate-muted">These dates are outside the forecast or the forecast failed. You can add a labeled planning assumption; it is never shown as a forecast.</p>
          {uncovered.map(date => assumptions[date]
            ? <div key={date} className="stack"><ConditionsEditor legend={`Assumption for ${dayLabel(date)}`} value={assumptions[date]}
              onChange={value => setAssumptions({ ...assumptions, [date]: value })} />
            <Button variant="quiet" onClick={() => { const next = { ...assumptions }; delete next[date]; setAssumptions(next) }}>Remove assumption for {dayLabel(date)}</Button></div>
            : <Button key={date} variant="quiet" onClick={() => setAssumptions({ ...assumptions, [date]: emptyConditions })}>Add assumption for {dayLabel(date)}</Button>)}
        </fieldset>}
        <div className="actions">
          <Button onClick={() => generate()} disabled={!destination || Boolean(dateError) || Boolean(assumptionError) || run.status === 'loading'}>
            {run.status === 'loading' ? 'Planning…' : result ? 'Rerun capsule' : 'Generate capsule'}</Button>
          {dirty && <span className="climate-muted" role="status">Inputs changed since the last run.</span>}
        </div>
        {!destination && <p className="climate-muted">Choose a destination first.</p>}
      </Panel>

      {run.status === 'loading' && <LoadingState>Planning the capsule…</LoadingState>}
      {run.status === 'error' && <ErrorState error={run.error} onRetry={() => generate()} />}
      {result && <CapsuleResult result={result} locked={locked} excluded={excluded}
        onLock={itemId => toggle(locked, setLocked, excluded, setExcluded, itemId)}
        onExclude={itemId => toggle(excluded, setExcluded, locked, setLocked, itemId)} />}
      {result && lastInput && <SavePanel key={plan?.id ?? "new"} input={lastInput} result={result} plan={plan} dirty={dirty}
        onSaved={saved => { loadPlan(saved); setRefreshKey(key => key + 1) }} />}
      <PlansPanel refreshKey={refreshKey} activeId={plan?.id} onOpen={loadPlan}
        onChanged={saved => { if (saved) loadPlan(saved); setRefreshKey(key => key + 1) }}
        onDeleted={deletedId => { if (plan?.id === deletedId) setPlan(null); setRefreshKey(key => key + 1) }} />
    </div>
  </PageShell>
}

function CapsuleResult({ result, locked, excluded, onLock, onExclude }) {
  const [packed, setPacked] = useState([])
  const names = Object.fromEntries(result.capsule.map(item => [item.id, item.product.name]))
  const weather = result.weather
  const bySlot = result.capsule.reduce((groups, item) => ({ ...groups, [item.slot]: [...(groups[item.slot] ?? []), item] }), {})
  return <>
    <Panel aria-labelledby="capsule-weather" className="climate-print">
      <h2 id="capsule-weather">Weather coverage</h2>
      {weather.error && <ErrorState error={isPending(weather.error) ? 'Live weather is not available right now. Days use your assumptions or stay unknown.'
        : `Forecast unavailable: ${weather.error.message} Days use your assumptions or stay unknown.`} />}
      <ul className="climate-notes">
        <li>Forecast: {weather.coveredDates.length ? weather.coveredDates.map(dayLabel).join(', ') : 'none'}</li>
        <li>Your assumptions: {weather.manualDates.length ? weather.manualDates.map(dayLabel).join(', ') : 'none'}</li>
        <li>Unknown: {weather.unknownDates.length ? weather.unknownDates.map(dayLabel).join(', ') : 'none'}</li>
        {weather.ignoredAssumptions.length > 0 && <li>Assumptions ignored because a forecast exists: {weather.ignoredAssumptions.map(dayLabel).join(', ')}</li>}
      </ul>
      {result.forecastSnapshot?.available && <p className="source">Forecast snapshot {result.forecastSnapshot.snapshotId} · fetched {formatInstant(result.forecastSnapshot.fetchedAt, result.forecastSnapshot.timezone)} · {result.forecastSnapshot.attribution}</p>}
    </Panel>

    <Panel aria-labelledby="capsule-items" className="climate-print">
      <div className="section-heading"><h2 id="capsule-items">Capsule · {result.capsule.length}/{result.limit} items</h2>
        <span>Coverage {percent(result.coverage.ratio)} of weighted needs</span></div>
      <meter className="climate-meter" min={0} max={1} value={result.coverage.ratio} aria-label="Weighted need coverage">{percent(result.coverage.ratio)}</meter>
      {result.warnings.map(row => <p key={row.code + (row.id ?? '')} className="error" role="alert">{row.message}</p>)}
      {!result.capsule.length && <EmptyState>No items were selected. {result.feasible ? 'Add items to your saved looks, include catalogue suggestions or raise the limit.' : ''}</EmptyState>}
      <ul className="cards">{result.capsule.map(item => <li key={item.id} className="climate-card">
        <h3>{item.product.name}</h3>
        <p>{slotLabel(item.slot)} · {item.owned ? <span className="climate-badge">owned (saved look)</span> : <span className="climate-badge status-unknown">not owned · catalogue suggestion</span>}
          {item.locked && <span className="climate-badge">locked</span>}</p>
        <p>Shell: {item.product.shellComposition?.map(row => `${row.pct}% ${row.fiberId}`).join(', ') ?? 'unknown'} · suits {item.compatibleDays} of {result.days.length} days</p>
        <SourceBadge source={item.product.source} />
        <div className="actions no-print">
          <Button variant="quiet" aria-pressed={locked.includes(item.id)} onClick={() => onLock(item.id)}>{locked.includes(item.id) ? 'Unlock' : 'Lock'}</Button>
          <Button variant="quiet" aria-pressed={excluded.includes(item.id)} onClick={() => onExclude(item.id)}>{excluded.includes(item.id) ? 'Include again' : 'Exclude'}</Button>
        </div>
      </li>)}</ul>
      {excluded.length > 0 && <p className="climate-muted">Excluded for the next run: {excluded.length} item(s). Use “Rerun capsule” to apply lock and exclude changes.</p>}
      {result.skipped.length > 0 && <details><summary>{result.skipped.length} candidate(s) not used</summary>
        <ul className="climate-notes">{result.skipped.map(row => <li key={row.id}>{row.id}: {row.reason}</li>)}</ul></details>}
    </Panel>

    <Panel aria-labelledby="capsule-days" className="climate-print">
      <h2 id="capsule-days">Daily outfits</h2>
      <div className="table-scroll"><table>
        <thead><tr><th scope="col">Date</th><th scope="col">Weather basis</th><th scope="col">Conditions</th><th scope="col">Outfit</th><th scope="col">Unmet needs</th></tr></thead>
        <tbody>{result.days.map(day => <tr key={day.date}>
          <th scope="row">{dayLabel(day.date)}</th>
          <td>{day.source === 'forecast' ? 'Forecast' : day.source === 'manual' ? 'Your assumption' : 'Unknown'}</td>
          <td>{day.weatherKnown ? (day.conditions.flags.join(', ') || 'comfortable') : day.note}</td>
          <td>{Object.entries(day.outfit).map(([slot, itemId]) => `${slotLabel(slot)}: ${names[itemId]}`).join(' · ') || '—'}</td>
          <td>{day.unmet.length ? day.unmet.map(row => row.reason).join(' ') : 'None'}</td>
        </tr>)}</tbody>
      </table></div>
    </Panel>

    <Panel aria-labelledby="capsule-checklist" className="climate-print">
      <h2 id="capsule-checklist">Packing checklist</h2>
      {Object.entries(bySlot).map(([slot, items]) => <fieldset key={slot} className="climate-prefs"><legend>{slotLabel(slot)}</legend>
        {items.map(item => <label key={item.id} className="climate-check"><input type="checkbox" checked={packed.includes(item.id)}
          onChange={event => setPacked(event.target.checked ? [...packed, item.id] : packed.filter(value => value !== item.id))} />
          {item.product.name}{item.owned ? '' : ' (not owned)'}</label>)}
      </fieldset>)}
      {result.unmetNeeds.length > 0 && <p>Still missing: {result.unmetNeeds.map(slotLabel).join(', ')}. These are generic needs, not product claims.</p>}
      {result.reminders.map(text => <p key={text} className="climate-muted">{text}</p>)}
      <p className="climate-muted">{result.disclaimer} Checklist ticks stay in this browser tab only.</p>
    </Panel>
  </>
}

function SavePanel({ input, result, plan, dirty, onSaved }) {
  const id = useId()
  const [name, setName] = useState(plan?.name ?? 'My trip')
  const [state, setState] = useState({ status: 'idle' })
  async function save(asNew) {
    setState({ status: 'saving' })
    try {
      const saved = asNew || !plan ? await climateApi.createPlan({ name: name.trim() || 'My trip', input })
        : await climateApi.updatePlan(plan.id, { expectedVersion: plan.version, input, ...(name.trim() && name.trim() !== plan.name ? { name: name.trim() } : {}) })
      setState({ status: 'saved', at: saved.updatedAt })
      onSaved(saved)
    } catch (problem) {
      setState({ status: 'error', error: problem.code === 'VERSION_CONFLICT' ? 'This plan changed elsewhere. Reload it from the saved plans list and try again.' : problem })
    }
  }
  function exportJson() {
    const blob = new Blob([capsuleExport({ input, result, plan: plan ? { id: plan.id, version: plan.version } : null })], { type: 'application/json' })
    const url = URL.createObjectURL(blob)
    const link = Object.assign(document.createElement('a'), { href: url, download: 'waldorf-travel-capsule.json' })
    link.click()
    URL.revokeObjectURL(url)
  }
  return <Panel aria-labelledby={id + '-save'} className="no-print">
    <h2 id={id + '-save'}>Save, print or export</h2>
    {dirty && <p className="climate-muted">Rerun the capsule before saving so the saved result matches your inputs.</p>}
    <div className="climate-inline">
      <Field label="Plan name" id={id + '-name'}><input id={id + '-name'} value={name} maxLength={120} onChange={event => setName(event.target.value)} /></Field>
      <Button onClick={() => save(false)} disabled={dirty || state.status === 'saving'}>{plan ? 'Save as new revision' : 'Save plan'}</Button>
      {plan && <Button variant="quiet" onClick={() => save(true)} disabled={dirty || state.status === 'saving'}>Save as a new plan</Button>}
      <Button variant="quiet" onClick={() => window.print()}>Print checklist</Button>
      <Button variant="quiet" onClick={exportJson}>Export JSON</Button>
    </div>
    <p className="climate-muted">The server recomputes the capsule when saving. Saved destinations keep only rounded coordinates.</p>
    {state.status === 'saved' && <p role="status">Saved {formatInstant(state.at)}.</p>}
    {state.status === 'error' && <ErrorState error={state.error} />}
  </Panel>
}

function PlansPanel({ refreshKey, activeId, onOpen, onChanged, onDeleted }) {
  const id = useId()
  const [list, setList] = useState({ status: 'loading' })
  const [history, setHistory] = useState(null)
  const [confirm, setConfirm] = useState(null)
  const [message, setMessage] = useState(null)
  const load = useCallback(async signal => {
    try {
      const { data, meta } = await climateApi.listPlans({ limit: 20 }, { signal })
      setList({ status: 'ready', items: data, total: meta.total })
    } catch (problem) {
      if (problem.name !== 'AbortError') setList({ status: 'error', error: problem })
    }
  }, [])
  useEffect(() => {
    const controller = new AbortController()
    void load(controller.signal)
    return () => controller.abort()
  }, [load, refreshKey])

  async function act(fn, success) {
    setMessage(null)
    try {
      const saved = await fn()
      setMessage(success)
      onChanged(saved)
    } catch (problem) {
      setMessage(problem.code === 'VERSION_CONFLICT' ? 'This plan changed elsewhere. The list was reloaded.' : problem.message)
      void load()
    }
  }
  async function showHistory(item) {
    try {
      const { data } = await climateApi.revisions(item.id)
      setHistory({ plan: item, revisions: data })
    } catch (problem) {
      setMessage(problem.message)
    }
  }
  return <Panel aria-labelledby={id + '-plans'} className="no-print">
    <h2 id={id + '-plans'}>Saved plans</h2>
    {list.status === 'loading' && <LoadingState>Loading your plans…</LoadingState>}
    {list.status === 'error' && <ErrorState error={list.error} onRetry={() => load()} />}
    {list.status === 'ready' && !list.items.length && <EmptyState>No saved plans yet.</EmptyState>}
    {message && <p role="status">{message}</p>}
    {list.status === 'ready' && list.items.length > 0 && <ul className="stack climate-plan-list">{list.items.map(item => <li key={item.id} className={'climate-card' + (item.id === activeId ? ' is-selected' : '')}>
      <h3>{item.name}</h3>
      <p>{item.destination ?? 'Destination'} · {dayLabel(item.startDate)} – {dayLabel(item.endDate)} · {item.itemCount}/{item.limit} items · coverage {percent(item.coverage)} · revision {item.version}</p>
      <p className="climate-muted">Forecast fetched {item.forecastFetchedAt ? formatInstant(item.forecastFetchedAt) : 'not available'} · updated {formatInstant(item.updatedAt)}</p>
      <div className="actions">
        <Button variant="quiet" onClick={async () => { try { onOpen(await climateApi.getPlan(item.id)) } catch (problem) { setMessage(problem.message) } }}>Open</Button>
        <Button variant="quiet" onClick={() => act(() => climateApi.updatePlan(item.id, { expectedVersion: item.version, refresh: true }), 'Forecast refreshed as a new revision.')}>Refresh forecast</Button>
        <Button variant="quiet" onClick={() => showHistory(item)}>History</Button>
        <Button variant="danger" onClick={() => setConfirm(item)}>Delete</Button>
      </div>
    </li>)}</ul>}
    <Dialog open={Boolean(history)} onClose={() => setHistory(null)} title={history ? `History · ${history.plan.name}` : 'History'}>
      {history && <ol className="stack">{history.revisions.map(revision => <li key={revision.id}>
        <p>Revision {revision.version} · {revision.reason} · {formatInstant(revision.createdAt)} · {revision.snapshot.result.capsule.length} items
          · forecast {revision.snapshot.forecastSnapshot?.snapshotId ?? 'none'}</p>
        {revision.version !== history.plan.version && <Button variant="quiet" onClick={() => {
          const target = history.plan
          setHistory(null)
          void act(() => climateApi.restore(target.id, { revisionId: revision.id, expectedVersion: target.version }), `Restored revision ${revision.version} as a new revision.`)
        }}>Restore as new revision</Button>}
      </li>)}</ol>}
    </Dialog>
    <Dialog open={Boolean(confirm)} onClose={() => setConfirm(null)} title="Delete this plan?">
      {confirm && <div className="stack"><p>“{confirm.name}” leaves your list. Its revision history is kept for audit and any Digital Passport reference.</p>
        <div className="actions"><Button variant="danger" onClick={async () => {
          const target = confirm
          setConfirm(null)
          try {
            await climateApi.deletePlan(target.id)
            setMessage('Plan deleted.')
            onDeleted(target.id)
          } catch (problem) { setMessage(problem.message) }
        }}>Delete plan</Button><Button variant="quiet" onClick={() => setConfirm(null)}>Cancel</Button></div></div>}
    </Dialog>
  </Panel>
}
