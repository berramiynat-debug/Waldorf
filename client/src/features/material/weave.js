const MAX_REPEAT = 32
export const KNITS = ['jersey', 'rib', 'purl']
const knitDrafts = {
  jersey: { rows: 1, cols: 1, cells: [1] },
  rib: { rows: 1, cols: 2, cells: [1, 0] },
  purl: { rows: 2, cols: 1, cells: [1, 0] },
}

const modulo = (value, divisor) => ((value % divisor) + divisor) % divisor

function validateSize(rows, cols) {
  if (![rows, cols].every(size => Number.isInteger(size) && size >= 1 && size <= MAX_REPEAT)) {
    throw new RangeError('Use repeat dimensions between 1 and 32.')
  }
}

function gcd(a, b) {
  while (b) [a, b] = [b, a % b]
  return a
}

export function wovenRepeat(kind, rows, cols, step = 1) {
  validateSize(rows, cols)
  if (kind === 'plain' && (rows % 2 || cols % 2)) throw new RangeError('Plain weave needs an even repeat on both axes.')
  if (kind === 'twill' && (cols < 3 || !Number.isInteger(step) || step < 1 || step >= cols ||
    (rows * step) % cols !== 0)) throw new RangeError('The twill step must close across the repeat.')
  if (kind === 'satin' && (rows !== cols || cols < 5 || !Number.isInteger(step) || step < 2 ||
    step >= cols - 1 || gcd(step, cols) !== 1)) {
    throw new RangeError('Use a square satin repeat of at least 5 and a coprime, non-adjacent step.')
  }
  const lifts = {
    plain: (r, c) => (r + c) % 2,
    twill: (r, c) => Number(modulo(c - r * step, cols) < Math.ceil(cols / 2)),
    satin: (r, c) => Number(c !== (r * step) % cols),
    custom: () => 0,
  }
  if (!Object.hasOwn(lifts, kind)) throw new RangeError('Unknown woven construction.')
  return { rows, cols, cells: Array.from({ length: rows * cols }, (_, i) =>
    lifts[kind](Math.floor(i / cols), i % cols)) }
}

export function knitRepeat(variant) {
  if (!Object.hasOwn(knitDrafts, variant)) throw new RangeError('Unknown knit schematic.')
  return structuredClone(knitDrafts[variant])
}

export function readKnit(weave) {
  return KNITS.find(kind => {
    const repeat = knitDrafts[kind]
    return repeat.rows === weave.rows && repeat.cols === weave.cols && repeat.cells.every((cell, i) => cell === weave.cells[i])
  }) ?? null
}

export function withRepeat(weave, repeat) {
  return { ...repeat, warpColor: weave.warpColor, weftColor: weave.weftColor }
}
