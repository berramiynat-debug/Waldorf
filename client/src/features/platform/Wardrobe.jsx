import { useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { useWorkspace } from '../../app/WorkspaceProvider.jsx'
import { api } from '../../services/apiClient.js'
import { useApiResource } from '../../services/useApiResource.js'
import { Button, Dialog, EmptyState, ErrorState, Field, LoadingState, PageShell, Segmented } from '../../ui/index.jsx'
import { ClothCanvas } from '../material/ClothCanvas.jsx'
import { CollectionForm } from './components/CollectionForm.jsx'
import { DesignForm, summarizeSpec } from './components/DesignForm.jsx'
import { Hanging, swing } from './components/Hanging.jsx'
import { History } from './components/History.jsx'
import { LookForm } from './components/LookForm.jsx'
import { Revisions } from './components/Revisions.jsx'
import './platform.css'

const kindNames = { fabric: 'Fabric', fragrance: 'Fragrance' }
const endpoint = { design: '/designs', look: '/looks', collection: '/collections' }

function Remote({ result, children }) {
  if (result.error) return <ErrorState error={result.error} onRetry={result.reload} />
  if (result.loading) return <LoadingState />
  return children
}

function DesignPanel({ design, disabled, open, toggleFavorite, downloadPassport }) {
  const { kind, spec } = design
  return <article className="wardrobe-panel stack">
    <div><h2>{design.name}</h2>
      <p className="muted">{kindNames[kind]} · v{design.version} · {design.updatedAt.slice(0, 10)}</p></div>
    <p>{summarizeSpec(kind, spec)}{kind === 'fabric' && '. ' + spec.structure.charAt(0).toUpperCase() + spec.structure.slice(1) +
      (spec.targetGsm === null ? '' : ', ' + spec.targetGsm + ' g/m² target')}</p>
    <div className="wardrobe-open">
      <Link className="button button-primary" to={(kind === 'fabric' ? '/fabric' : '/perfume') + '?designId=' + design.id}>Open in studio</Link>
      {kind === 'fabric' && <Link className="button button-quiet" to={'/runway?designId=' + design.id}>View fabric on Runway</Link>}
    </div>
    <Revisions key={design.id + ':' + design.version} design={design} disabled={disabled}
      onOpen={revisionId => open('history', 'design', design, undefined, false, revisionId)} />
    <div className="actions">
      <Button variant="text" onClick={() => open('edit', 'design', design, kind)}>Edit details</Button>
      <Button variant="text" className="favorite" disabled={disabled} aria-pressed={design.favorite} onClick={() => toggleFavorite(design)}>Favorite</Button>
      <Button variant="text" disabled={disabled} onClick={() => downloadPassport(design)}>Design passport</Button>
      <Button variant="danger" onClick={() => open('delete', 'design', design)}>Delete design</Button>
    </div>
  </article>
}

export default function Wardrobe() {
  const drafts = useWorkspace()
  const [params, setParams] = useSearchParams()
  const [panel, setPanel] = useState(() => params.get('draft') === 'fabric' && drafts.fabricDraft ?
    { action: 'create', entity: 'design', kind: 'fabric', useDraft: true } : null)
  const [confirm, setConfirm] = useState(false)
  const [filter, setFilter] = useState({ q: '', kind: '', sort: 'recent', favorite: false, date: '' })
  const [status, setStatus] = useState({})
  const [chosen, choose] = useState(null)
  const designs = useApiResource('/designs?limit=100', { all: true })
  const looks = useApiResource('/looks?limit=100', { all: true })
  const collections = useApiResource('/collections?limit=100', { all: true })
  const library = useApiResource('/library')
  const revision = useApiResource(panel?.action === 'delete' && panel.entity === 'design' ?
    '/designs/' + panel.record.id + '/revisions?limit=100' : null, { all: true })
  // The last list stays on screen while it refreshes, so the selection and the focus do not jump.
  const [kept, keep] = useState(null)
  if (designs.data && designs.data !== kept) keep(designs.data)
  const saved = designs.data ?? kept ?? []
  const allLooks = looks.data ?? []
  const active = saved.filter(item => (!filter.kind || item.kind === filter.kind) && (!filter.favorite || item.favorite) &&
    (!filter.date || item.updatedAt.slice(0, 10) === filter.date) &&
    item.name.toLocaleLowerCase('tr').includes(filter.q.trim().toLocaleLowerCase('tr')))
  if (filter.sort === 'name') active.sort((a, b) => a.name.localeCompare(b.name, 'en'))
  if (filter.sort === 'oldest') active.sort((a, b) => a.createdAt.localeCompare(b.createdAt))
  const selected = active.find(item => item.id === chosen) ?? active[0]
  const pinned = id => saved.find(item => item.revisionId === id)
  const query = patch => setFilter(value => ({ ...value, ...patch }))

  function open(action, entity, record, kind, useDraft = false, revisionId) {
    setStatus({}); setConfirm(false); setPanel({ action, entity, record, kind, useDraft, revisionId })
  }
  function close() {
    setPanel(null)
    setConfirm(false)
    if (params.has('draft')) {
      const remaining = new URLSearchParams(params)
      remaining.delete('draft')
      setParams(remaining, { replace: true })
    }
  }
  function refreshed(entity, message) {
    const refresh = { design: designs.reload, look: looks.reload, collection: collections.reload }
    refresh[entity]()
    close()
    setStatus({ message })
  }
  async function save(values) {
    const { entity, record, kind } = panel
    const path = endpoint[entity] + (record ? '/' + record.id : '')
    const body = entity === 'design' ? (record ? { ...values, expectedVersion: record.version } : { ...values, kind }) : values
    const result = await api(path, { method: record ? 'PATCH' : 'POST', body })
    if (entity === 'design') choose(result.id)
    refreshed(entity, record ? 'Changes saved.' : 'Saved.')
  }
  async function toggleFavorite(design) {
    setStatus({ pending: true })
    try {
      await api('/designs/' + design.id, { method: 'PATCH', body: { favorite: !design.favorite, expectedVersion: design.version } })
      refreshed('design', design.favorite ? 'Removed from favorites.' : 'Added to favorites.')
    } catch (error) { setStatus({ error }) }
  }
  async function downloadPassport(design) {
    setStatus({ pending: true })
    try {
      const rev = await api('/revisions/' + design.revisionId)
      const { downloadWaldorfPdf } = await import('../../ui/pdf.js')
      await downloadWaldorfPdf('Digital Passport', [{ name: design.name, [design.kind]: rev }])
      setStatus({ message: 'Passport exported.' })
    } catch (error) { setStatus({ error }) }
  }
  async function remove() {
    const { entity, record } = panel
    setStatus({ pending: true })
    const version = entity === 'design' ? '?expectedVersion=' + record.version : ''
    try {
      await api(endpoint[entity] + '/' + record.id + version, { method: 'DELETE' })
      refreshed(entity, 'Removed.')
    } catch (error) { setStatus({ error }) }
  }

  const linked = revision.data ? allLooks.filter(look => revision.data.some(rev =>
    rev.id === look.fabricRevisionId || rev.id === look.fragranceRevisionId)) : []
  const draft = panel?.useDraft ? (panel.kind === 'fabric' ? drafts.fabricDraft : drafts.fragranceDraft) : null

  return <PageShell room="bordeaux">
    <header className="wardrobe-head">
      <div><h1>The Wardrobe</h1>
        <p className="muted">Archive designs, pin revisions to looks and arrange your runway collection.</p></div>
      <div className="actions">
        <Button onClick={() => open('create', 'design', null, 'fabric')}>New fabric</Button>
        <Button variant="quiet" onClick={() => open('create', 'design', null, 'fragrance')}>New fragrance</Button>
      </div>
    </header>
    {(drafts.fabricDraft || drafts.fragranceDraft) && <div className="wardrobe-drafts actions">
      <p>You have an unsaved draft.</p>
      {drafts.fabricDraft && <Button variant="text" onClick={() => open('create', 'design', null, 'fabric', true)}>Save fabric draft</Button>}
      {drafts.fragranceDraft && <Button variant="text" onClick={() => open('create', 'design', null, 'fragrance', true)}>Save fragrance draft</Button>}
    </div>}
    <div className="wardrobe-status">
      {status.message && <p role="status">{status.message}</p>}
      {status.error && !panel && <ErrorState error={status.error} onRetry={() => { designs.reload(); setStatus({}) }} />}
    </div>
    <section aria-label="Design archive">
      <div className="wardrobe-filters">
        <Segmented label="Category" value={filter.kind} onChange={kind => query({ kind })}
          options={[{ value: '', label: 'All' }, { value: 'fabric', label: 'Fabrics' }, { value: 'fragrance', label: 'Fragrances' }]} />
        <label className="actions"><input type="checkbox" checked={filter.favorite} onChange={e => query({ favorite: e.target.checked })} />Favorites only</label>
        <Field label="Search designs" id="design-q"><input type="search" id="design-q" value={filter.q} onChange={e => query({ q: e.target.value })} /></Field>
        <Field label="Sort designs" id="design-sort"><select id="design-sort" value={filter.sort} onChange={e => query({ sort: e.target.value })}>
          <option value="recent">Recently updated</option><option value="oldest">Oldest created</option><option value="name">Name</option>
        </select></Field>
        <Field label="Updated on (UTC)" id="design-date"><input type="date" id="design-date" value={filter.date} onChange={e => query({ date: e.target.value })} /></Field>
      </div>
      {designs.error && <ErrorState error={designs.error} onRetry={designs.reload} />}
      {designs.loading && !kept && <LoadingState>Loading your designs…</LoadingState>}
      {(designs.data || kept) && <div className="wardrobe-split">
        {!active.length && <EmptyState>{saved.length ? 'No designs match these filters. Clear the search or choose All.' :
          'Nothing hangs here yet. Choose New fabric or New fragrance to save your first design.'}</EmptyState>}
        {selected && <>
          <div role="radiogroup" aria-label="Saved designs" className="rail">{active.map(item => <label key={item.id} className="rail-item" onPointerEnter={swing}>
            <input type="radio" name="wardrobe-design" className="sr-only" checked={item === selected} onChange={() => choose(item.id)} />
            <Hanging kind={item.kind} spec={item.spec} />
            <span className="rail-text"><span className="rail-name">{item.name}</span>
              <span>{kindNames[item.kind]}, revision {item.version}{item.favorite && ', favorite'}</span>
              <span>{summarizeSpec(item.kind, item.spec)}</span></span>
          </label>)}</div>
          <DesignPanel design={selected} disabled={Boolean(status.pending || designs.loading)}
            {...{ open, toggleFavorite, downloadPassport }} />
        </>}
      </div>}
    </section>
    <section className="section-rule stack">
      <div className="section-heading"><h2>Saved looks</h2><Button variant="text" onClick={() => open('create', 'look')}>New look</Button></div>
      <Remote result={looks}>
        {!allLooks.length && <EmptyState>No looks yet. Choose New look to pin a fabric and a fragrance together.</EmptyState>}
        <div>{allLooks.map(look => {
          const fabric = pinned(look.fabricRevisionId)
          const scent = pinned(look.fragranceRevisionId)
          return <article key={look.id} className="wardrobe-row">
            {fabric ? <ClothCanvas spec={fabric.spec} width={64} height={88} repeat={64} thread={4} className="cloth-swatch" /> : <span />}
            <div><h3>{look.name}</h3>
              <p className="muted">{fabric ? fabric.name + ', revision ' + fabric.version : 'An earlier fabric revision'}
                {look.fragranceRevisionId && (scent ? ', with ' + scent.name + ', revision ' + scent.version : ', with an earlier fragrance revision')}</p></div>
            <div className="actions">
              <Link to={'/runway?lookId=' + look.id} onClick={() => drafts.setActiveLook(look)}>View look on Runway</Link>
              <Button variant="text" onClick={() => open('edit', 'look', look)}>Edit look</Button>
              <Button variant="danger" onClick={() => open('delete', 'look', look)}>Delete look</Button>
            </div></article>
        })}</div>
      </Remote>
    </section>
    <section className="section-rule stack">
      <div className="section-heading"><h2>Collections</h2><Button variant="text" onClick={() => open('create', 'collection')}>New collection</Button></div>
      <Remote result={collections}>
        {!collections.data?.length && <EmptyState>No collections yet. Choose New collection to set a run order for your looks.</EmptyState>}
        <div>{collections.data?.map(collection => <article key={collection.id} className="wardrobe-row wardrobe-row-plain">
          <div><h3>{collection.name}</h3>
            <p className="muted">{collection.lookIds.length} looks · {collection.slots.length} mannequin slots</p></div>
          <div className="actions">
            <Link to={'/runway?collectionId=' + collection.id}>Open on Runway</Link>
            <Button variant="text" onClick={() => open('edit', 'collection', collection)}>Edit collection</Button>
            <Button variant="danger" onClick={() => open('delete', 'collection', collection)}>Delete collection</Button>
          </div>
        </article>)}</div>
      </Remote>
    </section>
    {panel?.action === 'history' && <History design={panel.record} revisionId={panel.revisionId} onClose={close} onChange={() => refreshed('design', 'Revision restored.')} />}
    {panel && panel.action !== 'history' && <Dialog open title={panel.action === 'delete' ? 'Confirm removal' :
      (panel.record ? 'Edit ' : 'New ') + (panel.kind ? panel.kind + ' design' : panel.entity)} onClose={close}>
      {panel.action === 'delete' ? <div className="stack">
        <p>Remove “{panel.record.name}” from the wardrobe?</p>
        {panel.entity === 'design' && <><Remote result={revision}><Remote result={looks}>
          <p>{linked.length ? 'Pinned looks keep their revisions: ' + linked.map(item => item.name).join(', ') :
            'No saved look pins a revision of this design.'}</p>
        </Remote></Remote></>}
        <label className="actions"><input type="checkbox" checked={confirm} onChange={e => setConfirm(e.target.checked)} />Confirm removal</label>
        {status.error && <ErrorState error={status.error} />}
        <Button variant="danger" disabled={!confirm || status.pending || (panel.entity === 'design' &&
          (revision.loading || looks.loading || Boolean(revision.error || looks.error)))} onClick={remove}>Remove {panel.entity}</Button>
      </div> : panel.entity === 'design' ?
        <Remote result={library}><DesignForm design={panel.record} kind={panel.kind} fibers={library.data?.fibers ?? []}
          draft={draft} onSave={save} /></Remote> : panel.entity === 'look' ?
          <Remote result={designs}><LookForm look={panel.record} designs={saved} onSave={save} /></Remote> :
          <Remote result={looks}><CollectionForm collection={panel.record} looks={allLooks} onSave={save} /></Remote>}
    </Dialog>}
  </PageShell>
}
