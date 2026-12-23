import { drawCloth } from '../features/material/cloth.js'

// Twelve warp threads per room, from the outer edge to the page.
const [bordeaux, navy, park, sage, lilac, blue, sand, natural] =
  ['#681F35', '#26364F', '#354C41', '#A1AD98', '#B1A0BA', '#8C9DB8', '#BCA58D', '#E6DFD6']
const threads = {
  sage: [sage, sage, sage, sage, park, sage, bordeaux, sage, sage, natural, sage, natural],
  park: [park, park, park, park, sage, park, sand, park, park, natural, sage, natural],
  bordeaux: [bordeaux, bordeaux, bordeaux, bordeaux, lilac, bordeaux, navy, sand, bordeaux, natural, sand, natural],
  navy: [navy, navy, navy, navy, blue, navy, sand, navy, navy, natural, sage, natural],
}
const woven = new Map()

/** Image URL of the woven edge for one group of rooms. Each edge is drawn once. */
export function weaveSelvedge(room, across) {
  const key = room + across
  if (!woven.has(key)) {
    const colors = threads[room]
    woven.set(key, drawCloth({
      structure: 'plain', weave: { rows: 2, cols: 2, cells: [0, 1, 1, 0], warpColor: colors[0], weftColor: colors[0] },
      pattern: { kind: 'stripe', colors, scale: 1, angleDeg: across ? 90 : 0, repeat: 1 },
    }, { size: 96, threadPx: 8, slub: 0.05 }).toDataURL())
  }
  return woven.get(key)
}
