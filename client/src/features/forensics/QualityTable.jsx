import { DEMO_PROFILE, defectRows } from './lib/geometry.js'

const fixed = (value, digits = 1) => value === null ? 'n/a' : value.toFixed(digits)

/**
 * Report table grouped by linear-yard strip (rowspan) under grouped headers (colspan).
 * Totals come from the server result; per-row points use the same published profile rules.
 */
export default function QualityTable({ inspection }) {
  const rows = defectRows(inspection)
  const strips = Map.groupBy ? Map.groupBy(rows, row => row.strip) : rows.reduce((map, row) =>
    map.set(row.strip, [...(map.get(row.strip) ?? []), row]), new Map())
  const { result } = inspection
  return <div className="table-scroll lt-report">
    <table>
      <caption className="lt-caption">Roll {inspection.rollId} · segment {fixed(inspection.segment.startMm, 0)}–
        {fixed(inspection.segment.startMm + inspection.segment.lengthMm, 0)} mm · profile {inspection.profileVersion}</caption>
      <thead>
        <tr><th scope="col" rowSpan={2}>Yard strip</th><th scope="colgroup" colSpan={3}>Approved defect</th>
          <th scope="colgroup" colSpan={2}>Points</th></tr>
        <tr><th scope="col">ID</th><th scope="col">Type</th><th scope="col">Length (mm / in)</th>
          <th scope="col">Defect</th><th scope="col">Strip (cap {DEMO_PROFILE.capPerYard})</th></tr>
      </thead>
      <tbody>
        {!rows.length && <tr><td colSpan={6}>No approved defects in this segment.</td></tr>}
        {[...strips].map(([strip, items]) => {
          const total = items.reduce((sum, row) => sum + row.points, 0)
          return items.map((row, index) => <tr key={row.id}>
            {index === 0 && <th scope="rowgroup" rowSpan={items.length}>{strip}</th>}
            <td className="lt-mono">{row.id}</td><td>{row.type}</td>
            <td className="lt-mono">{fixed(row.lengthMm)} / {fixed(row.lengthMm / 25.4, 2)}</td>
            <td className="lt-mono">{row.points}</td>
            {index === 0 && <td rowSpan={items.length} className="lt-mono">{Math.min(total, DEMO_PROFILE.capPerYard)} of {total}</td>}
          </tr>)
        })}
      </tbody>
      <tfoot>
        <tr><th scope="row" colSpan={4}>Raw / capped points (server)</th><td className="lt-mono" colSpan={2}>{result.rawPoints} / {result.cappedPoints}</td></tr>
        <tr><th scope="row" colSpan={4}>Area · score per 100 yd² · grade (demo)</th>
          <td className="lt-mono" colSpan={2}>{fixed(result.areaYd2, 3)} yd² · {fixed(result.score100, 2)} · <strong>{result.grade}</strong></td></tr>
      </tfoot>
    </table>
    <p className="lt-note">{DEMO_PROFILE.disclaimer}</p>
  </div>
}
