import { useEffect, useRef, useState } from 'react'
import { FlatCloth } from './ClothCanvas.jsx'

/**
 * Hanging cloth that fills its positioned parent. Falls back to flat cloth without WebGL.
 * Show only one of these at a time: a page keeps a single WebGL scene.
 * With `lively`, the cloth drops into place once and stirs under the mouse.
 */
export function Drape({ spec, offsets, lighting = 'day', label, lively = false }) {
  const host = useRef(null)
  const drawn = useRef(false)
  const [scene, setScene] = useState(null)
  const [failure, setFailure] = useState('')
  useEffect(() => {
    if (failure) return
    let active = true
    let mounted
    import('./drapeScene.js').then(({ mountDrape }) => {
      if (!active) return
      mounted = mountDrape(host.current, { lively, onFailure: message => { if (active) setFailure(message) } })
      drawn.current = false
      setScene(mounted)
    }).catch(() => { if (active) setFailure('WebGL is unavailable in this browser.') })
    return () => {
      active = false
      mounted?.dispose()
      setScene(null)
    }
  }, [failure, lively])
  useEffect(() => {
    if (!scene) return
    // Drawing the threads takes a moment, so a moving slider draws only its latest value.
    const timer = setTimeout(() => {
      try { scene.update(spec, { lighting, offsets }); drawn.current = true }
      catch { setFailure('The 3D renderer could not use this fabric.') }
    }, drawn.current ? 60 : 0)
    return () => clearTimeout(timer)
  }, [scene, spec, lighting, offsets])
  if (failure) return <>
    <FlatCloth spec={spec} offsets={offsets} label={label} />
    <p role="status" className="cloth-problem">{failure} Showing flat cloth.</p>
  </>
  return <div ref={host} className="cloth-fill" {...(label ? { role: 'img', 'aria-label': label } : { 'aria-hidden': true })} />
}
