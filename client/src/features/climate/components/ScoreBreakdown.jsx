import { percent } from '../format.js'

const criterionNames = { thermal: 'Thermal fit', moisture: 'Moisture absorbency', rain: 'Rain protection', wind: 'Wind protection' }

export function ScoreHeadline({ result }) {
  if (result.score === null) return <p><strong>Not rankable</strong> · {result.notes[0] ?? 'Critical data is missing.'}</p>
  return <p className="climate-score">
    <span className="climate-score-value">{Math.round(result.score)}</span><span>/100 heuristic fit</span>
    <span>{result.confidence} confidence, coverage {percent(result.coverage)}</span>
  </p>
}

/** Criterion-level explanation: score, evidence status and basis. Unknown stays unknown. */
export function ScoreBreakdown({ result }) {
  return <div className="stack">
    <ScoreHeadline result={result} />
    <div className="table-scroll"><table className="climate-breakdown">
      <thead><tr><th scope="col">Criterion</th><th scope="col">Weight</th><th scope="col">Score</th><th scope="col">Evidence</th><th scope="col">Basis</th></tr></thead>
      <tbody>{result.criteria.map(row => <tr key={row.key}>
        <th scope="row">{criterionNames[row.key] ?? row.key}</th><td>{row.weight}</td>
        <td>{row.score === null ? 'unknown' : Math.round(row.score * 100) + '/100'}</td>
        <td className={'status-' + row.status}>{row.status}</td>
        <td>{row.basis.length ? row.basis.join('; ') : 'No evidence'}</td></tr>)}</tbody>
    </table></div>
    {result.notes.length > 0 && <ul className="climate-notes">{result.notes.map(note => <li key={note}>{note}</li>)}</ul>}
  </div>
}
