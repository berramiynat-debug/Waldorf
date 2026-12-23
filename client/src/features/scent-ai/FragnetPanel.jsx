import { useEffect, useMemo, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { api, apiEnvelope } from '../../services/apiClient.js'
import { useAuth } from '../../app/AuthProvider.jsx'
import { Button, Dialog, EmptyState, ErrorState, Field, LoadingState, SourceBadge } from '../../ui/index.jsx'
import {
  BOTTLE_STYLES, EMPTY_PYRAMID, MAX_NOTES_PER_LAYER, PYRAMID_LAYERS,
  addNoteToLayer, moveNoteToLayer, moveNoteWithinLayer, normalizeWeightsSummary, noteLabel,
  removeNoteFromLayer, setNoteIntensity,
} from './fragranceUtils.js'

const LIMIT = 20
const LAYER_LABELS = { top: 'Top', heart: 'Heart', base: 'Base' }
const INTENSITY_LABELS = ['Subtle', 'Delicate', 'Balanced', 'Rich', 'Bold']

function familyOf(note) {
  if (!note) return ''
  const value = note.family ?? note.olfactoryFamily ?? note.category ?? ''
  return Array.isArray(value) ? value.join(', ') : String(value || '')
}

function normalizeNote(note) {
  const id = note?.id ?? note?.noteId ?? note?.slug ?? note?._id ?? ''
  return {
    id: String(id),
    name: note?.name ?? note?.title ?? String(id),
    family: familyOf(note) || 'Uncategorized',
    description: note?.description ?? note?.summary ?? note?.notes ?? '',
    source: note?.source ?? (Array.isArray(note?.sources) ? note.sources[0] : null) ?? null,
  }
}

function extractNotes(payload, page, limit) {
  const data = payload?.data
  const items = Array.isArray(data) ? data
    : Array.isArray(data?.items) ? data.items
      : Array.isArray(data?.notes) ? data.notes
        : []
  const rawMeta = payload?.meta || data?.meta || {}
  const meta = {
    page: Number.isInteger(rawMeta.page) ? rawMeta.page : page,
    limit: Number.isInteger(rawMeta.limit) ? rawMeta.limit : limit,
    total: Number.isInteger(rawMeta.total) ? rawMeta.total : items.length,
    hasTotal: Number.isInteger(rawMeta.total),
    families: Array.isArray(rawMeta.families) ? rawMeta.families.filter(item => typeof item === 'string') : [],
  }
  return { items: items.map(normalizeNote), meta }
}

function extractDesigns(payload) {
  const data = payload?.data
  const items = Array.isArray(data) ? data
    : Array.isArray(data?.items) ? data.items
      : Array.isArray(data?.designs) ? data.designs
        : []
  return items.filter(item => !item.kind || item.kind === 'fragrance')
}

function designId(design) {
  return String(design?.id ?? design?._id ?? '')
}

function isUnavailable(error) {
  return error?.status === 503 && (error?.code === 'FEATURE_UNAVAILABLE' || !error?.code)
}

export default function FragnetPanel({ pyramid, onChange, validSpec }) {
  const { user } = useAuth()
  const [searchInput, setSearchInput] = useState('')
  const [query, setQuery] = useState('')
  const [family, setFamily] = useState('')
  const [page, setPage] = useState(1)
  const [reloadKey, setReloadKey] = useState(0)
  const [notesState, setNotesState] = useState({ loading: true, error: null, notes: [], meta: { page: 1, limit: LIMIT, total: 0, hasTotal: false } })
  const [families, setFamilies] = useState([])
  const [knownNames, setKnownNames] = useState({})
  const [dragOverLayer, setDragOverLayer] = useState(null)
  const [announcement, setAnnouncement] = useState('')
  const [normalizedView, setNormalizedView] = useState(false)
  const [designName, setDesignName] = useState('Untitled Fragrance')

  const [designsState, setDesignsState] = useState({ loading: false, error: null, unavailable: false, designs: [] })
  const [designsReload, setDesignsReload] = useState(0)
  const [selectedDesignId, setSelectedDesignId] = useState('')
  const [saveState, setSaveState] = useState({ pending: false, error: null, notice: '' })
  const [revisionView, setRevisionView] = useState({ open: false, designId: '', designName: '', loading: false, error: null, revisions: [], pendingId: '' })

  const nextFocus = useRef(null)
  // A moved note gets a new row and a removed one is gone, so the focus is put back where the work continues.
  useEffect(() => {
    if (!nextFocus.current) return
    document.getElementById(nextFocus.current)?.focus()
    nextFocus.current = null
  }, [pyramid])

  useEffect(() => {
    const timer = setTimeout(() => {
      setQuery(searchInput.trim())
      setPage(1)
    }, 250)
    return () => clearTimeout(timer)
  }, [searchInput])

  useEffect(() => {
    const controller = new AbortController()
    const params = new URLSearchParams({ page: String(page), limit: String(LIMIT) })
    if (query) params.set('q', query)
    if (family) params.set('family', family)
    setNotesState(previous => ({ ...previous, loading: true, error: null }))
    apiEnvelope('/notes?' + params.toString(), { signal: controller.signal })
      .then(payload => {
        if (controller.signal.aborted) return
        const { items, meta } = extractNotes(payload, page, LIMIT)
        setNotesState({ loading: false, error: null, notes: items, meta })
        setKnownNames(previous => {
          const next = { ...previous }
          for (const note of items) next[note.id] = note.name
          return next
        })
        setFamilies(previous => {
          const next = new Set(previous)
          for (const item of meta.families) next.add(item)
          for (const note of items) if (note.family && note.family !== 'Uncategorized') next.add(note.family)
          return [...next].sort((a, b) => a.localeCompare(b))
        })
      })
      .catch(error => {
        if (controller.signal.aborted) return
        setNotesState(previous => ({ ...previous, loading: false, error }))
      })
    return () => controller.abort()
  }, [query, family, page, reloadKey])

  useEffect(() => {
    if (!user) {
      setDesignsState({ loading: false, error: null, unavailable: false, designs: [] })
      return
    }
    const controller = new AbortController()
    setDesignsState(previous => ({ ...previous, loading: true, error: null }))
    apiEnvelope('/designs?kind=fragrance&limit=50', { signal: controller.signal })
      .then(payload => {
        if (controller.signal.aborted) return
        setDesignsState({ loading: false, error: null, unavailable: false, designs: extractDesigns(payload) })
      })
      .catch(error => {
        if (controller.signal.aborted) return
        if (isUnavailable(error)) {
          setDesignsState({ loading: false, error: null, unavailable: true, designs: [] })
        } else {
          setDesignsState(previous => ({ ...previous, loading: false, error }))
        }
      })
    return () => controller.abort()
  }, [user, designsReload])

  const noteName = useMemo(() => (noteId => knownNames[noteId] || noteLabel(noteId)), [knownNames])
  const selectedDesign = designsState.designs.find(design => designId(design) === selectedDesignId) || null

  function announce(message) {
    setAnnouncement(message)
  }

  function addNote(noteId, layer) {
    const result = addNoteToLayer(pyramid, layer, noteId)
    if (result.status === 'added') {
      onChange(result.pyramid)
      announce('Added ' + noteName(noteId) + ' to ' + LAYER_LABELS[layer] + ' notes.')
    } else if (result.status === 'duplicate') {
      announce(noteName(noteId) + ' is already in the ' + LAYER_LABELS[layer] + ' layer.')
    } else {
      announce(LAYER_LABELS[layer] + ' layer is limited to ' + MAX_NOTES_PER_LAYER + ' notes.')
    }
  }

  function removeNote(layer, noteId) {
    nextFocus.current = 'layer-' + layer + '-title'
    onChange(removeNoteFromLayer(pyramid, layer, noteId))
    announce('Removed ' + noteName(noteId) + ' from ' + LAYER_LABELS[layer] + ' notes.')
  }

  function moveWithin(layer, noteId, direction) {
    onChange(moveNoteWithinLayer(pyramid, layer, noteId, direction))
    announce('Moved ' + noteName(noteId) + ' ' + direction + ' in ' + LAYER_LABELS[layer] + ' notes.')
  }

  function moveTo(layer, noteId, targetLayer) {
    const next = moveNoteToLayer(pyramid, layer, targetLayer, noteId)
    const moved = !next[layer].some(item => item.noteId === noteId) && next[targetLayer].some(item => item.noteId === noteId)
    if (moved) nextFocus.current = 'layer-of-' + targetLayer + '-' + noteId
    onChange(next)
    if (moved) announce('Moved ' + noteName(noteId) + ' to ' + LAYER_LABELS[targetLayer] + ' notes.')
    else announce('Could not move ' + noteName(noteId) + ' to ' + LAYER_LABELS[targetLayer] + ' (duplicate or layer is full).')
  }

  function changeIntensity(layer, noteId, intensity) {
    onChange(setNoteIntensity(pyramid, layer, noteId, intensity))
  }

  function handleDragStart(event, noteId, fromLayer = null) {
    const payload = fromLayer ? { noteId, fromLayer } : { noteId }
    event.dataTransfer.effectAllowed = fromLayer ? 'move' : 'copy'
    event.dataTransfer.setData('application/json', JSON.stringify(payload))
    event.dataTransfer.setData('text/plain', noteId)
  }

  function handleDrop(event, layer) {
    event.preventDefault()
    setDragOverLayer(null)
    let payload = null
    try {
      payload = JSON.parse(event.dataTransfer.getData('application/json'))
    } catch {
      const text = event.dataTransfer.getData('text/plain')
      if (text) payload = { noteId: text }
    }
    const noteId = payload?.noteId
    if (!noteId) return
    if (payload.fromLayer && PYRAMID_LAYERS.includes(payload.fromLayer)) {
      if (payload.fromLayer === layer) return
      moveTo(payload.fromLayer, noteId, layer)
    } else {
      addNote(noteId, layer)
    }
  }

  function updateBottleStyle(value) {
    onChange({ ...pyramid, bottleStyle: value })
  }

  function normalizeBottleStyle() {
    if (!pyramid.bottleStyle || !pyramid.bottleStyle.trim()) {
      onChange({ ...pyramid, bottleStyle: EMPTY_PYRAMID.bottleStyle })
    }
  }

  async function saveNewDesign() {
    if (!validSpec.success) {
      setSaveState({ pending: false, error: validSpec.error || 'Add at least one note before saving.', notice: '' })
      return
    }
    setSaveState({ pending: true, error: null, notice: '' })
    try {
      const created = await api('/designs', {
        method: 'POST',
        body: { kind: 'fragrance', name: designName.trim() || 'Untitled Fragrance', spec: validSpec.data },
      })
      setDesignsState(previous => ({
        ...previous,
        unavailable: false,
        designs: [created, ...previous.designs.filter(item => designId(item) !== designId(created))],
      }))
      setSelectedDesignId(designId(created))
      setSaveState({ pending: false, error: null, notice: 'Saved new fragrance design.' })
    } catch (error) {
      if (isUnavailable(error)) {
        setDesignsState(previous => ({ ...previous, unavailable: true, error: null }))
        setSaveState({
          pending: false,
          error: 'Saved designs are not available on this server build yet (503 FEATURE_UNAVAILABLE). Your local workspace draft is preserved.',
          notice: '',
        })
      } else {
        setSaveState({ pending: false, error, notice: '' })
      }
    }
  }

  async function updateSelectedDesign() {
    if (!selectedDesign) return
    if (!validSpec.success) {
      setSaveState({ pending: false, error: validSpec.error || 'Add at least one note before updating.', notice: '' })
      return
    }
    setSaveState({ pending: true, error: null, notice: '' })
    try {
      const updated = await api('/designs/' + encodeURIComponent(designId(selectedDesign)), {
        method: 'PATCH',
        body: { expectedVersion: selectedDesign.version, name: designName.trim() || 'Untitled Fragrance', spec: validSpec.data },
      })
      setDesignsState(previous => ({
        ...previous,
        designs: previous.designs.map(item => designId(item) === designId(updated) ? updated : item),
      }))
      setSaveState({ pending: false, error: null, notice: 'Updated selected fragrance design.' })
    } catch (error) {
      if (isUnavailable(error)) {
        setDesignsState(previous => ({ ...previous, unavailable: true, error: null }))
        setSaveState({
          pending: false,
          error: 'Saved designs are not available on this server build yet (503 FEATURE_UNAVAILABLE). Your local workspace draft is preserved.',
          notice: '',
        })
      } else {
        setSaveState({ pending: false, error, notice: '' })
      }
    }
  }

  function loadDesign(design) {
    const spec = design.spec
    onChange({
      top: Array.isArray(spec?.top) ? spec.top.map(item => ({ ...item })) : [],
      heart: Array.isArray(spec?.heart) ? spec.heart.map(item => ({ ...item })) : [],
      base: Array.isArray(spec?.base) ? spec.base.map(item => ({ ...item })) : [],
      bottleStyle: spec?.bottleStyle || EMPTY_PYRAMID.bottleStyle,
      sources: Array.isArray(spec?.sources) ? spec.sources.map(item => ({ ...item })) : [],
    })
    setDesignName(design.name || 'Untitled Fragrance')
    setSelectedDesignId(designId(design))
    announce('Loaded "' + (design.name || 'Untitled Fragrance') + '" into Fragnet.')
  }

  async function openRevisions(design) {
    setRevisionView({
      open: true,
      designId: designId(design),
      designName: design.name || 'Untitled Fragrance',
      loading: true,
      error: null,
      revisions: [],
      pendingId: '',
    })
    try {
      const payload = await apiEnvelope('/designs/' + encodeURIComponent(designId(design)) + '/revisions')
      const data = payload?.data
      const revisions = Array.isArray(data) ? data
        : Array.isArray(data?.items) ? data.items
          : Array.isArray(data?.revisions) ? data.revisions
            : []
      setRevisionView(previous => ({ ...previous, loading: false, revisions }))
    } catch (error) {
      if (isUnavailable(error)) {
        setDesignsState(previous => ({ ...previous, unavailable: true, error: null }))
        setRevisionView(previous => ({
          ...previous,
          loading: false,
          error: 'Revisions are not available on this server build yet (503 FEATURE_UNAVAILABLE). Your local workspace draft is preserved.',
        }))
      } else {
        setRevisionView(previous => ({ ...previous, loading: false, error }))
      }
    }
  }

  async function restoreRevision(revision) {
    const current = designsState.designs.find(design => designId(design) === revisionView.designId)
    const expectedVersion = current?.version ?? revision.version
    setRevisionView(previous => ({ ...previous, pendingId: String(revision.id ?? revision._id ?? ''), error: null }))
    try {
      const restored = await api('/designs/' + encodeURIComponent(revisionView.designId) + '/restore', {
        method: 'POST',
        body: { revisionId: revision.id ?? revision._id, expectedVersion },
      })
      setDesignsState(previous => ({
        ...previous,
        designs: previous.designs.map(item => designId(item) === designId(restored) ? restored : item),
      }))
      setSelectedDesignId(designId(restored))
      if (restored?.spec) loadDesign(restored)
      setRevisionView(previous => ({ ...previous, pendingId: '', open: false, revisions: [] }))
      setSaveState({ pending: false, error: null, notice: 'Restored revision ' + (revision.version ?? '') + '.' })
    } catch (error) {
      if (isUnavailable(error)) {
        setRevisionView(previous => ({
          ...previous,
          pendingId: '',
          error: 'Restoring revisions is not available on this server build yet (503 FEATURE_UNAVAILABLE).',
        }))
      } else {
        setRevisionView(previous => ({ ...previous, pendingId: '', error }))
      }
    }
  }

  const { notes, meta, loading, error } = notesState
  const totalPages = Math.max(1, Math.ceil((meta.hasTotal ? meta.total : 0) / meta.limit) || 1)
  const hasNext = meta.hasTotal ? page < totalPages : notes.length === LIMIT
  const totalNotes = pyramid.top.length + pyramid.heart.length + pyramid.base.length

  const saving = saveState.pending

  return <div className="stack">
    <div className="fragnet-split">
      <section aria-labelledby="fragnet-title" className="stack">
        <div className="section-heading">
          <h2 id="fragnet-title">Note pyramid builder</h2>
          <label className="scent-check"><input type="checkbox" checked={normalizedView} onChange={event => setNormalizedView(event.target.checked)} />
            Show normalized intensity proportions</label>
        </div>
        {normalizedView && <p>Intensity proportions are creative weights only, not chemical concentration or safe formulation.</p>}

        <div className="scent-strips">
          {PYRAMID_LAYERS.map(layer => {
            const items = pyramid[layer]
            const shares = normalizeWeightsSummary(items)
            return <section key={layer} id={'layer-' + layer} aria-labelledby={'layer-' + layer + '-title'}
              className={'scent-strip scent-strip-' + layer + (dragOverLayer === layer ? ' is-dragover' : '')}
              onDragOver={event => {
                event.preventDefault()
                event.dataTransfer.dropEffect = 'copy'
                if (dragOverLayer !== layer) setDragOverLayer(layer)
              }}
              onDragLeave={event => {
                if (!event.currentTarget.contains(event.relatedTarget)) setDragOverLayer(null)
              }}
              onDrop={event => handleDrop(event, layer)}>
              <div className="section-heading">
                <h3 id={'layer-' + layer + '-title'} tabIndex={-1}>{LAYER_LABELS[layer]} notes</h3>
                <span className="muted">{items.length} of {MAX_NOTES_PER_LAYER}</span>
              </div>
              {items.length === 0
                ? <p className="muted">No {LAYER_LABELS[layer].toLowerCase()} notes yet. Choose + {LAYER_LABELS[layer]} next to a note, or drag a note here.</p>
                : <ol className="placed-notes">
                  {items.map((item, index) => {
                    const displayName = noteName(item.noteId)
                    const intensityId = 'intensity-' + layer + '-' + item.noteId
                    const layerId = 'layer-of-' + layer + '-' + item.noteId
                    return <li key={item.noteId} draggable className="placed-note"
                      onDragStart={event => handleDragStart(event, item.noteId, layer)}>
                      <div className="section-heading"><strong>{displayName}</strong>
                        {normalizedView && <span>{shares[index].pct}</span>}</div>
                      <div className="placed-note-fields">
                        <Field label="Intensity" id={intensityId}><select id={intensityId} value={item.intensity}
                          onChange={event => changeIntensity(layer, item.noteId, Number(event.target.value))}>
                          {[1, 2, 3, 4, 5].map(value =>
                            <option key={value} value={value}>{value} · {INTENSITY_LABELS[value - 1]}</option>)}
                        </select></Field>
                        <Field label="Layer" id={layerId}><select id={layerId} value={layer}
                          onChange={event => moveTo(layer, item.noteId, event.target.value)}>
                          {PYRAMID_LAYERS.map(value => <option key={value} value={value}>{LAYER_LABELS[value]}</option>)}
                        </select></Field>
                      </div>
                      <details>
                        <summary>Order or remove<span className="sr-only"> {displayName}</span></summary>
                        <div className="actions">
                          <Button variant="text" aria-disabled={index === 0}
                            onClick={() => index > 0 && moveWithin(layer, item.noteId, 'up')}>Move up</Button>
                          <Button variant="text" aria-disabled={index === items.length - 1}
                            onClick={() => index < items.length - 1 && moveWithin(layer, item.noteId, 'down')}>Move down</Button>
                          <Button variant="danger" onClick={() => removeNote(layer, item.noteId)}>Remove</Button>
                        </div>
                      </details>
                    </li>
                  })}
                </ol>}
            </section>
          })}
        </div>
        <p role="status" aria-live="polite" className="scent-status">{announcement}</p>
        {!validSpec.success && totalNotes > 0 && <p className="error" role="alert">{validSpec.error}</p>}

        <div className="fragnet-save">
          <Field label="Design name" id="fragnet-design-name">
            <input id="fragnet-design-name" type="text" maxLength={120} value={designName}
              onChange={event => setDesignName(event.target.value)} placeholder="Untitled Fragrance" />
          </Field>
          <Field label="Bottle style" id="fragnet-bottle-style">
            <input id="fragnet-bottle-style" type="text" list="fragnet-bottle-styles" maxLength={120}
              value={pyramid.bottleStyle} onChange={event => updateBottleStyle(event.target.value)}
              onBlur={normalizeBottleStyle} />
            <datalist id="fragnet-bottle-styles">
              {BOTTLE_STYLES.map(style => <option key={style} value={style} />)}
            </datalist>
          </Field>
          {user && <div className="actions">
            <Button onClick={saveNewDesign} disabled={saving}>{saving ? 'Saving…' : 'Save New'}</Button>
            <Button variant="quiet" onClick={updateSelectedDesign} disabled={saving || !selectedDesign}>{saving ? 'Working…' : 'Update Selected'}</Button>
          </div>}
        </div>
        {!user && <p>Your draft is kept on this device. <Link to="/login" state={{ from: '/perfume' }}>Sign in</Link> to save it and keep its revisions.</p>}
        {saveState.notice && <p role="status">{saveState.notice}</p>}
        {saveState.error && <ErrorState error={saveState.error} />}
      </section>

      <section aria-labelledby="note-list-title" className="stack note-picker">
        <h2 id="note-list-title">Find notes</h2>
        <Field label="Search notes" id="note-search">
          <input id="note-search" type="search" value={searchInput} placeholder="Search notes…"
            onChange={event => setSearchInput(event.target.value)} />
        </Field>
        <Field label="Family" id="note-family">
          <select id="note-family" value={family} onChange={event => { setFamily(event.target.value); setPage(1) }}>
            <option value="">All families</option>
            {families.map(item => <option key={item} value={item}>{item}</option>)}
            {family && !families.includes(family) && <option value={family}>{family}</option>}
          </select>
        </Field>

        {loading && !notes.length && <LoadingState>Loading archival notes…</LoadingState>}
        {error && <ErrorState error={error} onRetry={() => setReloadKey(value => value + 1)} />}
        {!loading && !error && notes.length === 0 && <EmptyState>No notes match these filters. Try another search or family.</EmptyState>}
        {!error && notes.length > 0 && <ul className="note-list" aria-busy={loading}>
          {notes.map(note => <li key={note.id} className="note-card" draggable
            onDragStart={event => handleDragStart(event, note.id)}>
            <div className="note-name">
              <h3>{note.name}</h3>
              <p className="muted"><span className="family-badge">{note.family}</span> · <span className="mono-note machine">{note.id}</span></p>
            </div>
            <div className="note-add">
              {PYRAMID_LAYERS.map(layer => <Button key={layer} variant="text" aria-label={'+ ' + LAYER_LABELS[layer]}
                aria-describedby={'note-name-' + note.id} onClick={() => addNote(note.id, layer)}>+ {LAYER_LABELS[layer]}</Button>)}
              <span id={'note-name-' + note.id} hidden>{note.name}</span>
            </div>
            {(note.description || note.source) && <details><summary>Source<span className="sr-only"> of {note.name}</span></summary>
              {note.description && <p>{note.description}</p>}
              {note.source && <SourceBadge source={note.source} />}</details>}
          </li>)}
        </ul>}
        <div className="section-heading">
          <Button variant="text" disabled={page <= 1 || loading}
            onClick={() => setPage(value => Math.max(1, value - 1))}>Previous</Button>
          <span className="muted" aria-live="polite">Page {page}{meta.hasTotal ? ' of ' + totalPages : ''} · {meta.total} notes</span>
          <Button variant="text" disabled={!hasNext || loading}
            onClick={() => setPage(value => value + 1)}>Next</Button>
        </div>
      </section>
    </div>

    {user && <section className="section-rule stack" aria-labelledby="saved-fragrances-title">
      <h2 id="saved-fragrances-title">Saved Fragrance Designs</h2>
      {designsState.unavailable && <div className="state" role="status">
        <p>Saved Fragrance Designs are not available on this server build yet (503 FEATURE_UNAVAILABLE). You can keep composing locally; your workspace draft is preserved across tabs and reloads.</p>
      </div>}
      {designsState.error && <ErrorState error={designsState.error} onRetry={() => setDesignsReload(value => value + 1)} />}
      {designsState.loading && <LoadingState>Loading saved designs…</LoadingState>}
      {!designsState.loading && !designsState.unavailable && !designsState.error && designsState.designs.length === 0 &&
        <EmptyState>No saved fragrance designs yet. Save the current pyramid to begin a revision history.</EmptyState>}
      {designsState.designs.length > 0 && <ul className="scent-rows">
        {designsState.designs.map(design => {
          const id = designId(design)
          const active = id === selectedDesignId
          return <li key={id} aria-current={active || undefined}>
            <div>
              <h3>{design.name || 'Untitled Fragrance'}</h3>
              <p className="muted">{active && 'Selected · '}Version {design.version ?? 'unknown'} · {PYRAMID_LAYERS.map(layer =>
                (design.spec?.[layer]?.length ?? 0) + ' ' + layer).join(', ')}{design.updatedAt && ' · updated ' + String(design.updatedAt).slice(0, 10)}</p>
            </div>
            <div className="actions">
              <Button variant="text" onClick={() => loadDesign(design)}>Load into Fragnet</Button>
              <Button variant="text" onClick={() => openRevisions(design)}>View Revisions</Button>
            </div>
          </li>
        })}
      </ul>}
    </section>}

    <Dialog open={revisionView.open} onClose={() => setRevisionView(previous => ({ ...previous, open: false }))}
      title={'Revisions · ' + (revisionView.designName || 'Fragrance')}>
      {revisionView.loading && <LoadingState>Loading revisions…</LoadingState>}
      {revisionView.error && <ErrorState error={revisionView.error} />}
      {!revisionView.loading && !revisionView.error && revisionView.revisions.length === 0 &&
        <EmptyState>No revisions recorded for this design.</EmptyState>}
      {revisionView.revisions.length > 0 && <ul className="scent-rows">
        {revisionView.revisions.map(revision => {
          const rid = String(revision.id ?? revision._id ?? '')
          return <li key={rid}>
            <div>
              <h3>Version {revision.version ?? 'unknown'}</h3>
              <p className="muted">{revision.snapshot?.name || revisionView.designName}
                {revision.createdAt && ' · ' + String(revision.createdAt).replace('T', ' ').slice(0, 16)}</p>
            </div>
            <Button variant="quiet" disabled={revisionView.pendingId === rid} onClick={() => restoreRevision(revision)}>
              {revisionView.pendingId === rid ? 'Restoring…' : 'Restore Revision'}
            </Button>
          </li>
        })}
      </ul>}
    </Dialog>
  </div>
}
