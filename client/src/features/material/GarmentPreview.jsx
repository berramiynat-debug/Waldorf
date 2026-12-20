import { useEffect, useRef, useState } from 'react'
import { Button } from '../../ui/index.jsx'
import './material.css'

const silhouettes = {
  dress: 'M66 15 49 20 35 46 48 56 57 45 58 78 32 154 108 154 82 78 83 45 92 56 105 46 91 20 74 15 70 28Z',
  blazer: 'M64 16 47 20 35 31 20 105 37 110 50 56 53 118 87 118 90 56 103 110 120 105 105 31 93 20 76 16 70 32Z',
  skirt: 'M49 53 90 53 108 144 32 144Z',
}

function Silhouette({ spec, modelId, offsets }) {
  const canvas = useRef(null)
  const [error, setError] = useState('')
  useEffect(() => {
    if (!Object.hasOwn(silhouettes, modelId)) return
    let active = true
    import('./texture.js').then(({ drawTile }) => {
      if (!active) return
      const context = canvas.current.getContext('2d')
      if (!context) throw new Error('Canvas is unavailable.')
      const tile = drawTile(spec, { size: 128, offsets, boundedLegacy: true })
      const path = new Path2D(silhouettes[modelId])
      context.clearRect(0, 0, 280, 340)
      context.save()
      context.scale(2, 2)
      const pattern = context.createPattern(tile, 'repeat')
      pattern.setTransform(new DOMMatrix().scale(0.38))
      context.fillStyle = pattern
      context.fill(path)
      context.strokeStyle = '#bda16e'
      context.stroke(path)
      context.restore()
      setError('')
    }).catch(() => { if (active) setError('The 2D canvas is unavailable.') })
    return () => { active = false }
  }, [spec, offsets, modelId])
  if (!Object.hasOwn(silhouettes, modelId)) return <p role="status">This garment model is unavailable.</p>
  return <>{error && <p role="status">{error}</p>}
    <canvas className="material-silhouette" ref={canvas} hidden={Boolean(error)} width="280" height="340" role="img"
      aria-label={'2D ' + modelId + ' silhouette in the current fabric'} /></>
}

export function GarmentPreview({ spec, modelId = spec?.modelId, lighting = 'day', camera, interactive = true, offsets }) {
  const host = useRef(null)
  const drag = useRef(null)
  const [flat, setFlat] = useState(false)
  const [attempt, setAttempt] = useState(0)
  const [engine, setEngine] = useState(null)
  const [failure, setFailure] = useState('')
  const [angle, setAngle] = useState(0)
  const [zoom, setZoom] = useState(1)
  const known = Object.hasOwn(silhouettes, modelId) && Boolean(spec)
  const use3d = known && !flat && !failure

  useEffect(() => {
    if (!use3d) return
    let active = true
    let mounted
    import('./garmentScene.js').then(({ mountGarment }) => {
      if (!active) return
      mounted = mountGarment(host.current, { onFailure: message => { if (active) setFailure(message) } })
      setEngine({ renderer: mounted, attempt })
    }).catch(() => { if (active) setFailure('WebGL is unavailable in this browser.') })
    return () => {
      active = false
      mounted?.dispose()
      setEngine(null)
    }
  }, [use3d, attempt])

  useEffect(() => {
    if (!use3d || !engine || engine.attempt !== attempt) return
    try { engine.renderer.update(spec, { modelId, lighting, offsets }) }
    catch { setFailure('The 3D renderer could not use this fabric.') }
  }, [use3d, attempt, engine, spec, modelId, lighting, offsets])

  useEffect(() => {
    if (use3d && engine) engine.renderer.camera(angle, zoom)
  }, [use3d, engine, angle, zoom])

  if (!known) return <p role="status">Choose an available garment model and valid fabric pattern.</p>
  return <div className="material-garment stack" data-camera={camera}>
    <div className="material-garment-stage">
      {use3d ? <div ref={host} className="material-webgl" role="img"
        aria-label={engine ? '3D ' + modelId + ' garment preview' : 'Loading garment preview'}
        onPointerDown={interactive ? event => {
          drag.current = event.clientX
          event.currentTarget.setPointerCapture(event.pointerId)
        } : undefined}
        onPointerMove={interactive ? event => {
          if (drag.current === null) return
          const distance = event.clientX - drag.current
          drag.current = event.clientX
          setAngle(value => value + distance * 0.018)
        } : undefined}
        onLostPointerCapture={() => { drag.current = null }} /> :
        <Silhouette spec={spec} modelId={modelId} offsets={offsets} />}
    </div>
    <p role="status">{failure ? failure + ' Showing the 2D garment.' : flat ? '2D garment schematic.' :
      engine ? '3D garment proxy. Repeat scale is a visual approximation.' : 'Preparing the garment.'}</p>
    {interactive && <div className="actions">
      {use3d && engine && <>
        <Button variant="quiet" onClick={() => setAngle(value => value - Math.PI / 8)}>Rotate left</Button>
        <Button variant="quiet" onClick={() => setAngle(value => value + Math.PI / 8)}>Rotate right</Button>
        <label>Zoom <input type="range" min="0.75" max="1.45" step="0.05" value={zoom} onChange={event => setZoom(Number(event.target.value))} /></label>
        <Button variant="quiet" onClick={() => { setAngle(0); setZoom(1) }}>Reset view</Button>
      </>}
      <Button variant="quiet" onClick={() => {
        if (failure) { setFailure(''); setFlat(false); setAttempt(value => value + 1) }
        else setFlat(value => !value)
      }}>{use3d ? 'Use 2D view' : 'Try 3D view'}</Button>
    </div>}
  </div>
}
