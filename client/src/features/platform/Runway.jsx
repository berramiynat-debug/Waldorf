import { useEffect, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { api } from '../../services/apiClient.js'
import { useApiResource } from '../../services/useApiResource.js'
import { Button, EmptyState, ErrorState, Field, LoadingState, PageShell, Panel, RoomHeader, SourceBadge } from '../../ui/index.jsx'
import { summarizeSpec } from './components/DesignForm.jsx'
import { Mannequin } from './components/Mannequin.jsx'

async function packet(lookId, signal) {
  const look = await api('/looks/' + lookId, { signal })
  const [fabric, fragrance, products] = await Promise.all([
    api('/revisions/' + look.fabricRevisionId, { signal }),
    look.fragranceRevisionId ? api('/revisions/' + look.fragranceRevisionId, { signal }) : null,
    Promise.all(look.productRefs.map(async id => {
      try { return await api('/products/' + id, { signal }) }
      catch (error) { if (error.status !== 404) throw error; return { id } }
    })),
  ])
  return { name: look.name, look, fabric, fragrance, products }
}
function usePackets(slots) {
  const identity = slots.map(item => item.slot + ':' + item.lookId).join(',')
  const [attempt, retry] = useState(0)
  const [result, setResult] = useState({})
  useEffect(() => {
    if (!identity) return
    const controller = new AbortController()
    Promise.all(identity.split(',').map(part => packet(part.split(':')[1], controller.signal))).then(entries => {
      if (!controller.signal.aborted) setResult({ identity, attempt, entries })
    }).catch(error => {
      if (!controller.signal.aborted) setResult({ identity, attempt, error })
    })
    return () => controller.abort()
  }, [identity, attempt])
  const current = result.identity === identity && result.attempt === attempt ? result : {}
  return { ...current, loading: Boolean(identity && !current.entries && !current.error), retry: () => retry(value => value + 1) }
}

export default function Runway() {
  const [query, navigate] = useSearchParams()
  const collectionId = query.get('collectionId')
  const lookId = query.get('lookId')
  const collections = useApiResource('/collections?limit=100', { all: true })
  const looks = useApiResource('/looks?limit=100', { all: true })
  const collection = useApiResource(collectionId ? '/collections/' + encodeURIComponent(collectionId) : null)
  const [carousel, setCarousel] = useState({ key: '', index: null })
  const [camera, setCamera] = useState('portrait')
  const [override, setOverride] = useState('')
  const [curtain, setCurtain] = useState('closed')
  const [exporting, setExport] = useState({})
  const index = carousel.key === collectionId ? carousel.index : null
  const ids = collection.data?.lookIds ?? []
  const slots = collectionId ? (index === null ? collection.data?.slots ?? [] :
    ids[index] ? [{ slot: 0, lookId: ids[index], light: 'day' }] : []) :
    lookId ? [{ slot: 0, lookId, light: 'day' }] : []
  const loaded = usePackets(slots)
  useEffect(() => {
    if (curtain !== 'opening') return
    const timer = setTimeout(() => setCurtain('open'), 900)
    return () => clearTimeout(timer)
  }, [curtain])

  async function download(title, entries) {
    setExport({ pending: true })
    try {
      const { downloadWaldorfPdf } = await import('../../ui/pdf.js')
      const withMatches = await Promise.all(entries.map(async entry => {
        const market = entry.products.find(product => product.market)?.market
        if (!market) return entry
        const result = await api('/matches/material', { method: 'POST', body: { spec: entry.fabric.snapshot.spec, market, filters: {} } })
          .catch(() => null)
        return { ...entry, matches: result ? [...result.matches, ...result.lowCoverage] : [] }
      }))
      await downloadWaldorfPdf(title, withMatches)
      setExport({})
    } catch (error) { setExport({ error }) }
  }

  return <PageShell><RoomHeader title="The Runway" description="Showcase the saved fabric and fragrance revisions pinned to your looks." />
    <div className="stack">
      <Panel>
        <div className="columns">
          <Field label="Saved collection" id="runway-collection"><select id="runway-collection" value={collectionId ?? ''}
            onChange={event => navigate(event.target.value ? { collectionId: event.target.value } : {})}>
            <option value="">Choose a collection</option>{collections.data?.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
          </select></Field>
          <Field label="Individual look" id="runway-look"><select id="runway-look" value={lookId ?? ''}
            onChange={event => navigate(event.target.value ? { lookId: event.target.value } : {})}>
            <option value="">Choose a look</option>{looks.data?.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
          </select></Field>
        </div>
        {[collections, looks, collection].map((result, i) => result.error &&
          <ErrorState key={i} error={result.error} onRetry={result.reload} />)}
        {collection.data && <div className="actions">
          <Button variant="quiet" aria-pressed={index === null} onClick={() => setCarousel({ key: collectionId, index: null })}>Show slots</Button>
          <Button variant="quiet" disabled={!ids.length} onClick={() => setCarousel({
            key: collectionId, index: index === null ? ids.length - 1 : (index + ids.length - 1) % ids.length,
          })}>Previous look</Button>
          <Button variant="quiet" disabled={!ids.length} onClick={() => setCarousel({
            key: collectionId, index: index === null ? 0 : (index + 1) % ids.length,
          })}>Next look</Button>
          {index !== null && <p role="status">Look {index + 1} of {ids.length}</p>}
        </div>}
        <div className="columns">
          <Field label="Camera preset" id="stage-camera"><select id="stage-camera" value={camera} onChange={e => setCamera(e.target.value)}>
            <option value="wide">Wide</option><option value="portrait">Portrait</option><option value="detail">Detail</option>
          </select></Field>
          <Field label="Lighting override" id="stage-light"><select id="stage-light" value={override} onChange={e => setOverride(e.target.value)}>
            <option value="">Saved lighting</option><option value="day">Day</option><option value="evening">Evening</option>
          </select></Field>
        </div>
      </Panel>
      {collection.loading || loaded.loading ? <LoadingState>Loading pinned revisions…</LoadingState> : null}
      {loaded.error && <ErrorState error={loaded.error} onRetry={loaded.retry} />}
      {!slots.length && !collection.loading && !collection.error && <EmptyState>
        <p>{collectionId ? 'This collection has no mannequin slots. Choose Next look to browse its run order.' : 'Select a saved look or collection.'}</p>
        <Link to="/wardrobe">Manage wardrobe</Link>
      </EmptyState>}
      {!!loaded.entries?.length && <>
        {curtain !== 'open' && <Panel className={'curtain curtain-' + curtain}>
          <h2>Runway curtain</h2>
          <div className="actions">
            <Button onClick={() => setCurtain(matchMedia('(prefers-reduced-motion: reduce)').matches ? 'open' : 'opening')}
              disabled={curtain === 'opening'}>Reveal runway</Button>
            <Button variant="quiet" onClick={() => setCurtain('open')}>Skip curtain</Button>
          </div>
        </Panel>}
        {curtain === 'open' && <>
          <div className="actions"><Button variant="quiet" disabled={exporting.pending}
            onClick={() => download('Waldorf Lookbook', loaded.entries)}>Download lookbook</Button></div>
          <div className="cards">{loaded.entries.map((entry, i) => <Panel key={slots[i].slot}>
            <h2>{entry.name}</h2>
            <Mannequin key={entry.look.id} spec={entry.fabric.snapshot.spec} modelId={entry.look.modelId}
              lighting={override || slots[i].light} camera={camera} />
            <p>Fabric revision {entry.fabric.version} · {summarizeSpec('fabric', entry.fabric.snapshot.spec)}</p>
            {entry.fragrance && <p>Fragrance revision {entry.fragrance.version} · {summarizeSpec('fragrance', entry.fragrance.snapshot.spec)}</p>}
            {entry.products.map(product => product.url ?
              <p key={product.id}><a href={product.url} target="_blank" rel="noreferrer">{product.name}</a> <SourceBadge source={product.source} /></p> :
              <p key={product.id}>A linked product is no longer available.</p>)}
            <Button variant="quiet" disabled={exporting.pending} onClick={() => download('Digital Passport', [entry])}>Download passport</Button>
          </Panel>)}</div>
        </>}
      </>}
      {exporting.error && <ErrorState error={exporting.error} />}
    </div>
  </PageShell>
}
