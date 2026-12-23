import { defectLengthMm, defectPoints } from './geometry.js'

/** ID of the next undecided box after the given one, going round once. Null when every box is decided. */
export function nextPending(boxes, id) {
  const from = boxes.findIndex(box => box.id === id)
  for (let i = 1; i <= boxes.length; i++) {
    const box = boxes[(from + i + boxes.length) % boxes.length]
    if (box.status === 'pending' && box.id !== id) return box.id
  }
  return null
}

/** Points this box would add under the source profile. Null without a scale or a profile. */
export function pointsIfApproved(box, pixelsPerMm, profile) {
  if (!pixelsPerMm || !profile) return null
  return defectPoints(box.type, defectLengthMm(box.boxPx, pixelsPerMm), profile)
}

/** Review shortcut for a key press, or null. Fields keep their own keys; a held key never decides twice. */
export function reviewKey({ key, repeat, ctrlKey, metaKey, altKey, target }) {
  if (ctrlKey || metaKey || altKey) return null
  const field = target?.closest?.('input, select, textarea, [contenteditable="true"]')
  const choice = field?.type === 'radio'
  if (field && !choice) return null
  const letter = key.toLowerCase()
  if (letter === 'a' || letter === 'r') return repeat ? null : letter === 'a' ? 'approve' : 'reject'
  // Arrow keys belong to a focused type choice.
  if (choice) return null
  if (key === 'ArrowRight' || key === 'ArrowDown') return 'next'
  if (key === 'ArrowLeft' || key === 'ArrowUp') return 'previous'
  return null
}
