import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { api } from '../../services/apiClient.js'
import { useWorkspace } from '../../app/WorkspaceProvider.jsx'
import { Button, Dialog, ErrorState, LoadingState, PageShell, RoomHeader, SourceBadge } from '../../ui/index.jsx'
import { EMPTY_PYRAMID, PYRAMID_LAYERS, noteLabel, toFragranceSpec } from './fragranceUtils.js'
import FragnetPanel from './FragnetPanel.jsx'
import FragranceTwinPanel from './FragranceTwinPanel.jsx'
import ScentConstellationPanel from './ScentConstellationPanel.jsx'
import SignatureDnaPanel from './SignatureDnaPanel.jsx'
import './scent-ai.css'

const TABS = [
  { id: 'fragnet', label: 'Fragnet' },
  { id: 'twin', label: 'Fragrance Twin' },
  { id: 'constellation', label: 'Scent Constellation' },
  { id: 'signature', label: 'Signature DNA' },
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
  return <div>
    <dt>{label}</dt>
    <dd>{items === null || items === undefined ? <span className="layer-badge-unknown">Unknown in the catalog</span>
      : items.length ? items.map(item => noteLabel(item?.name ?? item?.noteId ?? item?.id ?? item)).join(', ') : 'No notes listed'}</dd>
  </div>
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
      <p>{perfume.house}{perfume.externalId && <> · <span className="machine">{perfume.externalId}</span></>}</p>
      <dl className="scent-facts">
        <PerfumeLayer label="Top notes" items={perfume.top} />
        <PerfumeLayer label="Heart notes" items={perfume.heart} />
        <PerfumeLayer label="Base notes" items={perfume.base} />
      </dl>
      {perfume.description && <p>{perfume.description}</p>}
      {perfume.source && <SourceBadge source={perfume.source} />}
      <p className="muted">Shown as recorded in the archive. A layer that the archive does not record stays unknown.</p>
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

  return <PageShell room="bordeaux" className="scent-page">
    <RoomHeader title="Fragrance Studio"
      description="Compose a fragrance from top, heart and base notes, and compare it with the archived Scento catalog. Every similarity is exploratory and is not perfumery advice." />

    <div role="tablist" aria-label="Perfumery modules">
      {TABS.map((item, index) => {
        const selected = activeTab === item.id
        return <button key={item.id} type="button" role="tab" id={'scent-tab-' + item.id}
          aria-selected={selected} aria-controls={'scent-panel-' + item.id}
          tabIndex={selected ? 0 : -1} ref={node => { tabRefs.current[item.id] = node }}
          onClick={() => activateTab(item.id)} onKeyDown={event => handleTabKeyDown(event, index)}>{item.label}</button>
      })}
    </div>

    <div className="pyramid-summary" role="group" aria-label="Active fragrance pyramid summary">
      <p><strong>{totalNotes > 0 ? totalNotes + (totalNotes === 1 ? ' note' : ' notes') : 'No notes yet'}</strong>
        {totalNotes > 0 && <> · {pyramid.bottleStyle}</>}
        {activeTab !== 'fragnet' && PYRAMID_LAYERS.filter(layer => pyramid[layer].length).map(layer =>
          <span key={layer}> · {LAYER_LABELS[layer]}: {pyramid[layer].map(item => noteLabel(item.noteId)).join(', ')}</span>)}</p>
      {totalNotes > 0 && <Button variant="text" onClick={clearPyramid}>Clear pyramid</Button>}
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
