import { useId, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Button, EmptyState, ErrorState } from '../../ui/index.jsx'
import ImagePicker, { useCroppedImage } from './ImagePicker.jsx'
import { kmeansPalette } from './palette.js'
import { paletteHandoff, sourceReference } from './handoff.js'
import './vision.css'

/** Chromatic Extraction: deterministic k=5 palette from a local crop; editable before transfer to Fabric Lab. */
export default function ChromaticExtractionPanel() {
  const id = useId()
  const navigate = useNavigate()
  const image = useCroppedImage()
  const [colors, setColors] = useState([])
  const [error, setError] = useState('')
  const [status, setStatus] = useState('')

  function extract() {
    setError('')
    try {
      const crop = image.crop()
      const rgba = crop.getContext('2d').getImageData(0, 0, crop.width, crop.height).data
      const palette = kmeansPalette(rgba, 5, 20)
      if (!palette.length) throw new Error('The crop has no opaque pixels.')
      setColors(palette)
      setStatus(palette.length + ' colors from ' + crop.width + ' × ' + crop.height + ' px (seeded k-means, k = 5, ≤ 20 iterations).')
    } catch (problem) {
      setError(problem.message)
    }
  }

  function transfer() {
    setError('')
    try {
      const handoff = paletteHandoff(colors, sourceReference('Chromatic Extraction palette'))
      navigate('/fabric', { state: { materialHandoff: handoff } })
    } catch (problem) {
      setError(problem.message)
    }
  }

  return <div className="vision-panel">
    <p>Pick a photo, crop the fabric area and extract its main colors. Colors describe the photo, not the dye or fibre.</p>
    <ImagePicker image={image} />
    <div className="actions"><Button onClick={extract} disabled={!image.photo}>Extract palette</Button></div>
    {error && <ErrorState error={error} />}
    <p aria-live="polite">{status}</p>
    {colors.length ? <ul className="vision-colors" aria-label="Editable palette">{colors.map((color, index) => <li key={index}>
      <input type="color" value={color.hex.toLowerCase()} aria-label={'Color ' + (index + 1)}
        onChange={event => setColors(value => value.map((item, i) => i === index ? { ...item, hex: event.target.value.toUpperCase() } : item))} />
      <span className="vision-mono">{color.hex} · {(color.proportion * 100).toFixed(1)}%</span>
      <Button variant="quiet" onClick={() => setColors(value => value.filter((_, i) => i !== index))} aria-label={'Remove color ' + (index + 1)}>Remove</Button>
    </li>)}</ul> : image.photo && <EmptyState>No palette yet.</EmptyState>}
    {colors.length > 0 && <div className="actions">
      <Button onClick={transfer} aria-describedby={id + 'note'}>Send palette to Fabric Lab</Button>
      <span id={id + 'note'} className="vision-mono">Proportions are renormalized to 100%. No image is sent.</span>
    </div>}
  </div>
}
