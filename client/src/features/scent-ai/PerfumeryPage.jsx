import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { api } from '../../services/apiClient.js'
import { useWorkspace } from '../../app/WorkspaceProvider.jsx'
import { Button, Dialog, ErrorState, LoadingState, PageShell, RoomHeader, SourceBadge } from '../../ui/index.jsx'
import { EMPTY_PYRAMID, PYRAMID_LAYERS, toFragranceSpec } from './fragranceUtils.js'
import FragnetPanel from './FragnetPanel.jsx'
import FragranceTwinPanel from './FragranceTwinPanel.jsx'
import ScentConstellationPanel from './ScentConstellationPanel.jsx'
import SignatureDnaPanel from './SignatureDnaPanel.jsx'
import './scent-ai.css'

const TABS = [
  { id: 'fragnet', label: 'Fragnet', hint: 'Build a note pyramid' },
  { id: 'twin', label: 'Fragrance Twin', hint: 'Catalog similarity' },
  { id: 'constellation', label: 'Scent Constellation', hint: 'Note co-occurrence' },
  { id: 'signature', label: 'Signature DNA', hint: 'Private preference profile' },
]

const LAYER_LABELS = { top: 'Top', heart: 'Heart', base: 'Base' }

function initialPyramid(draft) {
  if (!draft) return EMPTY_PYRAMID
  return {
    top: Array.isArray(draft.top) ? draft.top.map(item => ({ ...item })) : [],
    heart: Array.isArray(draft.heart) ? draft.heart.map(item => ({ ...item })) : [],
    base: Array.isArray(draft.base) ? draft.base.map(item => ({ ...item })) : [],
    bottleStyle: draft.bottleStyle || EMPTY_PYRAMID.bottleStyle,
    sources: Array.isArray(draft.sources) ? draft.sources.map(item => ({ ...item })) : [],
  }
}

function PerfumeLayer({ label, items }) {
  return (
    <div className="perfume-detail-layer">
      <h3>{label}</h3>
      {items === null || items === undefined
        ? <span className="layer-badge layer-badge-unknown">Unknown (null)</span>
        : items.length === 0
          ? <span className="muted-note">No notes listed</span>
          : <ul className="chip-list">{items.map(noteId => <li key={noteId} className="note-chip">{noteId}</li>)}</ul>}
    </div>
  )
}

function PerfumeDetailDialog({ perfumeId, onClose }) {
  const [state, setState] = useState({ loading: false, error: null, perfume: null })
  useEffect(() => {
    if (!perfumeId) {
      setState({ loading: false, error: null, perfume: null })
      return
    }
    const controller = new AbortController()
    setState({ loading: true, error: null, perfume: null })
    api('/perfumes/' + encodeURIComponent(perfumeId), { signal: controller.signal })
      .then(perfume => {
        if (!controller.signal.aborted) setState({ loading: false, error: null, perfume })
      })
      .catch(error => {
        if (!controller.signal.aborted) setState({ loading: false, error, perfume: null })
      })
    return () => controller.abort()
  }, [perfumeId])

  const perfume = state.perfume
  return <Dialog open={Boolean(perfumeId)} onClose={onClose}
    title={perfume ? perfume.name : 'Fragrance details'} className="perfume-detail-dialog">
    {state.loading && <LoadingState>Loading fragrance record…</LoadingState>}
    {state.error && <ErrorState error={state.error} />}
    {perfume && <div className="stack">
      <div>
        <p className="eyebrow">{perfume.house}</p>
        <h3>{perfume.name}</h3>
        {perfume.externalId && <p className="mono-note">Catalog ID: {perfume.externalId}</p>}
      </div>
      {perfume.source && <SourceBadge source={perfume.source} />}
      <div className="perfume-detail-layers">
        <PerfumeLayer label="Top notes" items={perfume.top} />
        <PerfumeLayer label="Heart notes" items={perfume.heart} />
        <PerfumeLayer label="Base notes" items={perfume.base} />
      </div>
      {perfume.description && <p>{perfume.description}</p>}
      <p className="small-note">Catalog metadata is shown as recorded in the archival source. Unknown layers are kept explicit as null rather than guessed.</p>
    </div>}
  </Dialog>
}

export default function PerfumeryPage() {
  const [searchParams, setSearchParams] = useSearchParams()
  const { fragranceDraft, setDraft, clearDraft } = useWorkspace()
  const [pyramid, setPyramid] = useState(() => initialPyramid(fragranceDraft))
  const tabRefs = useRef({})

  const requestedTab = searchParams.get('tab')
  const activeTab = TABS.some(item => item.id === requestedTab) ? requestedTab : 'fragnet'
  const perfumeId = searchParams.get('perfume')

  const specResult = useMemo(() => toFragranceSpec(pyramid), [pyramid])
  const totalNotes = pyramid.top.length + pyramid.heart.length + pyramid.base.length

  useEffect(() => {
    if (specResult.success) {
      if (JSON.stringify(fragranceDraft) !== JSON.stringify(specResult.data)) {
        setDraft('fragrance', specResult.data)
      }
    } else if (totalNotes === 0 && fragranceDraft !== null) {
      clearDraft('fragrance')
    }
  }, [specResult, totalNotes, fragranceDraft, setDraft, clearDraft])

  const activateTab = useCallback(nextTab => {
    setSearchParams(previous => {
      const next = new URLSearchParams(previous)
      if (nextTab === 'fragnet') next.delete('tab')
      else next.set('tab', nextTab)
      return next
    }, { replace: true })
  }, [setSearchParams])

  const openPerfume = useCallback(id => {
    if (!id) return
    setSearchParams(previous => {
      const next = new URLSearchParams(previous)
      next.set('perfume', id)
      return next
    })
  }, [setSearchParams])

  const closePerfume = useCallback(() => {
    setSearchParams(previous => {
      const next = new URLSearchParams(previous)
      next.delete('perfume')
      return next
    }, { replace: true })
  }, [setSearchParams])

  function handleTabKeyDown(event, index) {
    let targetIndex = null
    if (event.key === 'ArrowRight') targetIndex = (index + 1) % TABS.length
    else if (event.key === 'ArrowLeft') targetIndex = (index - 1 + TABS.length) % TABS.length
    else if (event.key === 'Home') targetIndex = 0
    else if (event.key === 'End') targetIndex = TABS.length - 1
    if (targetIndex === null) return
    event.preventDefault()
    const next = TABS[targetIndex]
    activateTab(next.id)
    tabRefs.current[next.id]?.focus()
  }

  function clearPyramid() {
    setPyramid(EMPTY_PYRAMID)
  }

  return <PageShell room="rose" className="scent-page">
    <RoomHeader title="Perfumery Laboratory"
      description="An archival fragrance organ for composing note pyramids, comparing catalog twins, tracing note co-occurrence, and shaping a private signature. Note records are attributed to the archival Scento catalog snapshot; every similarity is exploratory and not perfumery advice." />

    <div className="pyramid-summary" aria-label="Active fragrance pyramid summary">
      <div className="pyramid-summary-heading">
        <span className="eyebrow">Active pyramid</span>
        <strong>{totalNotes > 0 ? totalNotes + (totalNotes === 1 ? ' note' : ' notes') + ' · ' + pyramid.bottleStyle : 'No notes yet'}</strong>
      </div>
      <ul className="pyramid-summary-layers">
        {PYRAMID_LAYERS.map(layer => {
          const items = pyramid[layer]
          return <li key={layer} className="pyramid-summary-layer">
            <span className="layer-tag">{LAYER_LABELS[layer]}</span>
            <span className="pyramid-summary-notes">
              {items.length > 0 ? items.map(item => item.noteId).join(', ') : '—'}
            </span>
          </li>
        })}
      </ul>
      <div className="pyramid-summary-actions">
        <Button variant="quiet" className="small-button" onClick={() => activateTab('fragnet')}>Edit in Fragnet</Button>
        <Button variant="quiet" className="small-button" onClick={() => activateTab('twin')}>Compare in Twin</Button>
        <Button variant="quiet" className="small-button" onClick={() => activateTab('signature')}>Open Signature DNA</Button>
        {totalNotes > 0 && <Button variant="quiet" className="small-button" onClick={clearPyramid}>Clear pyramid</Button>}
      </div>
    </div>

    <div className="scent-tabs" role="tablist" aria-label="Perfumery modules">
      {TABS.map((item, index) => {
        const selected = activeTab === item.id
        return <button key={item.id} type="button" role="tab" id={'scent-tab-' + item.id}
          aria-selected={selected} aria-controls={'scent-panel-' + item.id}
          tabIndex={selected ? 0 : -1} ref={node => { tabRefs.current[item.id] = node }}
          className={'scent-tab' + (selected ? ' is-active' : '')}
          onClick={() => activateTab(item.id)} onKeyDown={event => handleTabKeyDown(event, index)}>
          <span>{item.label}</span>
          <small>{item.hint}</small>
        </button>
      })}
    </div>

    <section id={'scent-panel-' + activeTab} role="tabpanel" aria-labelledby={'scent-tab-' + activeTab}
      tabIndex={0} className="scent-tabpanel">
      {activeTab === 'fragnet' && <FragnetPanel pyramid={pyramid} onChange={setPyramid} validSpec={specResult} />}
      {activeTab === 'twin' && <FragranceTwinPanel pyramid={pyramid} validSpec={specResult} onOpenPerfume={openPerfume} onOpenFragnet={() => activateTab('fragnet')} />}
      {activeTab === 'constellation' && <ScentConstellationPanel />}
      {activeTab === 'signature' && <SignatureDnaPanel pyramid={pyramid} validSpec={specResult} />}
    </section>

    <PerfumeDetailDialog perfumeId={perfumeId} onClose={closePerfume} />
  </PageShell>
}
