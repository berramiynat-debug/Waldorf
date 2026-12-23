import { useEffect, useRef } from 'react'

/** Woven strip on the left edge of a page, or along the top on a phone. */
export function Selvedge({ room }) {
  const ref = useRef(null)
  useEffect(() => {
    let active = true
    const phone = matchMedia('(max-width: 48rem)')
    // Without canvas the strip keeps its plain room color.
    const draw = () => import('./weaveSelvedge.js').then(({ weaveSelvedge }) => {
      if (active) ref.current.style.backgroundImage = 'url(' + weaveSelvedge(room, phone.matches) + ')'
    }).catch(() => {})
    draw()
    phone.addEventListener('change', draw)
    return () => { active = false; phone.removeEventListener('change', draw) }
  }, [room])
  return <div ref={ref} className="selvedge" aria-hidden="true" />
}
