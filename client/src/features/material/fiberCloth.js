import { wovenRepeat } from './weave.js'

const plain = wovenRepeat('plain', 2, 2)
const twill = wovenRepeat('twill', 4, 4, 1)
const satin = wovenRepeat('satin', 5, 5, 2)

// Color, weave and thread width in pixels. They tell fibers apart and are not measurements.
const looks = {
  cotton: ['#E8E2D8', plain, 4], linen: ['#C6B083', plain, 5], wool: ['#4B4853', twill, 5], silk: ['#DDB4BF', satin, 4],
  hemp: ['#8C8B57', plain, 5], jute: ['#B07B3C', plain, 8], ramie: ['#D7DED6', plain, 4], viscose: ['#7C233F', satin, 4],
  lyocell: ['#9DB094', twill, 4], modal: ['#B1A0BA', twill, 4], polyester: ['#26364F', plain, 4],
  elastane: ['#8C9DB8', plain, 4], nylon: ['#BDA16E', plain, 4], acrylic: ['#BCA58D', twill, 5],
}
const others = ['#8C9DB8', '#A1AD98', '#C9A3AE', '#BCA58D', '#B1A0BA']

/** Fibers added to the library later keep one steady color each. */
export function fiberLook(id) {
  if (Object.hasOwn(looks, id)) return { color: looks[id][0], weave: looks[id][1], thread: looks[id][2] }
  const sum = Array.from(id).reduce((total, char) => total + char.charCodeAt(0), 0)
  return { color: others[sum % others.length], weave: plain, thread: 4 }
}

export function fiberCloth(id) {
  const { color, weave } = fiberLook(id)
  return { structure: 'other', weave: { ...weave, warpColor: color, weftColor: color },
    pattern: { kind: 'solid', colors: [color], scale: 1, angleDeg: 0, repeat: 1 } }
}
