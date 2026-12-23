import { wovenRepeat } from '../material/weave.js'

const [red, pink, navy, blue, lilac] = ['#7A2A41', '#D9A5B2', '#33344F', '#8C9DB8', '#B794B8']

/** The striped cloth of the house. It decorates the Maison and the sign-in pages and is nobody's design. */
export const houseCloth = {
  structure: 'twill',
  weave: { ...wovenRepeat('twill', 4, 4, 1), warpColor: red, weftColor: '#4A2234' },
  pattern: { kind: 'stripe', scale: 1, angleDeg: 0, repeat: 1, colors: [
    red, red, pink, red, red, pink, red, red, red, red, navy, navy, navy, navy, blue, navy, navy, navy,
    lilac, lilac, lilac, red, red, red, red, red, red, red, red, red, red, red] },
}
