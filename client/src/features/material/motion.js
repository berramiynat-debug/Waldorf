/** True when the reader asked the system for less motion. Every cloth movement checks it first. */
export const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches

/** Flashes a label red so the eye finds it. Three flashes in two seconds stay under the photosensitivity limit. */
export function flash(element) {
  if (!calm()) element.animate([{}, { background: '#8C1D2F', color: '#FFFFFF', offset: 0.5 }, {}], { duration: 650, iterations: 3, easing: 'ease-in-out' })
}

export const WEAVE_MS = 700
export const WEAVE_ROWS = 48
/** How many rows are being woven at the same moment. */
export const WEAVE_TRAIL = 9

/** Share of one weft row that is already woven. Rows start one after another from the top. */
export const rowProgress = (row, progress) => Math.max(0, Math.min(1, (progress * (WEAVE_ROWS + WEAVE_TRAIL) - row) / WEAVE_TRAIL))

/** Weaves the next cloth over the drawn one, row by row from alternating sides. Returns a function that stops it. */
export function weaveOver(canvas, next) {
  const context = canvas.getContext('2d')
  const { width, height } = canvas
  let start = null
  let frame = requestAnimationFrame(function draw(now) {
    start ??= now
    const progress = Math.min(1, (now - start) / WEAVE_MS)
    for (let row = 0; row < WEAVE_ROWS; row += 1) {
      const top = Math.round(row * height / WEAVE_ROWS)
      const tall = Math.round((row + 1) * height / WEAVE_ROWS) - top
      const wide = Math.round(width * rowProgress(row, progress))
      const left = row % 2 ? width - wide : 0
      if (wide && tall) context.drawImage(next, left, top, wide, tall, left, top, wide, tall)
    }
    if (progress < 1) frame = requestAnimationFrame(draw)
  })
  return () => cancelAnimationFrame(frame)
}
