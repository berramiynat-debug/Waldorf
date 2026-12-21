import { useMemo, useState } from 'react'
import { Button, EmptyState } from '../../ui/index.jsx'
import { previewSpec, summaryOf } from './draft.js'
import Swatch from './Swatch.jsx'

export default function Metamorphosis({ draft, pinned, pin, swatch }) {
  const [split, setSplit] = useState(50)
  const previousSwatch = useMemo(() => pinned ? previewSpec(pinned) : null, [pinned])
  const old = pinned ? summaryOf(pinned) : null
  const next = summaryOf(draft)
  return <div className="material-workbench stack">
    <div className="section-heading"><h3>Fabric comparison</h3>
      <Button variant="quiet" onClick={pin}>{pinned ? 'Replace baseline with current draft' : 'Pin current draft'}</Button></div>
    {!old ? <EmptyState>Pin a baseline, then edit the blend, pattern or construction to compare.</EmptyState> :
      <>
        <div className="material-split" style={{ '--material-split': split + '%' }}>
          <Swatch spec={previousSwatch} offsets={pinned.offsets} label="Pinned baseline swatch" />
          <div className="material-split-current"><Swatch spec={swatch} offsets={draft.offsets} label="Current fabric swatch" /></div>
          <div className="material-divider" aria-hidden="true" />
        </div>
        <div className="section-heading"><span>Pinned baseline</span><span>Current draft</span></div>
        <label>Comparison split <output>{split}%</output>
          <input type="range" min="0" max="100" value={split} onChange={event => setSplit(Number(event.target.value))} /></label>
        <div className="table-scroll"><table>
          <thead><tr><th scope="col">Design field</th><th scope="col">Baseline</th><th scope="col">Current</th></tr></thead>
          <tbody>{Object.entries({ structure: 'Construction', motif: 'Motif', palette: 'Palette', composition: 'Blend' })
            .map(([key, title]) => <tr key={key}><th scope="row">{title}</th><td>{old[key]}</td><td>{next[key]}</td></tr>)}</tbody>
        </table></div>
      </>}
  </div>
}
