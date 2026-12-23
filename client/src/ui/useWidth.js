import { useEffect, useState } from 'react'

/** Ref and measured width of an element, so a chart can draw its text in real pixels at every screen size. */
export function useWidth(initial = 700) {
  const [element, ref] = useState(null)
  const [width, setWidth] = useState(initial)
  useEffect(() => {
    if (!element) return
    const observer = new ResizeObserver(([entry]) => setWidth(Math.max(280, Math.round(entry.contentRect.width))))
    observer.observe(element)
    return () => observer.disconnect()
  }, [element])
  return [ref, width]
}
