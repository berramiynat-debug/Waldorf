import { useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { useWorkspace } from '../../app/WorkspaceProvider.jsx'
import { api } from '../../services/apiClient.js'
import { useApiResource } from '../../services/useApiResource.js'
import { Button, Dialog, EmptyState, ErrorState, Field, LoadingState, PageShell, Panel, RoomHeader } from '../../ui/index.jsx'
import { CollectionForm } from './components/CollectionForm.jsx'
import { DesignForm, summarizeSpec } from './components/DesignForm.jsx'
import { History } from './components/History.jsx'
import { LookForm } from './components/LookForm.jsx'

const kindNames = { fabric: 'Fabric', fragrance: 'Fragrance' }
const endpoint = { design: '/designs', look: '/looks', collection: '/collections' }

function Remote({ result, children }) {
  if (result.error) return <ErrorState error={result.error} onRetry={result.reload} />
  if (result.loading) return <LoadingState />
  return children
}

function WardrobeMark({ kind }) {
  return <svg aria-hidden="true" className="wardrobe-mark" viewBox="0 0 72 45" fill="none" stroke="currentColor" strokeWidth="2">
    {kind === 'fabric' ? <path d="M36 22v-4c0-3 5-3 5-7a5 5 0 0 0-10 0M36 22 8 37a2 2 0 0 0 1 4h54a2 2 0 0 0 1-4L36 22Z" /> :
      <><rect x="21" y="16" width="30" height="26" rx="6" /><path d="M29 16V6h14v10m-12 12h10m-10 5h10" /></>}
  </svg>
}

export default function Wardrobe() {
  const drafts = useWorkspace()
  const [params, setParams] = useSearchParams()
  const [panel, setPanel] = useState(() => params.get('draft') === 'fabric' && drafts.fabricDraft ?
    { action: 'create', entity: 'design', kind: 'fabric', useDraft: true } : null)
  const [confirm, setConfirm] = useState(false)
  const [filter, setFilter] = useState({ q: '', kind: '', sort: 'recent', favorite: false, date: '' })
  const [status, setStatus] = useState({})
  const designs = useApiResource('/designs?limit=100', { all: true })
  const looks = useApiResource('/looks?limit=100', { all: true })
  const collections = useApiResource('/collections?limit=100', { all: true })
  const library = useApiResource('/library')
  const revision = useApiResource(panel?.action === 'delete' && panel.entity === 'design' ?
    '/designs/' + panel.record.id + '/revisions?limit=100' : null, { all: true })
  const saved = designs.data ?? []
  const allLooks = looks.data ?? []
  const active = saved.filter(item => (!filter.kind || item.kind === filter.kind) && (!filter.favorite || item.favorite) &&
    (!filter.date || item.updatedAt.slice(0, 10) === filter.date) &&
    item.name.toLocaleLowerCase('tr').includes(filter.q.trim().toLocaleLowerCase('tr')))
  if (filter.sort === 'name') active.sort((a, b) => a.name.localeCompare(b.name, 'en'))
  if (filter.sort === 'oldest') active.sort((a, b) => a.createdAt.localeCompare(b.createdAt))
  const query = patch => setFilter(value => ({ ...value, ...patch }))

  function open(action, entity, record, kind, useDraft = false) {
    setStatus({}); setConfirm(false); setPanel({ action, entity, record, kind, useDraft })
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
    await api(path, { method: record ? 'PATCH' : 'POST', body })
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
    <RoomHeader title="The Wardrobe" description="Archive designs, pin revisions to looks and arrange your runway collection." />
    <div className="stack">
      {status.message && <p role="status">{status.message}</p>}
      {status.error && !panel && <ErrorState error={status.error} onRetry={() => { designs.reload(); setStatus({}) }} />}
      <Panel><div className="section-heading"><h2>Design archive</h2><div className="actions">
        <Button onClick={() => open('create', 'design', null, 'fabric')}>New fabric</Button>
        <Button onClick={() => open('create', 'design', null, 'fragrance')}>New fragrance</Button>
        {drafts.fabricDraft && <Button variant="quiet" onClick={() => open('create', 'design', null, 'fabric', true)}>Save fabric draft</Button>}
        {drafts.fragranceDraft && <Button variant="quiet" onClick={() => open('create', 'design', null, 'fragrance', true)}>Save fragrance draft</Button>}
      </div></div>
        <div className="cards">
          <Field label="Search designs" id="design-q"><input type="search" id="design-q" value={filter.q} onChange={e => query({ q: e.target.value })} /></Field>
          <Field label="Category" id="design-kind"><select id="design-kind" value={filter.kind} onChange={e => query({ kind: e.target.value })}>
            <option value="">All design categories</option><option value="fabric">Fabric</option><option value="fragrance">Fragrance</option>
          </select></Field>
          <Field label="Sort designs" id="design-sort"><select id="design-sort" value={filter.sort} onChange={e => query({ sort: e.target.value })}>
            <option value="recent">Recently updated</option><option value="oldest">Oldest created</option><option value="name">Name</option>
          </select></Field>
          <Field label="Updated on (UTC)" id="design-date"><input type="date" id="design-date" value={filter.date} onChange={e => query({ date: e.target.value })} /></Field>
        </div>
        <label className="actions"><input type="checkbox" checked={filter.favorite} onChange={e => query({ favorite: e.target.checked })} />Favorites only</label>
        <Remote result={designs}>
          {!active.length && <EmptyState>No designs match these filters.</EmptyState>}
          <div className="cards">{active.map(item => <article className="wardrobe-item stack" key={item.id}>
            <WardrobeMark kind={item.kind} /><h3>{item.name}</h3><p>{kindNames[item.kind]} · v{item.version} · {item.updatedAt.slice(0, 10)}</p>
            <p>{summarizeSpec(item.kind, item.spec)}</p>
            <div className="actions">
              <Button variant="quiet" onClick={() => open('edit', 'design', item, item.kind)}>Edit details</Button>
              <Link to={(item.kind === 'fabric' ? '/fabric' : '/perfume') + '?designId=' + item.id}>Open in studio</Link>
              {item.kind === 'fabric' && <Link to={'/runway?designId=' + item.id}>View fabric on Runway</Link>}
              <Button variant="quiet" disabled={status.pending} aria-pressed={item.favorite} onClick={() => toggleFavorite(item)}>Favorite</Button>
              <Button variant="quiet" onClick={() => open('history', 'design', item)}>Time Machine</Button>
              <Button variant="quiet" disabled={status.pending} onClick={() => downloadPassport(item)}>Design passport</Button>
              <Button variant="danger" onClick={() => open('delete', 'design', item)}>Delete design</Button>
            </div>
          </article>)}</div>
        </Remote>
      </Panel>
      <div className="columns">
        <Panel><div className="section-heading"><h2>Saved looks</h2><Button onClick={() => open('create', 'look')}>New look</Button></div>
          <Remote result={looks}>
            {!allLooks.length && <EmptyState>No looks yet.</EmptyState>}
            {allLooks.map(look => <article key={look.id} className="wardrobe-item stack"><h3>{look.name}</h3><div className="actions">
              <Button variant="quiet" onClick={() => open('edit', 'look', look)}>Edit look</Button>
              <Link to={'/runway?lookId=' + look.id} onClick={() => drafts.setActiveLook(look)}>View look on Runway</Link>
              <Button variant="danger" onClick={() => open('delete', 'look', look)}>Delete look</Button>
            </div></article>)}
          </Remote>
        </Panel>
        <Panel><div className="section-heading"><h2>Collections</h2><Button onClick={() => open('create', 'collection')}>New collection</Button></div>
          <Remote result={collections}>
            {!collections.data?.length && <EmptyState>No collections yet.</EmptyState>}
            {collections.data?.map(collection => <article key={collection.id} className="wardrobe-item stack"><h3>{collection.name}</h3>
              <p>{collection.lookIds.length} looks · {collection.slots.length} mannequin slots</p>
              <div className="actions">
                <Button variant="quiet" onClick={() => open('edit', 'collection', collection)}>Edit collection</Button>
                <Link to={'/runway?collectionId=' + collection.id}>Open on Runway</Link>
                <Button variant="danger" onClick={() => open('delete', 'collection', collection)}>Delete collection</Button>
              </div>
            </article>)}
          </Remote>
        </Panel>
      </div>
    </div>
    {panel?.action === 'history' && <History design={panel.record} onClose={close} onChange={() => refreshed('design', 'Revision restored.')} />}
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
