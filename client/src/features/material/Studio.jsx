import { lazy, Suspense, useEffect, useId, useMemo, useReducer, useRef, useState, useSyncExternalStore } from 'react'
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom'
import { FabricSpec, Id, Library, Name } from '@waldorf/contracts'
import { useAuth } from '../../app/AuthProvider.jsx'
import { useWorkspace } from '../../app/WorkspaceProvider.jsx'
import { api } from '../../services/apiClient.js'
import { Button, EmptyState, ErrorState, LoadingState, PageShell, Segmented } from '../../ui/index.jsx'
import { blendTotal } from './blend.js'
import { FlatCloth } from './ClothCanvas.jsx'
import { defaultPattern, defaultWeave, draftKey, draftSpec, getLocalDraft, historyReducer, isWorkspaceReplay, newDraft, previewSpec, sameWorkspaceSpec,
  startDraftHistory, storeLocalDraft } from './draft.js'
import { Fibers } from './Fibers.jsx'
import { flash } from './motion.js'
import { parseLabelHandoff, parsePaletteHandoff } from './ports.js'
import { TechnicalSamples } from './TechnicalSamples.jsx'
import './material.css'

const Drape = lazy(() => import('./Drape.jsx').then(module => ({ default: module.Drape })))
const PatternAtelier = lazy(() => import('./PatternAtelier.jsx'))
const Loom = lazy(() => import('./Loom.jsx'))
const Fingerprint = lazy(() => import('./Fingerprint.jsx'))
const Metamorphosis = lazy(() => import('./Metamorphosis.jsx'))
const Garment = lazy(() => import('./GarmentPreview.jsx').then(module => ({ default: module.GarmentPreview })))
// Each section keeps the name of its feature beside the plain title.
const sections = [
  { key: 'blend', name: 'Fibralchemy', title: 'Blend' },
  { key: 'pattern', name: 'Pattern Atelier', title: 'Pattern' },
  { key: 'loom', name: 'Digital Loom', title: 'Weave' },
  { key: 'evidence', name: 'Material Fingerprint', title: 'Evidence' },
  { key: 'comparison', name: 'Metamorphosis', title: 'Compare' },
  { key: 'garment', name: 'Garment Preview', title: 'Garment' },
]
const views = [{ value: 'flat', label: 'Flat' }, { value: 'draped', label: 'Draped' }, { value: 'garment', label: 'On garment' }]
const lights = [{ value: 'day', label: 'Day' }, { value: 'evening', label: 'Evening' }]
const sampleCloth = previewSpec({ structure: 'plain', modelId: 'dress', weave: defaultWeave,
  pattern: { ...defaultPattern, kind: 'plaid', colors: ['#354C41', '#A1AD98'], repeat: 2 } })
const observedWorkspace = new WeakMap()

const wideScreen = window.matchMedia('(min-width: 64rem)')
function useWideScreen() {
  return useSyncExternalStore(notify => {
    wideScreen.addEventListener('change', notify)
    return () => wideScreen.removeEventListener('change', notify)
  }, () => wideScreen.matches)
}

function useResource(path, validate, options = {}) {
  const [response, setResponse] = useState(null)
  const [attempt, retry] = useState(0)
  const { privateRequest, scope } = options
  useEffect(() => {
    if (!path) return
    const controller = new AbortController()
    api(path, { signal: controller.signal, ...(privateRequest ? {} : { token: null }) }).then(data => {
      if (!controller.signal.aborted) setResponse({ path, attempt, scope, value: validate(data) })
    }).catch(error => { if (!controller.signal.aborted) setResponse({ path, attempt, scope, error }) })
    return () => controller.abort()
  }, [path, attempt, validate, privateRequest, scope])
  const result = response?.path === path && response?.attempt === attempt && response.scope === scope ? response : null
  return { result, retry: () => retry(value => value + 1) }
}

function validateDesign(design) {
  if (design?.kind !== 'fabric') throw new Error('This design does not contain a fabric.')
  return { ...design, spec: FabricSpec.parse(design.spec) }
}
const validateLibrary = value => Library.parse(value)

function Studio() {
  const { user } = useAuth()
  const [params] = useSearchParams()
  const designId = params.get('designId')
  const idValid = designId === null || Id.safeParse(designId).success
  const design = useResource(user && idValid && designId ? '/designs/' + designId : null, validateDesign,
    { privateRequest: true, scope: user?.id })
  const library = useResource('/library', validateLibrary)
  const [epoch, setEpoch] = useState(0)
  const loaded = design.result?.value
  function reload() {
    try { sessionStorage.removeItem(draftKey(user.id, designId)) } catch { /* Local storage is optional. */ }
    setEpoch(value => value + 1)
    design.retry()
  }

  return <PageShell room="park" className="material-studio">
    {!idValid ? <div className="studio-notice stack"><h1>{user ? 'Fabric Lab' : 'Fabric Studio'}</h1>
      <ErrorState error="This design ID is invalid." /></div> : !user ?
      <div className="studio">
        <div className="studio-stage"><FlatCloth spec={sampleCloth} /></div>
        <div className="studio-bench studio-notice stack">
          <h1>Fabric Studio</h1>
          {library.result?.error?.code === 'FEATURE_UNAVAILABLE' ?
            <ErrorState error="The Textile Library is not available right now. Try again shortly." onRetry={library.retry} /> :
            <><p>Sign in to blend fibers, draw a weave and save design revisions with textile evidence.</p>
              <div><Link className="button button-primary" to="/login">Sign in to Fabric Lab</Link></div></>}
        </div>
      </div> :
      design.result?.error ?
      <div className="studio-notice stack"><h1>Fabric Lab</h1><ErrorState error={design.result.error} onRetry={design.retry} />
        <Link to="/wardrobe">Open Wardrobe</Link></div> :
      designId && !loaded ? <div className="studio-notice stack"><h1>Fabric Lab</h1>
        <LoadingState>Loading the requested fabric design…</LoadingState></div> :
      <StudioWorkspace key={[user.id, designId, epoch].join(':')} actorId={user.id} design={loaded}
        library={library} reload={reload} />}
  </PageShell>
}

function StudioWorkspace({ actorId, design, library, reload }) {
  const navigate = useNavigate()
  const location = useLocation()
  const { fabricDraft, setDraft, setActiveLook } = useWorkspace()
  const tabId = useId()
  const currentRequest = useRef(null)
  const nameRef = useRef(null)
  const leavingForDiscovery = useRef(false)
  const tabsRef = useRef([])
  const sectionsRef = useRef([])
  const wide = useWideScreen()
  const [active, setActive] = useState(0)
  const [view, setView] = useState('draped')
  const [zoom, setZoom] = useState(1)
  const [comparing, setComparing] = useState(false)
  const [saved, setSaved] = useState(design ?? null)
  const key = draftKey(actorId, saved?.id)
  const version = saved?.version ?? 0
  const incoming = saved ? null : fabricDraft
  const seen = useRef(incoming)
  const [state, dispatch] = useReducer(historyReducer, null, () => {
    const cached = getLocalDraft(key, version)
    const observed = observedWorkspace.get(setActiveLook)
    const previous = observed?.actorId === actorId ? observed : null
    const replayed = isWorkspaceReplay(incoming, previous?.published ? null : previous?.spec,
      previous?.published ? previous.spec : cached?.workspaceReceipt)
    return startDraftHistory({ workspace: incoming, loaded: design, saved: cached,
      replayed })
  })
  const { draft, past, next, workspaceReceipt } = state
  const [pinned, setPinned] = useState(() => design ? newDraft(design.spec, design.name) : null)
  const [busy, setBusy] = useState('')
  const [status, setStatus] = useState('')
  const [problem, setProblem] = useState(null)
  const [lighting, setLighting] = useState('day')
  const [handoffApplied, setHandoffApplied] = useState(false)
  const [storageIssue, setStorageIssue] = useState(false)
  const libraryData = library.result?.value
  const permitted = useMemo(() => libraryData ? new Set(libraryData.fibers
    .filter(row => row.sources.some(source => source.rights === 'allowed')).map(row => row.id)) : null, [libraryData])
  const validation = useMemo(() => draftSpec(draft, permitted), [draft, permitted])
  const reference = useMemo(() => pinned ? draftSpec(pinned, permitted).spec : null, [pinned, permitted])
  const { modelId, pattern, structure, weave } = draft
  const swatch = useMemo(() => previewSpec({ modelId, pattern, structure, weave }), [modelId, pattern, structure, weave])
  const offer = location.state?.materialHandoff

  useEffect(() => {
    setStorageIssue(!storeLocalDraft(key, version, draft, saved ? null : workspaceReceipt))
  }, [key, version, draft, saved, workspaceReceipt])
  useEffect(() => {
    // Only the unsaved workspace draft is shared automatically. An owned
    // revision remains independent and can be copied through Open Material DNA.
    if (saved || leavingForDiscovery.current) return
    const observed = observedWorkspace.get(setActiveLook)
    if (seen.current !== incoming) {
      seen.current = incoming
      const ownPublication = observed?.actorId === actorId && observed.published &&
        sameWorkspaceSpec(incoming, observed.spec)
      observedWorkspace.set(setActiveLook, { actorId, spec: incoming })
      if (incoming && !ownPublication) {
        dispatch({ type: 'receive', spec: incoming })
        return
      }
    }
    observedWorkspace.set(setActiveLook, { actorId, spec: incoming })
    // Wait for the permitted Textile Library, and withdraw an outdated shared
    // snapshot while the local blend is incomplete or invalid.
    if (!libraryData) return
    const spec = validation.spec ?? null
    if (sameWorkspaceSpec(incoming, spec)) return
    observedWorkspace.set(setActiveLook, { actorId, spec, published: true })
    dispatch({ type: 'published', spec })
    storeLocalDraft(key, version, draft, spec)
    setDraft('fabric', spec)
  }, [actorId, incoming, setActiveLook, setDraft, saved, libraryData, validation, key, version, draft])
  useEffect(() => () => currentRequest.current?.abort(), [])

  function edit(change) {
    setStatus('')
    if (problem?.code !== 'VERSION_CONFLICT') setProblem(null)
    dispatch({ type: 'change', change })
  }

  function select(index) {
    setActive(index)
    if (sections[index].key === 'garment') setView('garment')
    if (wide) sectionsRef.current[index]?.scrollIntoView({ block: 'start' })
  }

  function moveTab(event, index) {
    const direction = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -1, ArrowDown: 1 }[event.key]
    const requested = direction === undefined ? { Home: 0, End: sections.length - 1 }[event.key] :
      (index + direction + sections.length) % sections.length
    if (requested === undefined) return
    event.preventDefault()
    select(requested)
    tabsRef.current[requested]?.focus()
  }

  function acceptHandoff() {
    try {
      const palette = offer.kind === 'palette' ? parsePaletteHandoff(offer.payload) : null
      const label = offer.kind === 'label' ? parseLabelHandoff(offer.payload) : null
      const imported = palette ?? label
      if (!imported) throw new Error('This Studio handoff type is unavailable.')
      const provider = palette ? 'Reviewed palette handoff' : 'User-reviewed label'
      const previous = draft.sources.some(row => row.provider === provider && row.externalId === imported.sourceRef)
      if (!previous && draft.sources.length >= 30) throw new Error('This draft has reached its evidence limit.')
      const sources = previous ? draft.sources : [...draft.sources, {
        provider, externalId: imported.sourceRef, url: null, fetchedAt: new Date().toISOString(),
        mode: 'manual', license: 'User-provided, rights unverified', rights: 'unknown',
      }]
      edit(palette ? { pattern: { ...pattern, colors: palette.colors.map(row => row.hex) }, sources, paletteOrigin: palette } :
        { composition: label.composition.map(row => ({ ...row, pct: String(row.pct), locked: false })), sources, labelOrigin: label })
      setHandoffApplied(true)
      setStatus('Handoff imported as user-reviewed draft information.')
      select(palette ? 1 : 0)
    } catch (error) { setProblem(error) }
  }

  async function submit(action) {
    if (currentRequest.current) return
    setProblem(null)
    setStatus('')
    const { spec, issue } = validation
    if (!spec || !libraryData) {
      setProblem(new Error(issue ?? 'Load the Textile Library before submitting a design.'))
      return
    }
    const name = Name.safeParse(draft.name)
    if (action === 'save' && !name.success) {
      setProblem(Object.assign(new Error('Name this fabric on the label over the cloth, then save.'), { field: 'name' }))
      nameRef.current.focus()
      flash(nameRef.current.closest('.studio-name'))
      return
    }
    const controller = new AbortController()
    currentRequest.current = controller
    setBusy(action)
    try {
      const validated = await api('/material/validate', { method: 'POST', body: { spec }, signal: controller.signal })
      const verified = FabricSpec.parse(validated.spec)
      if (controller.signal.aborted) return
      if (action === 'find') {
        leavingForDiscovery.current = true
        if (!saved) {
          observedWorkspace.set(setActiveLook, { actorId, spec: verified, published: true })
          storeLocalDraft(key, version, draft, verified)
        }
        setDraft('fabric', verified)
        navigate('/discovery')
        return
      }
      const body = { name: name.data, spec: verified }
      const result = validateDesign(await api(saved ? '/designs/' + saved.id : '/designs', {
        method: saved ? 'PATCH' : 'POST', signal: controller.signal,
        body: saved ? { ...body, expectedVersion: saved.version } : { ...body, kind: 'fabric' },
      }))
      if (controller.signal.aborted) return
      storeLocalDraft(draftKey(actorId, result.id), result.version, { ...draft,
        name: result.name, catalogOrigin: result.spec.catalogOrigin ?? null })
      setSaved(result)
      setStatus('Saved revision ' + result.version + '.')
      if (!saved) navigate('/fabric?designId=' + result.id, { replace: true, state: { savedVersion: result.version } })
    } catch (error) {
      if (!controller.signal.aborted) setProblem(error)
    } finally {
      currentRequest.current = null
      if (!controller.signal.aborted) setBusy('')
    }
  }

  function content(name) {
    if (name === 'blend') return <Fibers draft={draft} edit={edit} library={libraryData} />
    if (name === 'pattern') return <PatternAtelier draft={draft} edit={edit} swatch={swatch} />
    if (name === 'loom') return <Loom draft={draft} edit={edit} />
    if (name === 'evidence') return <div className="stack">
      <label className="studio-target"><strong>Target GSM (g/m²)</strong><input inputMode="decimal" maxLength={12} value={draft.targetGsm}
        onChange={event => edit({ targetGsm: event.target.value })} /></label>
      <Fingerprint spec={validation.spec} referenceSpec={reference} pinned={pinned} />
      <TechnicalSamples library={libraryData} />
    </div>
    if (name === 'comparison') return <>
      {wide && <Button variant="text" aria-expanded={comparing} onClick={() => setComparing(value => !value)}>Compare with a pinned draft</Button>}
      {(comparing || !wide) && <Metamorphosis draft={draft} pinned={pinned} pin={() => setPinned(structuredClone(draft))} swatch={swatch} />}
    </>
    return <div className="stack">
      <label className="field">Garment model<select value={modelId} onChange={event => edit({ modelId: event.target.value })}>
        <option>dress</option><option>blazer</option><option>skirt</option></select></label>
      {view !== 'garment' && <div><Button variant="text" onClick={() => setView('garment')}>Show on garment</Button></div>}
    </div>
  }
  const targetText = validation.spec?.targetGsm ? ' · ' + validation.spec.targetGsm + ' g/m² target' : ''

  return <div className="studio">
    <div className={'studio-stage is-' + view}>
      <div className="studio-cloth">
        <Suspense fallback={null}>
          {view === 'flat' ? <FlatCloth weaves spec={swatch} offsets={draft.offsets} repeat={420 * zoom} label="Current fabric, flat" /> :
            view === 'draped' ? <Drape spec={swatch} offsets={draft.offsets} lighting={lighting} label="Current fabric, draped" /> :
              <Garment spec={swatch} lighting={lighting} offsets={draft.offsets} />}
        </Suspense>
      </div>
      <div className={'studio-name cloth-label' + (problem?.field === 'name' ? ' is-missing' : '')}>
        <label><span className="sr-only">Design name</span><input ref={nameRef} value={draft.name} maxLength={120} placeholder="Name this fabric"
          aria-invalid={problem?.field === 'name' || undefined}
          disabled={Boolean(busy)} onChange={event => edit({ name: event.target.value })} /></label>
        <p><span aria-live="polite">{status || (location.state?.savedVersion === version ? 'Saved revision ' + version + '.' :
          saved ? 'Revision ' + version : 'Draft · kept in this tab')}</span>{' · ' + structure + targetText}</p>
      </div>
      <div className="studio-view cloth-label">
        <Segmented label="Fabric view" options={views} value={view} onChange={setView} />
        {view === 'flat' && <label>Preview zoom <input type="range" min="0.5" max="4" step="0.25" value={zoom}
          onChange={event => setZoom(Number(event.target.value))} /></label>}
      </div>
      {view !== 'flat' && <div className="studio-light cloth-label">
        <Segmented label="Lighting" options={lights} value={lighting} onChange={setLighting} /></div>}
    </div>
    <div className="studio-bench">
      <div className="studio-head stack">
        <h1>Fabric Lab</h1>
        <div className="actions">
          {!saved && <Button variant="text" disabled={Boolean(busy)} onClick={() => edit(() => newDraft())}>Start blank blend</Button>}
          {saved && <><Link to="/wardrobe">Wardrobe & revision history</Link><Link to="/fabric">Open a new blend</Link></>}
        </div>
        {storageIssue && <p role="status">Local draft recovery is unavailable in this browser.</p>}
        {offer && !handoffApplied && <div><Button variant="quiet" onClick={acceptHandoff}>Review and import {offer.kind === 'palette' ? 'palette' : 'label'} handoff</Button></div>}
        {!library.result && <LoadingState>Loading permitted Textile Library fibers…</LoadingState>}
        {library.result?.error && <ErrorState error={library.result.error} onRetry={library.retry} />}
        {libraryData && permitted.size === 0 && <EmptyState>The Textile Library has no permitted fibers for this Studio.</EmptyState>}
      </div>
      {!wide && <div role="tablist" aria-label="Fabric Lab tools" className="studio-tabs">
        {sections.map((section, i) => <button key={section.key} ref={node => { tabsRef.current[i] = node }} type="button" role="tab"
          id={tabId + '-' + section.key} aria-selected={i === active} aria-controls={tabId + '-panel-' + section.key}
          tabIndex={i === active ? 0 : -1} onClick={() => select(i)} onKeyDown={event => moveTab(event, i)}>{section.name}</button>)}
      </div>}
      <fieldset disabled={Boolean(busy)} className="studio-sections">
        <legend className="sr-only">Fabric design</legend>
        {sections.map((section, index) => <section key={section.key} ref={node => { sectionsRef.current[index] = node }}
          id={tabId + '-panel-' + section.key} className="studio-section" {...(wide ? { 'aria-labelledby': tabId + '-title-' + section.key } :
            { role: 'tabpanel', 'aria-labelledby': tabId + '-' + section.key, hidden: index !== active, tabIndex: 0 })}>
          {(wide || index === active) && <>
            <div className="section-heading"><h2 id={tabId + '-title-' + section.key}>{section.title}{' '}
              {wide && <span className="studio-feature">{section.name}</span>}</h2>
            {section.key === 'blend' && <output aria-live="polite" className="muted">Adds up to {blendTotal(draft.composition)}%</output>}</div>
            <Suspense fallback={<LoadingState>Loading {section.name}…</LoadingState>}>{content(section.key)}</Suspense>
          </>}
        </section>)}
      </fieldset>
      <div className="studio-save">
        {problem && <ErrorState error={problem} onRetry={problem.code === 'VERSION_CONFLICT' ? reload : undefined} />}
        <Button disabled={Boolean(busy)} onClick={() => submit('save')}>{busy === 'save' ? 'Saving…' : 'Save design'}</Button>
        <Button variant="text" disabled={!past.length || Boolean(busy)} onClick={() => dispatch({ type: 'undo' })}>Undo</Button>
        <Button variant="text" disabled={!next.length || Boolean(busy)} onClick={() => dispatch({ type: 'redo' })}>Redo</Button>
      </div>
      <div className="studio-more actions">
        <Button variant="quiet" disabled={Boolean(busy)} onClick={() => submit('find')}>Open Material DNA</Button>
        <Button variant="text" disabled={Boolean(busy)} onClick={() => setPinned(structuredClone(draft))}>Pin comparison</Button>
      </div>
    </div>
  </div>
}

export default Studio
