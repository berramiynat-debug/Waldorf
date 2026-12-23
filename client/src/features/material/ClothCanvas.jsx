import { useEffect, useRef, useState } from 'react'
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

/** Flat cloth that fills its positioned parent. */
export function FlatCloth({ spec, offsets, label, repeat = 420, thread = 4, folds = false }) {
  const ref = useRef(null)
  const [error, setError] = useState('')
  useEffect(() => {
    let active = true
    let observer
    import('./paintCloth.js').then(({ paintCloth }) => {
      if (!active) return
      const host = ref.current.parentElement
      observer = new ResizeObserver(() => {
        const { clientWidth: width, clientHeight: height } = host
        if (!width || !height) return
        try {
          paintCloth(ref.current, spec, { width, height, repeat, thread, offsets, folds })
          setError('')
        } catch (problem) { setError(problem.message) }
      })
      observer.observe(host)
    }).catch(() => { if (active) setError('Canvas could not be loaded.') })
    return () => { active = false; observer?.disconnect() }
  }, [spec, offsets, repeat, thread, folds])
  return <>
    <canvas ref={ref} className="cloth cloth-fill" hidden={Boolean(error)}
      {...(label ? { role: 'img', 'aria-label': label } : { 'aria-hidden': true })} />
    {error && <p role="status" className="cloth-problem">{error}</p>}
  </>
}
