import { useEffect, useRef, useState } from 'react'
import { Button, ErrorState, Segmented } from '../../ui/index.jsx'
import { ClothCanvas } from './ClothCanvas.jsx'
import { defaultOffsets, defaultPattern } from './draft.js'
import { PATTERNS, patternHash, RENDERER_VERSION } from './pattern.js'

export default function PatternAtelier({ draft, edit, swatch }) {
  const [error, setError] = useState('')
  const [exporting, setExporting] = useState(false)
  const [exported, setExported] = useState('')
  const download = useRef({ url: null, timer: null, active: true })
  const { pattern, offsets } = draft
  useEffect(() => {
    const state = download.current
    state.active = true
    return () => {
      state.active = false
      if (state.timer !== null) clearTimeout(state.timer)
      if (state.url) URL.revokeObjectURL(state.url)
    }
  }, [])

  function update(changes) {
    setExported('')
    edit(current => ({ ...current, pattern: { ...current.pattern, ...changes } }))
  }
  async function exportPng() {
    setError('')
    setExported('')
    setExporting(true)
    const state = download.current
    try {
      const { drawTile, drawRepeat } = await import('./texture.js')
      const canvas = document.createElement('canvas')
      drawRepeat(canvas, drawTile(swatch, { size: 384, offsets }), { size: 1024, zoom: 1 })
      const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/png'))
      if (!blob || blob.type !== 'image/png') throw new Error('PNG export failed.')
      const [patternId, bytes] = await Promise.all([patternHash(pattern, offsets), blob.arrayBuffer()])
      const digest = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)),
        value => value.toString(16).padStart(2, '0')).join('')
      if (!state.active) return
      if (state.timer !== null) clearTimeout(state.timer)
      if (state.url) URL.revokeObjectURL(state.url)
      state.url = URL.createObjectURL(blob)
      const link = document.createElement('a')
      link.href = state.url
      link.download = 'waldorf-' + patternId.slice(0, 10) + '-' + digest.slice(0, 10) + '.png'
      link.click()
      state.timer = setTimeout(() => { URL.revokeObjectURL(state.url); state.url = null; state.timer = null }, 30000)
      setExported('1024 × 1024 PNG · ' + RENDERER_VERSION + ' · SHA-256 ' + digest)
    } catch (problem) {
      if (state.active) setError(problem.message)
    } finally {
      if (state.active) setExporting(false)
    }
  }

  return <div className="stack">
    <Segmented label="Motif" className="motifs" value={pattern.kind} onChange={kind => update({ kind })}
      options={PATTERNS.map(kind => ({ value: kind, label: <>
        <ClothCanvas width={56} height={56} repeat={56} thread={3}
          spec={{ ...swatch, pattern: { kind, colors: pattern.colors, scale: 1, angleDeg: 0, repeat: 2 } }} />{kind}</> }))} />
    <div className="material-palette" role="group" aria-label="Palette">{pattern.colors.map((color, index) => <div key={index}>
      <label>{index === 0 ? 'Background' : 'Foreground ' + index}
        <input type="color" value={color} onChange={event => update({
          colors: pattern.colors.map((entry, i) => i === index ? event.target.value : entry),
        })} /></label>
      <Button variant="text" aria-label={'Remove color ' + (index + 1)} disabled={pattern.colors.length === 1}
        onClick={() => update({ colors: pattern.colors.filter((_, i) => i !== index) })}>Remove</Button>
    </div>)}</div>
    <div className="bench-grid">
      <label><span>Motif scale <output>{pattern.scale}</output></span><input type="range" min="0.25" max="4" step="0.25"
        value={pattern.scale} onChange={event => update({ scale: Number(event.target.value) })} /></label>
      <label><span>Angle <output>{pattern.angleDeg}°</output></span><input type="range" min="0" max="359" step="1"
        value={pattern.angleDeg} onChange={event => update({ angleDeg: Number(event.target.value) })} /></label>
      <label><span>Repeat count <output>{pattern.repeat}</output></span><input type="range" min="1" max="16"
        value={pattern.repeat} onChange={event => update({ repeat: Number(event.target.value) })} /></label>
      {['offsetX', 'offsetY'].map((key, i) => <label key={key}><span>Preview offset {i === 0 ? 'X' : 'Y'} <output>{offsets[key]}</output></span>
        <input type="range" min="-1" max="1" step="0.05"
          value={offsets[key]} onChange={event => edit({ offsets: { ...offsets, [key]: Number(event.target.value) } })} />
      </label>)}
    </div>
    <div className="actions">
      <Button variant="text" disabled={pattern.colors.length >= 32}
        onClick={() => update({ colors: [...pattern.colors, '#C9A3AE'] })}>Add color</Button>
      <Button variant="text" onClick={() => { setExported(''); edit({ pattern: defaultPattern, offsets: defaultOffsets }) }}>Reset pattern</Button>
      <Button variant="text" disabled={exporting} onClick={exportPng}>{exporting ? 'Preparing PNG…' : 'Export PNG'}</Button>
    </div>
    <p className="muted">Scale and offsets describe the visual repeat. Offsets stay in this draft and are included in PNG exports.</p>
    {error && <ErrorState error={error} />}
    {exported && <p className="material-hash" role="status">{exported}</p>}
    {draft.paletteOrigin && <details><summary>Imported palette proportions</summary>
      <p>{draft.paletteOrigin.sourceRef}</p>
      <ul>{draft.paletteOrigin.colors.map(row => <li key={row.hex}>{row.hex} · {(row.proportion * 100).toFixed(1)}%</li>)}</ul>
    </details>}
  </div>
}
