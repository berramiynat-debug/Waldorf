import { useEffect, useRef, useState } from 'react'
import { Button, ErrorState } from '../../ui/index.jsx'
import { KNITS, knitRepeat, readKnit, withRepeat, wovenRepeat } from './weave.js'
import Swatch from './Swatch.jsx'

function LoomForm({ structure, weave, edit }) {
  const [mode, setMode] = useState(['plain', 'twill', 'satin', 'knit'].includes(structure) ? structure : 'custom')
  const [rowCount, setRows] = useState(String(weave.rows))
  const [colCount, setCols] = useState(String(weave.cols))
  const [step, setStep] = useState(() => {
    if (structure !== 'satin') return '1'
    const secondRow = weave.cells.slice(weave.cols, 2 * weave.cols)
    const binding = secondRow.indexOf(0)
    return String(binding >= 2 ? binding : 2)
  })
  const [knit, setKnit] = useState(readKnit(weave) ?? 'jersey')
  const [issue, setIssue] = useState('')
  function choose(kind) {
    setMode(kind)
    setIssue('')
    const defaults = { plain: [2, 2, 1], twill: [4, 4, 1], satin: [5, 5, 2], custom: [weave.rows, weave.cols, 1] }
    if (kind === 'knit') return
    const [rows, cols, increment] = defaults[kind]
    setRows(String(rows))
    setCols(String(cols))
    setStep(String(increment))
  }
  return <form className="stack" onSubmit={event => {
    event.preventDefault()
    const rows = Number(rowCount)
    const cols = Number(colCount)
    try {
      const repeat = mode === 'knit' ? knitRepeat(knit) :
        mode === 'custom' && rows === weave.rows && cols === weave.cols && structure !== 'knit' ? weave :
          wovenRepeat(mode, rows, cols, Number(step))
      edit({ structure: mode === 'custom' ? 'other' : mode, weave: withRepeat(weave, repeat) })
      setIssue('')
    } catch (error) { setIssue(error.message) }
  }}>
    <label>Construction<select value={mode} onChange={event => choose(event.target.value)}>
      <option value="plain">Plain weave</option><option value="twill">Twill</option><option value="satin">Satin</option>
      <option value="knit">Knit schematic</option><option value="custom">Custom woven draft</option>
    </select></label>
    {mode === 'knit' ? <label>Knit variant<select value={knit} onChange={event => setKnit(event.target.value)}>
      {KNITS.map(entry => <option key={entry} value={entry}>{entry}</option>)}</select></label> :
      <div className="material-form-grid">
        <label>Weft rows<input type="number" value={rowCount} min="1" max="32" required
          onChange={event => setRows(event.target.value)} /></label>
        <label>Warp columns<input type="number" value={colCount} min="1" max="32" required
          onChange={event => setCols(event.target.value)} /></label>
        {(mode === 'twill' || mode === 'satin') && <label>Diagonal step<input type="number" value={step} min="1" max="31" required
          onChange={event => setStep(event.target.value)} /></label>}
      </div>}
    <Button type="submit" variant="quiet">Apply construction</Button>
    {issue && <ErrorState error={issue} />}
  </form>
}

function LiftGrid({ weave, edit }) {
  const [focus, setFocus] = useState(0)
  const buttons = useRef([])
  function step(event, index) {
    const next = { ArrowLeft: index - 1, ArrowRight: index + 1,
      ArrowUp: index - weave.cols, ArrowDown: index + weave.cols }[event.key]
    if (next === undefined) return
    event.preventDefault()
    if (next < 0 || next >= weave.cells.length) return
    setFocus(next)
    buttons.current[next]?.focus()
  }
  return <div className="material-grid-view" aria-label="Lift matrix">
    <div className="material-lifts" style={{ gridTemplateColumns: 'repeat(' + weave.cols + ', 2rem)' }}>
      {weave.cells.map((cell, index) => {
        const row = Math.floor(index / weave.cols) + 1
        const col = index % weave.cols + 1
        return <button type="button" key={index} ref={node => { buttons.current[index] = node }} tabIndex={index === focus ? 0 : -1}
          aria-label={'Weft row ' + row + ', warp column ' + col} aria-pressed={cell === 1}
          className={'material-lift ' + (cell ? 'warp' : 'weft')}
          style={{ '--lift-thread': cell ? weave.warpColor : weave.weftColor }}
          onFocus={() => setFocus(index)} onKeyDown={event => step(event, index)} onClick={() => edit(current => ({
            ...current, structure: 'other',
            weave: { ...current.weave, cells: current.weave.cells.map((value, i) => i === index ? 1 - value : value) },
          }))}>{cell}</button>
      })}
    </div>
  </div>
}

function KnitDrawing({ variant, warpColor, weftColor }) {
  const canvas = useRef(null)
  useEffect(() => {
    const ctx = canvas.current.getContext('2d')
    if (!ctx) return
    ctx.clearRect(0, 0, 320, 200)
    ctx.lineCap = 'round'
    ctx.lineWidth = 4
    for (let course = 0; course < 5; course += 1) {
      for (let wale = 0; wale < 8; wale += 1) {
        const reverse = variant === 'rib' ? wale % 2 : variant === 'purl' && course % 2
        const x = 25 + wale * 38
        const y = 28 + course * 34
        const direction = reverse ? -1 : 1
        ctx.strokeStyle = reverse ? weftColor : warpColor
        ctx.beginPath()
        ctx.moveTo(x - 17, y)
        ctx.bezierCurveTo(x + 22, y + 31 * direction, x + 10, y - 41 * direction, x, y - 18 * direction)
        ctx.bezierCurveTo(x - 12, y - 42 * direction, x - 21, y + 33 * direction, x + 19, y)
        ctx.stroke()
      }
    }
  }, [variant, warpColor, weftColor])
  return <canvas ref={canvas} className="material-knit" width="320" height="200" role="img"
    aria-label={(variant ?? 'Unspecified knit') + ' knit loop schematic, courses run across and wales run vertically'} />
}

export default function Loom({ draft, edit, swatch }) {
  const [zoom, setZoom] = useState(1)
  const isKnit = draft.structure === 'knit'
  const { weave } = draft
  return <div className="material-editor-grid">
    <section className="material-workbench stack" aria-label="Construction controls">
      <h3>Construction</h3>
      <LoomForm key={[draft.structure, weave.rows, weave.cols, isKnit ? readKnit(weave) : 'woven'].join(':')}
        structure={draft.structure} weave={weave} edit={edit} />
      <div className="material-form-grid">
        <label>{isKnit ? 'Face yarn' : 'Warp color'}<input type="color" value={weave.warpColor}
          onChange={event => edit({ weave: { ...weave, warpColor: event.target.value } })} /></label>
        <label>{isKnit ? 'Reverse yarn' : 'Weft color'}<input type="color" value={weave.weftColor}
          onChange={event => edit({ weave: { ...weave, weftColor: event.target.value } })} /></label>
        <label>{isKnit ? 'Courses per cm (local draft)' : 'Picks per cm (local draft)'}<input inputMode="decimal" maxLength={12}
          value={draft.density} onChange={event => edit({ density: event.target.value })} /></label>
      </div>
      {isKnit ? <>
        <KnitDrawing variant={readKnit(weave)} warpColor={weave.warpColor} weftColor={weave.weftColor} />
        <p>{readKnit(weave) ?? 'Unspecified variant'}. Courses run horizontally and wales vertically.</p>
      </> : <>
        <p>1 = warp above. 0 = weft above. Select a cell to start a custom draft. Use arrow keys to move.</p>
        <LiftGrid key={weave.rows + '×' + weave.cols} weave={weave} edit={edit} />
      </>}
    </section>
    <section className="material-workbench stack" aria-label="Construction swatch">
      <h3>Construction swatch</h3>
      <Swatch spec={swatch} offsets={draft.offsets} zoom={zoom} label="Schematic yarn and pattern repeat" />
      <label>Swatch zoom<input type="range" min="0.5" max="4" step="0.25" value={zoom}
        onChange={event => setZoom(Number(event.target.value))} /></label>
      <p>Schematic fabric repeat. Density is an optional measurement you enter.</p>
    </section>
  </div>
}
