import { useId, useState } from 'react'
import { TechnicalSampleQuery } from '@waldorf/contracts'
import { useApiResource, useDebouncedPath } from '../../services/useApiResource.js'
import { Button, EmptyState, ErrorState, Field, LoadingState, PageShell, Panel, RoomHeader, SourceBadge } from '../../ui/index.jsx'

const search = value => value.toLowerCase().normalize('NFKD').replace(/\p{M}/gu, '').replaceAll('ı', 'i').trim()
function Source({ source }) {
  return <><SourceBadge source={source} />{' '}
    {source.url && <a href={source.url} target="_blank" rel="noreferrer">Source record</a>}</>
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
  return <Panel className="stack">
    <h2>Measured knitting samples</h2>
    <div className="cards">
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
        <Button variant="quiet" disabled={page <= 1} onClick={() => setPage(current => current - 1)}>Previous sample page</Button>
        <span>Page {page} of {Math.ceil(result.meta.total / result.meta.limit)}</span>
        <Button variant="quiet" disabled={page * result.meta.limit >= result.meta.total}
          onClick={() => setPage(current => current + 1)}>Next sample page</Button>
      </div>}
    </>)}
  </Panel>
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
  return <PageShell room="sage"><RoomHeader title="Textile Library" description="Browse documented fibers, textile structures, motifs and museum samples." />
    <div className="stack">
      <Panel className="cards">
        <Field label="Search library" id={id}><input id={id} type="search" value={query} onChange={e => setQuery(e.target.value)}
          placeholder="Name, source ID, or alias such as pamuk" /></Field>
        <Field label="Fiber category" id={id + 'type'}><select id={id + 'type'} value={type} onChange={e => setType(e.target.value)}>
          <option value="">All categories</option><option value="natural">Natural</option><option value="regenerated">Regenerated</option>
          <option value="synthetic">Synthetic</option>
        </select></Field>
        <Field label="Sample structure" id={id + 'structure'}><select id={id + 'structure'} value={structure} onChange={e => setStructure(e.target.value)}>
          <option value="">All structures</option>{data?.structures.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
        </select></Field>
      </Panel>
      {loading && <LoadingState />}
      {error && <ErrorState error={error} onRetry={reload} />}
      {data && <>
        <section className="stack" aria-label="Fiber reference">
          <h2>Fibers</h2>
          {!fibers.length && <EmptyState>No fibers match these filters.</EmptyState>}
          <div className="cards">{fibers.map(fiber => <Panel key={fiber.id}>
            <h3>{fiber.name}</h3><p>{fiber.type} · {fiber.synonyms.join(', ')}</p>
            {fiber.sources.map(source => <p key={source.externalId}><Source source={source} /></p>)}
          </Panel>)}</div>
        </section>
        <div className="columns">
          <Panel><h2>Structures</h2><ul>{data.structures.map(item => <li key={item.id}>{item.name}</li>)}</ul></Panel>
          <Panel><h2>Motifs</h2><ul>{data.patterns.map(item => <li key={item.id}>{item.name}</li>)}</ul></Panel>
        </div>
        <Panel><h2>Documented textile samples</h2>
          {!samples.length ? <EmptyState>No museum samples match these filters.</EmptyState> : <div className="table-scroll">
            <table><caption>Open-access material records</caption><thead><tr>
              <th scope="col">Sample</th><th scope="col">Composition</th><th scope="col">Structure</th>
              <th scope="col">Measured GSM</th><th scope="col">Provenance</th>
            </tr></thead><tbody>{samples.map(sample => <tr key={sample.id}>
              <th scope="row">{sample.name}</th>
              <td>{sample.composition?.map(item => item.pct + '% ' + item.fiberId).join(', ') || 'Unreported'}</td>
              <td>{data.structures.find(item => item.id === sample.structure)?.name ?? 'Unreported'}</td>
              <td>{sample.measuredGsm ?? 'Unreported'}</td><td><Source source={sample.source} /></td>
            </tr>)}</tbody></table>
          </div>}
        </Panel>
        <TechnicalSamples fibers={data.fibers} />
      </>}
    </div>
  </PageShell>
}
