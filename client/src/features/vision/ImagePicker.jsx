import { useEffect, useId, useRef, useState } from 'react'
import { Field } from '../../ui/index.jsx'
import { cropCanvas, openImage } from './image.js'

const AXES = [['x', 'X'], ['y', 'Y'], ['w', 'Width'], ['h', 'Height']]

/** Local image + crop selection shared by the vision panels. The file stays in the browser. */
export function useCroppedImage() {
  const [photo, setPhoto] = useState(null)
  const [region, setRegion] = useState(null)
  const [error, setError] = useState('')
  const run = useRef(0)
  async function load(file) {
    setError('')
    const current = ++run.current
    if (!file) return
    setPhoto(null)
    setRegion(null)
    try {
      const image = await openImage(file, 1024)
      // A newer selection wins; a slower earlier decode is discarded.
      if (current !== run.current) return
      setPhoto(image)
      setRegion({ x: 0, y: 0, w: image.canvas.width, h: image.canvas.height })
    } catch (problem) {
      if (current !== run.current) return
      setPhoto(null)
      setError(problem.message)
    }
  }
  const crop = (monochrome = false, options) => {
    if (!photo || !region || region.w < 1 || region.h < 1) throw new Error('Choose an image and a crop first.')
    return cropCanvas(photo.canvas, region, monochrome, options)
  }
  return { photo, region, setRegion, error, load, crop, clear: () => { setPhoto(null); setRegion(null) } }
}

export default function ImagePicker({ image, label = 'Image (PNG, JPEG or WebP up to 10 MB and 16 MP)' }) {
  const id = useId()
  const canvas = useRef(null)
  const drag = useRef(null)
  const { photo, region, setRegion, error, load } = image

  useEffect(() => {
    const target = canvas.current
    if (!target || !photo) return
    target.width = photo.canvas.width
    target.height = photo.canvas.height
    const context = target.getContext('2d')
    context.drawImage(photo.canvas, 0, 0)
    if (region) {
      context.fillStyle = '#211c2299'
      context.fillRect(0, 0, target.width, region.y)
      context.fillRect(0, region.y + region.h, target.width, target.height - region.y - region.h)
      context.fillRect(0, region.y, region.x, region.h)
      context.fillRect(region.x + region.w, region.y, target.width - region.x - region.w, region.h)
      context.strokeStyle = '#FFFFFF'
      context.lineWidth = Math.max(2, target.width / 300)
      context.strokeRect(region.x, region.y, region.w, region.h)
    }
  }, [photo, region])

  function point(event) {
    const box = canvas.current.getBoundingClientRect()
    return [Math.round((event.clientX - box.left) * photo.canvas.width / box.width), Math.round((event.clientY - box.top) * photo.canvas.height / box.height)]
      .map((value, index) => Math.max(0, Math.min(index ? photo.canvas.height : photo.canvas.width, value)))
  }
  function setAxis(axis, raw) {
    const value = Math.round(Number(raw))
    if (!Number.isFinite(value)) return
    const next = { ...region, [axis]: value }
    next.x = Math.max(0, Math.min(photo.canvas.width - 1, next.x))
    next.y = Math.max(0, Math.min(photo.canvas.height - 1, next.y))
    next.w = Math.max(1, Math.min(photo.canvas.width - next.x, next.w))
    next.h = Math.max(1, Math.min(photo.canvas.height - next.y, next.h))
    setRegion(next)
  }

  return <div className="vision-picker">
    <Field label={label} id={id + 'file'} error={error}>
      <input id={id + 'file'} type="file" accept="image/png,image/jpeg,image/webp" onChange={event => load(event.target.files[0])} />
    </Field>
    {photo && <>
      <canvas ref={canvas} className="vision-canvas" role="img" aria-label="Selected image; drag to crop"
        onPointerDown={event => { drag.current = point(event); event.currentTarget.setPointerCapture(event.pointerId) }}
        onPointerUp={event => {
          if (!drag.current) return
          const [x1, y1] = drag.current
          const [x2, y2] = point(event)
          drag.current = null
          if (Math.abs(x2 - x1) < 4 || Math.abs(y2 - y1) < 4) return
          setRegion({ x: Math.min(x1, x2), y: Math.min(y1, y2), w: Math.abs(x2 - x1), h: Math.abs(y2 - y1) })
        }} />
      <fieldset className="vision-grid4"><legend>Crop (preview px of {photo.canvas.width} × {photo.canvas.height})</legend>
        {AXES.map(([axis, name]) => <Field key={axis} label={name} id={id + axis}>
          <input id={id + axis} type="number" min="0" step="1" value={region?.[axis] ?? 0} onChange={event => setAxis(axis, event.target.value)} />
        </Field>)}
      </fieldset>
    </>}
  </div>
}
