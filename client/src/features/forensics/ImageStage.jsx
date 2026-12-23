import { useEffect, useMemo, useRef } from 'react'

const INK = '#211C22'
const LIGHT = '#FFFFFF'
const WINE = '#681F35'
const GRAY = '#5B5460'
const TYPES = { stain: 'Stain', 'yarn-anomaly': 'Yarn anomaly', hole: 'Hole', other: 'Other' }
// Labels would hide the cloth when there are many boxes. Then only the current one keeps its label.
const LABEL_LIMIT = 60

// Every line has a casing, so it reads on dark and on pale cloth.
function stroke(context, trace, unit, { color = LIGHT, casing = INK, width = 1.5, dash = [] } = {}) {
  context.beginPath()
  trace()
  context.setLineDash([])
  context.strokeStyle = casing
  context.lineWidth = (width + 2.5) * unit
  context.stroke()
  context.setLineDash(dash.map(value => value * unit))
  context.strokeStyle = color
  context.lineWidth = width * unit
  context.stroke()
  context.setLineDash([])
}

function tag(context, text, x, y, unit, background, color) {
  context.font = '600 ' + 14 * unit + 'px "Archivo Variable", Arial, sans-serif'
  const width = context.measureText(text).width + 14 * unit
  const height = 22 * unit
  const left = Math.max(0, Math.min(x, context.canvas.width - width))
  const top = y - height < 0 ? y : y - height
  context.fillStyle = background
  context.fillRect(left, top, width, height)
  context.fillStyle = color
  context.textBaseline = 'middle'
  context.fillText(text, left + 7 * unit, top + height / 2 + unit)
}

const boxStyle = {
  pending: { color: INK, casing: LIGHT, width: 2, dash: [7, 5] },
  approved: { color: INK, casing: LIGHT, width: 2 },
  rejected: { color: GRAY, casing: LIGHT, width: 1 },
}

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
 * Pointer drags draw the active tool, if there is one; every tool also has inputs elsewhere for keyboard users.
 * Line style and label carry the status of a box: dashed and numbered, solid and named, or thin and crossed out.
 */
export default function ImageStage({ photo, regions, rulers, boxes, current, selected, result, layer, zoom, mode, scan, onDraw, onPick }) {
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
    // Canvas pixels per screen pixel, so lines and labels keep one size at every zoom.
    const unit = photo.canvas.width / (target.getBoundingClientRect().width || photo.canvas.width)
    const rect = ({ x, y, w, h }) => () => context.rect(x, y, w, h)
    const segment = ({ x1, y1, x2, y2 }) => () => { context.moveTo(x1, y1); context.lineTo(x2, y2) }
    for (const [name, label, dash] of [['roi', 'Region', []], ['reference', 'Reference', [2, 4]]]) {
      const region = regions[name]
      if (!region) continue
      stroke(context, rect(region), unit, { dash })
      if (!boxes.length) tag(context, label, region.x, region.y + 22 * unit, unit, INK, LIGHT)
    }
    for (const [name, label] of [['ruler', 'Ruler'], ['ruler2', 'Second ruler']]) {
      const line = rulers[name]?.line
      if (!line) continue
      stroke(context, segment(line), unit, { width: 3 })
      tag(context, label, line.x1, line.y1, unit, LIGHT, INK)
    }
    const drawn = boxes.map((box, index) => ({ ...box, number: index + 1, x: box.boxPx.x / photo.scaleX, y: box.boxPx.y / photo.scaleY,
      w: box.boxPx.w / photo.scaleX, h: box.boxPx.h / photo.scaleY }))
    // The current box is drawn last, on top of its neighbours.
    for (const box of drawn.toSorted((a, b) => (a.id === current) - (b.id === current))) {
      const now = box.id === current
      stroke(context, rect(box), unit, now ? { color: WINE, casing: LIGHT, width: 3, dash: box.status === 'pending' ? [7, 5] : [] } : boxStyle[box.status])
      if (box.status === 'rejected') stroke(context, segment({ x1: box.x, y1: box.y, x2: box.x + box.w, y2: box.y + box.h }), unit, boxStyle.rejected)
      if (selected.has(box.id)) for (const [cx, cy] of [[0, 0], [1, 0], [0, 1], [1, 1]]) {
        context.fillStyle = LIGHT
        context.fillRect(box.x + cx * box.w - 5 * unit, box.y + cy * box.h - 5 * unit, 10 * unit, 10 * unit)
        context.fillStyle = INK
        context.fillRect(box.x + cx * box.w - 3 * unit, box.y + cy * box.h - 3 * unit, 6 * unit, 6 * unit)
      }
      if (!now && boxes.length > LABEL_LIMIT) continue
      const text = box.status === 'pending' ? now ? box.number + ' ' + TYPES[box.type] + '?' : String(box.number)
        : box.status === 'approved' ? TYPES[box.type] + ', approved' : 'Rejected'
      const [background, color] = now ? [WINE, LIGHT] : box.status === 'pending' ? [LIGHT, INK] : [box.status === 'approved' ? INK : GRAY, LIGHT]
      tag(context, text, box.x, box.y - 3 * unit, unit, background, color)
    }
    if (scan.running && regions.roi) {
      // Scan line at the worker's reported row position inside the ROI.
      const y = regions.roi.y + regions.roi.h * Math.min(1, Math.max(0, (scan.progress - 0.45) / 0.3))
      stroke(context, segment({ x1: regions.roi.x, y1: y, x2: regions.roi.x + regions.roi.w, y2: y }), unit, { width: 3 })
    }
    if (preview && mode !== 'none') {
      stroke(context, mode === 'ruler' || mode === 'ruler2' ? segment(preview) : rect({ x: Math.min(preview.x1, preview.x2),
        y: Math.min(preview.y1, preview.y2), w: Math.abs(preview.x2 - preview.x1), h: Math.abs(preview.y2 - preview.y1) }), unit, { width: 2 })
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
  return <div className={'lt-stage lt-stage-' + mode} style={{ '--lt-zoom': zoom }}>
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
        if (mode === 'none' || (Math.abs(shape.x2 - shape.x1) < 2 && Math.abs(shape.y2 - shape.y1) < 2)) {
          // A click opens the box under the pointer; with Shift it is selected for the list below.
          const ox = x * photo.scaleX
          const oy = y * photo.scaleY
          const hit = [...boxes].reverse().find(({ boxPx: b }) => ox >= b.x && ox <= b.x + b.w && oy >= b.y && oy <= b.y + b.h)
          if (hit) onPick(hit.id, event.shiftKey)
          draw()
          return
        }
        onDraw(shape)
      }} />
  </div>
}
