import { ClothCanvas } from '../../material/ClothCanvas.jsx'
import { calm } from '../../material/motion.js'

const layers = { top: 'Top', heart: 'Heart', base: 'Base' }
const readable = id => id.charAt(0).toUpperCase() + id.slice(1).replaceAll('-', ' ')

/** Three scent strips, one per layer. A layer without notes stays a blank strip. */
function Blotters({ spec }) {
  return <span className="blotters">{Object.entries(layers).map(([key, label]) => <span key={key} className={'blotter blotter-' + key}>
    <span className="blotter-note">{spec[key][0] ? readable(spec[key][0].noteId) : ''}</span>
    <span className="blotter-dip">{label}</span>
  </span>)}</span>
}

/** Lets the hanger inside an element swing once around its hook. It always comes to rest by itself. */
export function swing(event) {
  const hanging = event.currentTarget.querySelector('.hanging')
  if (event.pointerType !== 'mouse' || calm() || hanging.getAnimations().length) return
  const side = event.clientX < hanging.getBoundingClientRect().left + hanging.clientWidth / 2 ? 1 : -1
  hanging.animate([0, 3.2, -2.2, 1.3, -0.6, 0].map(angle => ({ transform: `rotate(${side * angle}deg)`, easing: 'ease-in-out' })), 1200)
}

/** A saved design on a hanger. The name next to it carries the meaning, so the drawing is decorative. */
export function Hanging({ kind, spec }) {
  return <span aria-hidden="true" className="hanging">
    <svg className="hanger" viewBox="0 0 200 48" preserveAspectRatio="none" fill="none" stroke="currentColor" strokeWidth="4" strokeLinecap="round">
      <path d="M90 14a10 10 0 1 1 14 9c-3 2-4 4-4 9L2 46h196L100 32" />
    </svg>
    {kind === 'fabric' ? <ClothCanvas spec={spec} width={200} height={300} repeat={130} thread={4} folds className="hanging-cloth" /> :
      <Blotters spec={spec} />}
  </span>
}
