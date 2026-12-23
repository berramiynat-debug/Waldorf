import { Fragment, useId, useState } from 'react'
import { TechnicalSampleQuery } from '@waldorf/contracts'
import { useApiResource, useDebouncedPath } from '../../services/useApiResource.js'
import { Button, EmptyState, ErrorState, Field, LoadingState, PageShell, Segmented, SourceBadge } from '../../ui/index.jsx'
import { ClothCanvas } from '../material/ClothCanvas.jsx'
import { fiberCloth, fiberLook } from '../material/fiberCloth.js'
import { PATTERNS } from '../material/pattern.js'
import { knitRepeat, wovenRepeat } from '../material/weave.js'
import { describeGaps } from './samples.js'
import './discovery.css'

const search = value => value.toLowerCase().normalize('NFKD').replace(/\p{M}/gu, '').replaceAll('ı', 'i').trim()
function Source({ source }) {
  return <><SourceBadge source={source} />{' '}
    {source.url && <a href={source.url} target="_blank" rel="noreferrer">Source record</a>}</>
}

// Reference cloths for the structures the renderer can draw. Any other structure is listed by name only.
const weaves = { plain: wovenRepeat('plain', 2, 2), twill: wovenRepeat('twill', 4, 4, 1), satin: wovenRepeat('satin', 5, 5, 2), knit: knitRepeat('jersey') }
const threads = { warpColor: '#354C41', weftColor: '#A1AD98' }
const solid = { kind: 'solid', colors: ['#A1AD98'], scale: 1, angleDeg: 0, repeat: 1 }
const structureCloth = id => weaves[id] && { structure: id, weave: { ...weaves[id], ...threads }, pattern: solid }
const motifCloth = id => PATTERNS.includes(id) && { structure: 'plain', weave: { ...weaves.plain, ...threads },
  pattern: { ...solid, kind: id, colors: ['#354C41', '#A1AD98'], repeat: 2 } }

function References({ title, items, cloth }) {
  return <section className="stack"><h2>{title}</h2>
    <ul className="reference-list">{items.map(item => <li key={item.id}>
      {cloth(item.id) && <ClothCanvas spec={cloth(item.id)} width={88} height={88} repeat={88} thread={5} pinked className="cloth-swatch" />}
      <span>{item.name}</span></li>)}</ul>
  </section>
}

function FiberSwatches({ fibers }) {
  const id = useId()
  const [open, setOpen] = useState(null)
  return <ul className="fiber-swatches">{fibers.map(fiber => {
    const expanded = open === fiber.id
    return <Fragment key={fiber.id}>
      <li>
        <button type="button" aria-expanded={expanded} aria-controls={expanded ? id : undefined}
          aria-label={fiber.name + ': other names and source'} onClick={() => setOpen(expanded ? null : fiber.id)}>
          <ClothCanvas spec={fiberCloth(fiber.id)} width={180} height={220} repeat={160} thread={fiberLook(fiber.id).thread} pinked className="cloth-swatch" />
        </button>
        <h3>{fiber.name}</h3>
        <p className="muted">{fiber.synonyms[0] ?? fiber.type}</p>
      </li>
      {expanded && <li id={id} className="fiber-detail">
        <h4>{fiber.name}</h4>
        <dl><dt>Category</dt><dd>{fiber.type}</dd><dt>Also called</dt><dd>{fiber.synonyms.join(', ') || 'No other names recorded'}</dd></dl>
        {fiber.sources.map(source => <p key={source.externalId}><Source source={source} /></p>)}
      </li>}
    </Fragment>
  })}</ul>
}

function TechnicalSamples({ fibers }) {
  const id = useId()
  const [filters, setFilters] = useState({ construction: '', fiberId: '', minGsm: '', maxGsm: '' })
  const [page, setPage] = useState(1)
  const change = event => {
    const { name, value } = event.target
    setFilters(current => ({ ...current, [name]: value }))
    setPage(1)
  }
  const params = Object.fromEntries(Object.entries(filters).filter(([, value]) => value !== ''))
  const valid = TechnicalSampleQuery.safeParse({ ...params, page }).success
  const path = valid ? '/library/technical-samples?' + new URLSearchParams({ ...params, page }) : null
  const request = useDebouncedPath(path)
  const result = useApiResource(request)
  const source = result.meta?.source
  const pending = valid && (result.loading || path !== request)
  return <section className="section-rule stack">
    <h2>Measured knitting samples</h2>
    <div className="filter-row">
      <Field label="Knitting construction" id={id + 'construction'}>
        <select id={id + 'construction'} name="construction" value={filters.construction} onChange={change}>
          <option value="">All constructions</option>
          {['single-jersey', 'ls-j', 'rib', 'fleece-terry', 'mesh', 'pique', 'interlock', 'other']
            .map(kind => <option key={kind} value={kind}>{kind.replaceAll('-', ' ')}</option>)}
        </select>
      </Field>
      <Field label="Measured sample fiber" id={id + 'fiber'}>
        <select id={id + 'fiber'} name="fiberId" value={filters.fiberId} onChange={change}>
          <option value="">Any fiber</option>{fibers.map(fiber => <option key={fiber.id} value={fiber.id}>{fiber.name}</option>)}
        </select>
      </Field>
      <Field label="Minimum mass (g/m²)" id={id + 'min'}><input id={id + 'min'} name="minGsm"
        type="number" min="0.01" step="any" value={filters.minGsm} onChange={change} /></Field>
      <Field label="Maximum mass (g/m²)" id={id + 'max'}><input id={id + 'max'} name="maxGsm"
        type="number" min="0.01" step="any" value={filters.maxGsm} onChange={change} /></Field>
    </div>
    {!valid && <p role="alert">Enter positive mass bounds with minimum at or below maximum.</p>}
    {pending && <LoadingState />}
    {valid && !pending && (result.error ? <ErrorState error={result.error} onRetry={result.reload} /> : <>
      {source && <p>{source.author} · <a href={source.url} target="_blank" rel="noreferrer">{source.title}</a> ·
        {' v' + source.version} · <a href={source.licenseUrl} target="_blank" rel="noreferrer">{source.license}</a></p>}
      {!result.data?.length ? <EmptyState>No measured samples match these filters.</EmptyState> : <div className="table-scroll">
        <table><caption>Measured knitting records</caption><thead><tr>
          <th scope="col">Construction</th><th scope="col">Mass (g/m²)</th><th scope="col">Reported fibers</th>
          <th scope="col">Verified composition</th><th scope="col">Sample ID</th>
        </tr></thead><tbody>{result.data.map(sample => <tr key={sample.id}>
          <th scope="row">{sample.constructionLabel}</th><td>{sample.gsm ?? 'Unreported'}</td>
          <td>{sample.fiberIds.join(', ') || 'Unreported'}</td>
          <td>{sample.compositionPercentages?.map(item => item.pct + '% ' + item.fiberId).join(', ') ?? 'Unreported'}</td>
          <td><details><summary>Record ID</summary><code>{sample.id}</code></details></td>
        </tr>)}</tbody></table>
      </div>}
      {result.meta?.total > result.meta?.limit && <div className="actions">
        <Button variant="text" disabled={page <= 1} onClick={() => setPage(current => current - 1)}>Previous sample page</Button>
        <span>Page {page} of {Math.ceil(result.meta.total / result.meta.limit)}</span>
        <Button variant="text" disabled={page * result.meta.limit >= result.meta.total}
          onClick={() => setPage(current => current + 1)}>Next sample page</Button>
      </div>}
    </>)}
  </section>
}

export default function Library() {
  const id = useId()
  const { data, reload, error, loading } = useApiResource('/library')
  const [query, setQuery] = useState('')
  const [type, setType] = useState('')
  const [structure, setStructure] = useState('')
  const key = search(query)
  const fibers = data?.fibers.filter(fiber => [fiber.name, fiber.id, ...fiber.synonyms].some(value => search(value).includes(key)) &&
    (!type || fiber.type === type)) ?? []
  const samples = data?.samples.filter(sample => [sample.name, sample.id, sample.source.externalId].some(value => search(value).includes(key)) &&
    (!structure || sample.structure === structure)) ?? []
  const count = kind => data.fibers.filter(fiber => fiber.type === kind).length
  return <PageShell room="sage">
    <header className="library-head">
      <div><h1>Textile Library</h1>
        <p className="muted">Browse documented fibers, textile structures, motifs and museum samples.</p></div>
      <Field label="Search library" id={id} className="library-search"><input id={id} type="search" value={query}
        onChange={e => setQuery(e.target.value)} placeholder="Name, source ID, or alias such as pamuk" /></Field>
    </header>
    <div className="library-body">
      {loading && <LoadingState />}
      {error && <ErrorState error={error} onRetry={reload} />}
      {data && <>
        <section className="stack" aria-label="Fiber reference">
          <h2 className="sr-only">Fibers</h2>
          <div className="section-heading">
            <Segmented label="Fiber category" value={type} onChange={setType} options={[
              { value: '', label: 'All ' + data.fibers.length + ' fibers' }, { value: 'natural', label: 'Natural ' + count('natural') },
              { value: 'regenerated', label: 'Regenerated ' + count('regenerated') },
              { value: 'synthetic', label: 'Synthetic ' + count('synthetic') }]} />
            <p className="cloth-note">Cloth is drawn to show each fiber in a weave. It is not a photograph.</p>
          </div>
          {!fibers.length && <EmptyState>No fibers match. Try another name, such as pamuk, or choose all fibers.</EmptyState>}
          <FiberSwatches fibers={fibers} />
        </section>
        <div className="columns">
          <References title="Structures" items={data.structures} cloth={structureCloth} />
          <References title="Motifs" items={data.patterns} cloth={motifCloth} />
        </div>
        <section className="section-rule museum">
          <div className="stack">
            <h2>Documented textile samples</h2>
            <p>{samples.length} {samples.length === 1 ? 'open-access record' : 'open-access records'}. {describeGaps(samples, data.structures)}</p>
            <Field label="Sample structure" id={id + 'structure'}><select id={id + 'structure'} value={structure} onChange={e => setStructure(e.target.value)}>
              <option value="">All structures</option>{data.structures.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
            </select></Field>
          </div>
          {!samples.length ? <EmptyState>No museum samples match. Clear the search or choose all structures.</EmptyState> :
            <ul className="museum-list" aria-label="Open-access material records">{samples.map(sample => {
              const facts = [sample.composition?.map(item => item.pct + '% ' + item.fiberId).join(', '),
                data.structures.find(item => item.id === sample.structure)?.name, sample.measuredGsm && sample.measuredGsm + ' g/m²'].filter(Boolean)
              return <li key={sample.id}>
                {sample.source.url ? <a href={sample.source.url} target="_blank" rel="noreferrer">{sample.name}</a> : <span>{sample.name}</span>}
                {!!facts.length && <p>{facts.join(' · ')}</p>}
                <SourceBadge source={sample.source} />
              </li>
            })}</ul>}
        </section>
        <TechnicalSamples fibers={data.fibers} />
      </>}
    </div>
  </PageShell>
}
