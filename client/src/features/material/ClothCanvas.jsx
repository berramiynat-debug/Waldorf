import { useEffect, useRef, useState } from 'react'
import { calm, weaveOver } from './motion.js'
import './cloth.css'

/** Small cloth of a fixed drawing size. It is drawn once it comes near the screen. Without a label it is decorative. */
export function ClothCanvas({ spec, width, height, label, className = '', ...look }) {
  const ref = useRef(null)
  const [near, setNear] = useState(false)
  const key = JSON.stringify([spec, look])
  useEffect(() => {
    const observer = new IntersectionObserver(entries => {
      if (!entries.some(entry => entry.isIntersecting)) return
      setNear(true)
      observer.disconnect()
    }, { rootMargin: '200px' })
    observer.observe(ref.current)
    return () => observer.disconnect()
  }, [])
  useEffect(() => {
    if (!near) return
    let active = true
    const [fabric, options] = JSON.parse(key)
    import('./paintCloth.js').then(({ paintCloth }) => {
      if (active) paintCloth(ref.current, fabric, { ...options, width, height })
    }).catch(() => { /* An empty swatch still has its name beside it. */ })
    return () => { active = false }
  }, [near, key, width, height])
  return <canvas ref={ref} width={width} height={height} className={'cloth ' + className}
    {...(label ? { role: 'img', 'aria-label': label } : { 'aria-hidden': true })} />
}

/** Flat cloth that fills its positioned parent. With `weaves`, a changed fabric is woven over the old one. */
export function FlatCloth({ spec, offsets, label, repeat = 420, thread = 4, folds = false, weaves = false }) {
  const ref = useRef(null)
  const drawn = useRef({ key: '', at: 0 })
  const [error, setError] = useState('')
  useEffect(() => {
    let active = true
    let observer
    let stop
    const key = JSON.stringify([spec.pattern, spec.weave, spec.structure])
    import('./paintCloth.js').then(({ paintCloth }) => {
      if (!active) return
      const host = ref.current.parentElement
      observer = new ResizeObserver(() => {
        const { clientWidth: width, clientHeight: height } = host
        if (!width || !height) return
        try {
          const canvas = ref.current
          const look = { width, height, repeat, thread, offsets, folds }
          const last = drawn.current
          drawn.current = { key, at: performance.now() }
          stop?.()
          // A moving slider changes the cloth many times a second, so only a single change is woven in.
          if (weaves && last.key && last.key !== key && drawn.current.at - last.at > 400 && !calm()) {
            const next = document.createElement('canvas')
            paintCloth(next, spec, look)
            if (next.width === canvas.width && next.height === canvas.height) {
              stop = weaveOver(canvas, next)
              setError('')
              return
            }
          }
          paintCloth(canvas, spec, look)
          setError('')
        } catch (problem) { setError(problem.message) }
      })
      observer.observe(host)
    }).catch(() => { if (active) setError('Canvas could not be loaded.') })
    return () => { active = false; stop?.(); observer?.disconnect() }
  }, [spec, offsets, repeat, thread, folds, weaves])
  return <>
    <canvas ref={ref} className="cloth cloth-fill" hidden={Boolean(error)}
      {...(label ? { role: 'img', 'aria-label': label } : { 'aria-hidden': true })} />
    {error && <p role="status" className="cloth-problem">{error}</p>}
  </>
}
