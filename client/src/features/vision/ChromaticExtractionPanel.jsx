import { useEffect, useId, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Button, EmptyState, ErrorState, Field } from '../../ui/index.jsx'
import ImagePicker, { useCroppedImage } from './ImagePicker.jsx'
import { extractPaletteResult, MERGE_DELTA_E76, PALETTE_METHOD } from './palette.js'
import { paletteHandoff, sourceReference } from './handoff.js'
import './vision.css'

/** Chromatic Extraction: deterministic Lab k-means palette from a local crop; editable before transfer to Fabric Lab. */
export default function ChromaticExtractionPanel() {
  const id = useId()
  const navigate = useNavigate()
  const image = useCroppedImage()
  const [colors, setColors] = useState([])
  const [error, setError] = useState('')
  const [status, setStatus] = useState('')
  const [k, setK] = useState(5)
  const [meta, setMeta] = useState(null)

  useEffect(() => {
    setColors([])
    setMeta(null)
    setStatus('')
    setError('')
  }, [image.photo, image.region])

  function extract() {
    setError('')
    try {
      const crop = image.crop()
      const rgba = crop.getContext('2d').getImageData(0, 0, crop.width, crop.height).data
      const result = extractPaletteResult(rgba, { k, maxIterations: 20 })
      if (!result.colors.length) {
        setColors([])
        setMeta(null)
        throw new Error('No result: the crop has no opaque pixels.')
      }
      setColors(result.colors)
      setMeta({ ...result, crop: image.region })
      setStatus(`${result.colors.length} colors from ${result.validCount} of ${result.sampledCount} sampled pixels in a ` +
        `${crop.width} × ${crop.height} px crop (${result.method}, k = ${k}, ${result.iterations} iterations, ` +
        `clusters closer than ΔE76 ${MERGE_DELTA_E76} merged).`)
    } catch (problem) {
      setError(problem.message)
    }
  }

  function transfer() {
    setError('')
    try {
      const crop = meta?.crop ? ` crop ${meta.crop.x},${meta.crop.y} ${meta.crop.w}×${meta.crop.h}` : ''
      const hash = image.photo?.sha256 ? ' sha256 ' + image.photo.sha256.slice(0, 16) : ''
      const handoff = paletteHandoff(colors, sourceReference(`Chromatic Extraction ${PALETTE_METHOD}${crop}${hash}`))
      navigate('/fabric', { state: { materialHandoff: handoff } })
    } catch (problem) {
      setError(problem.message)
    }
  }

  return <div className="vision-panel">
    <p>Pick a photo, crop the fabric area and extract its main colors. Colors describe the photo, not the dye or fibre.</p>
    <ImagePicker image={image} />
    <div className="actions vision-row">
      <Field label="Colors (k)" id={id + 'k'}><input id={id + 'k'} type="number" min="2" max="12" step="1" value={k}
        onChange={event => setK(Math.max(2, Math.min(12, Math.round(Number(event.target.value)) || 2)))} /></Field>
      <Button variant={colors.length ? 'quiet' : 'primary'} onClick={extract} disabled={!image.photo}>Extract palette</Button>
    </div>
    {error && <ErrorState error={error} />}
    <p aria-live="polite">{status}</p>
    {colors.length ? <ul className="vision-colors" aria-label="Editable palette">{colors.map((color, index) => <li key={index}>
      <input type="color" value={color.hex.toLowerCase()} aria-label={'Color ' + (index + 1)}
        onChange={event => setColors(value => value.map((item, i) => i === index ? { ...item, hex: event.target.value.toUpperCase() } : item))} />
      <span>{color.hex} · {(color.proportion * 100).toFixed(1)}%{color.count ? ' · ' + color.count + ' px' : ''}</span>
      <Button variant="text" onClick={() => navigator.clipboard?.writeText(color.hex).then(() => setStatus('Copied ' + color.hex + '.'), () => setError('Clipboard is unavailable.'))}
        aria-label={'Copy ' + color.hex}>Copy</Button>
      <Button variant="text" onClick={() => setColors(value => value.filter((_, i) => i !== index))} aria-label={'Remove color ' + (index + 1)}>Remove</Button>
    </li>)}</ul> : image.photo && <EmptyState>No palette yet. Crop the fabric, then choose Extract palette.</EmptyState>}
    {colors.length > 0 && <div className="actions">
      <Button onClick={transfer} aria-describedby={id + 'note'}>Send palette to Fabric Lab</Button>
      <span id={id + 'note'} className="muted">Proportions are renormalized to 100%. No image is sent.</span>
    </div>}
  </div>
}
