import { useId, useState } from 'react'
import { useApiResource } from '../../services/useApiResource.js'
import { EmptyState, ErrorState, Field, LoadingState, PageShell, Panel, RoomHeader, SourceBadge } from '../../ui/index.jsx'

const search = value => value.toLowerCase().normalize('NFKD').replace(/\p{M}/gu, '').replaceAll('ı', 'i').trim()
function Source({ source }) {
  return <><SourceBadge source={source} />{' '}
    {source.url && <a href={source.url} target="_blank" rel="noreferrer">Source record</a>}</>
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
      </>}
    </div>
  </PageShell>
}
