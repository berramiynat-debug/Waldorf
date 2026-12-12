import { useEffect, useMemo, useRef } from 'react'

const COLORS = { roi: '#F3D77A', reference: '#6CE9BA', ruler: '#8FD3FF', ruler2: '#D6B4FF',
  approved: '#6CE9BA', rejected: '#A1ABA4', pending: '#FF8F8F', selected: '#FFFFFF' }

function overlayImage(photo, result, layer) {
  if (!result || layer === 'boxes') return null
  const { canvas } = photo
  const image = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height)
  for (let i = 0; i < result.mask.length; i++) {
    // X-ray shows the binary anomaly mask; heatmap shows the robust z response.
    // Normal texture sits around z ≈ 0–2, so the heatmap starts above that floor.
    const opacity = layer === 'mask' ? result.mask[i] * 0.7 : Math.min(0.85, Math.max(0, result.heat[i] - 2) / 8)
    image.data[i * 4] = image.data[i * 4] * (1 - opacity) + 240 * opacity
    image.data[i * 4 + 1] *= 1 - opacity
    image.data[i * 4 + 2] = image.data[i * 4 + 2] * (1 - opacity) + 60 * opacity
  }
  return image
}

/**
 * Canvas stage for LOOMTRACE. Regions are in preview pixels; candidate boxes are in original pixels.
 * Pointer drags draw the active tool; every tool also has numeric inputs elsewhere for keyboard users.
 */
export default function ImageStage({ photo, regions, rulers, boxes, selected, result, layer, zoom, mode, scan, onDraw, onPick }) {
  const canvas = useRef(null)
  const drag = useRef(null)
  const overlay = useMemo(() => photo && overlayImage(photo, result, layer), [photo, result, layer])

  useEffect(() => {
    const target = canvas.current
    if (!target || !photo) return
    target.width = photo.canvas.width
    target.height = photo.canvas.height
  }, [photo])

  function draw(preview = null) {
    const target = canvas.current
    if (!target || !photo) return
    const context = target.getContext('2d')
    if (overlay) context.putImageData(overlay, 0, 0)
    else context.drawImage(photo.canvas, 0, 0)
    const width = Math.max(1.5, photo.canvas.width / 400)
    context.lineWidth = width
    for (const name of ['roi', 'reference']) {
      const region = regions[name]
      if (!region) continue
      context.strokeStyle = COLORS[name]
      context.setLineDash(name === 'reference' ? [width * 4, width * 2] : [])
      context.strokeRect(region.x, region.y, region.w, region.h)
    }
    context.setLineDash([])
    for (const name of ['ruler', 'ruler2']) {
      const line = rulers[name]?.line
      if (!line) continue
      context.strokeStyle = COLORS[name]
      context.beginPath()
      context.moveTo(line.x1, line.y1)
      context.lineTo(line.x2, line.y2)
      context.stroke()
    }
    for (const box of boxes) {
      context.strokeStyle = selected.has(box.id) ? COLORS.selected : COLORS[box.status]
      context.lineWidth = selected.has(box.id) ? width * 2 : width
      context.strokeRect(box.boxPx.x / photo.scaleX, box.boxPx.y / photo.scaleY, box.boxPx.w / photo.scaleX, box.boxPx.h / photo.scaleY)
    }
    if (scan.running && regions.roi) {
      // Scan line at the worker's reported row position inside the ROI.
      const position = Math.min(1, Math.max(0, (scan.progress - 0.45) / 0.3))
      context.strokeStyle = COLORS.roi
      context.lineWidth = width * 1.5
      const y = regions.roi.y + regions.roi.h * position
      context.beginPath()
      context.moveTo(regions.roi.x, y)
      context.lineTo(regions.roi.x + regions.roi.w, y)
      context.stroke()
    }
    if (preview) {
      context.strokeStyle = COLORS[mode] ?? COLORS.pending
      context.lineWidth = width
      if (mode === 'ruler' || mode === 'ruler2') {
        context.beginPath()
        context.moveTo(preview.x1, preview.y1)
        context.lineTo(preview.x2, preview.y2)
        context.stroke()
      } else {
        context.strokeRect(Math.min(preview.x1, preview.x2), Math.min(preview.y1, preview.y2),
          Math.abs(preview.x2 - preview.x1), Math.abs(preview.y2 - preview.y1))
      }
    }
  }
  // Redraw whenever any visible input changes.
  useEffect(draw)

  function point(event) {
    const box = canvas.current.getBoundingClientRect()
    const x = (event.clientX - box.left) * photo.canvas.width / box.width
    const y = (event.clientY - box.top) * photo.canvas.height / box.height
    return [Math.max(0, Math.min(photo.canvas.width, Math.round(x))), Math.max(0, Math.min(photo.canvas.height, Math.round(y)))]
  }

  if (!photo) return null
  return <div className="lt-stage" style={{ '--lt-zoom': zoom }}>
    <canvas ref={canvas} role="img"
      aria-label={`Fabric photo ${photo.originalWidth} by ${photo.originalHeight} pixels with inspection overlays`}
      onPointerDown={event => {
        const [x, y] = point(event)
        drag.current = { x1: x, y1: y, x2: x, y2: y }
        event.currentTarget.setPointerCapture(event.pointerId)
      }}
      onPointerMove={event => {
        if (!drag.current) return
        const [x, y] = point(event)
        drag.current = { ...drag.current, x2: x, y2: y }
        draw(drag.current)
      }}
      onPointerCancel={() => { drag.current = null; draw() }}
      onPointerUp={event => {
        if (!drag.current) return
        const [x, y] = point(event)
        const shape = { ...drag.current, x2: x, y2: y }
        drag.current = null
        if (Math.abs(shape.x2 - shape.x1) < 2 && Math.abs(shape.y2 - shape.y1) < 2) {
          // A click selects the box under the pointer.
          const ox = x * photo.scaleX
          const oy = y * photo.scaleY
          const hit = [...boxes].reverse().find(({ boxPx: b }) => ox >= b.x && ox <= b.x + b.w && oy >= b.y && oy <= b.y + b.h)
          if (hit) onPick(hit.id)
          draw()
          return
        }
        onDraw(shape)
      }} />
  </div>
}
