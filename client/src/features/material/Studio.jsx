import { lazy, Suspense, useEffect, useId, useMemo, useReducer, useRef, useState } from 'react'
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom'
import { FabricSpec, Id, Library, Name } from '@waldorf/contracts'
import { useAuth } from '../../app/AuthProvider.jsx'
import { useWorkspace } from '../../app/WorkspaceProvider.jsx'
import { api } from '../../services/apiClient.js'
import { Button, EmptyState, ErrorState, LoadingState, PageShell, RoomHeader } from '../../ui/index.jsx'
import { draftKey, draftSpec, getLocalDraft, historyReducer, isWorkspaceReplay, newDraft, previewSpec, sameWorkspaceSpec,
  startDraftHistory, storeLocalDraft } from './draft.js'
import { Fibers } from './Fibers.jsx'
import { parseLabelHandoff, parsePaletteHandoff } from './ports.js'
import './material.css'

const PatternAtelier = lazy(() => import('./PatternAtelier.jsx'))
const Loom = lazy(() => import('./Loom.jsx'))
const Fingerprint = lazy(() => import('./Fingerprint.jsx'))
const Metamorphosis = lazy(() => import('./Metamorphosis.jsx'))
const Garment = lazy(() => import('./GarmentPreview.jsx').then(module => ({ default: module.GarmentPreview })))
const tabs = ['Fibralchemy', 'Pattern Atelier', 'Digital Loom', 'Material Fingerprint', 'Metamorphosis', 'Garment Preview']
const tabKeys = ['blend', 'pattern', 'loom', 'evidence', 'comparison', 'garment']
const observedWorkspace = new WeakMap()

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

  return <PageShell room="sage" className="material-studio">
    <RoomHeader title={user ? 'Fabric Lab' : 'Fabric Studio'}
      description="Blend fibers, edit a repeat and preview your design on a garment." />
    {!idValid ? <ErrorState error="This design ID is invalid." /> : !user ?
      library.result?.error?.code === 'FEATURE_UNAVAILABLE' ?
        <><EmptyState>This room is not implemented in the current build.</EmptyState><p>Textile Library integration is pending.</p></> :
        <div className="stack"><p>Sign in to work with textile evidence and save design revisions.</p><Link to="/login">Sign in to Fabric Lab</Link></div> :
      design.result?.error ?
      <><ErrorState error={design.result.error} onRetry={design.retry} /><Link to="/wardrobe">Open Wardrobe</Link></> :
      designId && !loaded ? <LoadingState>Loading the requested fabric design…</LoadingState> :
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
  const leavingForDiscovery = useRef(false)
  const tabsRef = useRef([])
  const [active, select] = useState(0)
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

  function moveTab(event, index) {
    const direction = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -1, ArrowDown: 1 }[event.key]
    const requested = direction === undefined ? { Home: 0, End: tabs.length - 1 }[event.key] :
      (index + direction + tabs.length) % tabs.length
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
    if (action === 'save' && !name.success) { setProblem(new Error('Enter a design name.')); return }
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

  return <div className="material-workspace stack">
    <div className="material-toolbar">
      <label>Design name<input value={draft.name} maxLength={120} disabled={Boolean(busy)}
        onChange={event => edit({ name: event.target.value })} /></label>
      <div className="actions">
        {!saved && <Button variant="quiet" disabled={Boolean(busy)} onClick={() => edit(() => newDraft())}>Start blank blend</Button>}
        <Button variant="quiet" disabled={!past.length || Boolean(busy)} onClick={() => dispatch({ type: 'undo' })}>Undo</Button>
        <Button variant="quiet" disabled={!next.length || Boolean(busy)} onClick={() => dispatch({ type: 'redo' })}>Redo</Button>
        <Button variant="quiet" disabled={Boolean(busy)} onClick={() => setPinned(structuredClone(draft))}>Pin comparison</Button>
        <Button variant="quiet" disabled={Boolean(busy)} onClick={() => submit('find')}>Open Material DNA</Button>
        <Button disabled={Boolean(busy)} onClick={() => submit('save')}>{busy === 'save' ? 'Saving…' : 'Save design'}</Button>
      </div>
    </div>
    <div className="material-status">
      <p aria-live="polite">{status || (location.state?.savedVersion === version ? 'Saved revision ' + version + '.' :
        saved ? 'Revision ' + version : 'Draft · kept in this tab')}</p>
      {saved && <div className="actions"><Link to="/wardrobe">Wardrobe & revision history</Link><Link to="/fabric">Open a new blend</Link></div>}
    </div>
    {storageIssue && <p role="status">Local draft recovery is unavailable in this browser.</p>}
    {offer && !handoffApplied && <Button variant="quiet" onClick={acceptHandoff}>Review and import {offer.kind === 'palette' ? 'palette' : 'label'} handoff</Button>}
    {problem && <ErrorState error={problem} onRetry={problem.code === 'VERSION_CONFLICT' ? reload : undefined} />}
    {!library.result && <LoadingState>Loading permitted Textile Library fibers…</LoadingState>}
    {library.result?.error && <ErrorState error={library.result.error} onRetry={library.retry} />}
    {libraryData && permitted.size === 0 && <EmptyState>The Textile Library has no permitted fibers for this Studio.</EmptyState>}
    <div role="tablist" aria-label="Fabric Lab tools" className="material-tabs">
      {tabs.map((tab, i) => <button key={tab} ref={node => { tabsRef.current[i] = node }} type="button" role="tab"
        id={tabId + '-' + tabKeys[i]} aria-selected={i === active} aria-controls={tabId + '-panel-' + tabKeys[i]}
        tabIndex={i === active ? 0 : -1} onClick={() => select(i)} onKeyDown={event => moveTab(event, i)}>{tab}</button>)}
    </div>
    {tabKeys.map((name, index) => <section key={name} id={tabId + '-panel-' + name} role="tabpanel"
      aria-labelledby={tabId + '-' + name} hidden={index !== active} tabIndex={0}>
      {index === active && <fieldset className="material-panel" disabled={Boolean(busy)}>
        <Suspense fallback={<LoadingState>Loading {tabs[active]}…</LoadingState>}>
          {active === 0 && <Fibers draft={draft} edit={edit} library={libraryData} />}
          {active === 1 && <PatternAtelier draft={draft} edit={edit} swatch={swatch} />}
          {active === 2 && <Loom draft={draft} edit={edit} swatch={swatch} />}
          {active === 3 && <Fingerprint spec={validation.spec} referenceSpec={reference} pinned={pinned} />}
          {active === 4 && <Metamorphosis draft={draft} pinned={pinned} pin={() => setPinned(structuredClone(draft))} swatch={swatch} />}
          {active === 5 && <section className="material-workbench stack" aria-label="Garment">
            <div className="material-form-grid">
              <label>Garment model<select value={modelId} onChange={event => edit({ modelId: event.target.value })}>
                <option>dress</option><option>blazer</option><option>skirt</option></select></label>
              <label>Lighting<select value={lighting} onChange={event => setLighting(event.target.value)}>
                <option>day</option><option>evening</option></select></label>
            </div>
            <Garment spec={swatch} lighting={lighting} offsets={draft.offsets} />
          </section>}
        </Suspense>
      </fieldset>}
    </section>)}
  </div>
}

export default Studio
