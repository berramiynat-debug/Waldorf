import { useEffect, useRef, useState } from 'react'

export default function Swatch({ spec, offsets, zoom = 1, label = 'Current fabric repeat' }) {
  const ref = useRef(null)
  const [error, setError] = useState('')
  useEffect(() => {
    let active = true
    let frame
    import('./texture.js').then(({ drawTile, drawRepeat }) => {
      if (!active) return
      frame = requestAnimationFrame(() => {
        if (!active) return
        try {
          const dpr = Math.min(2, window.devicePixelRatio || 1)
          drawRepeat(ref.current, drawTile(spec, { size: 192, offsets }), { zoom, size: Math.round(320 * dpr) })
          setError('')
        } catch (problem) { setError(problem.message) }
      })
    }).catch(() => { if (active) setError('Canvas could not be loaded.') })
    return () => { active = false; if (frame !== undefined) cancelAnimationFrame(frame) }
  }, [spec, offsets, zoom])
  return <div className="material-swatch">
    <canvas ref={ref} role="img" aria-label={label} hidden={Boolean(error)} />
    {error && <p role="status">{error}</p>}
  </div>
}
