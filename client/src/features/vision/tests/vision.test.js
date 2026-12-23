import { describe, expect, test } from 'vitest'
import { parseComposition, validateShell } from '../composition.js'
import { extractPalette, kmeansPalette, normalizePalette } from '../palette.js'
import { readStyleProposal, requestMirror } from '../mirror.js'
import { applyPatternToDraft, labelHandoff, paletteHandoff } from '../handoff.js'

// Test-only alias list in the shape of GET /library fibres (subset of the published IDs).
const fibers = [
  { id: 'cotton', name: 'Cotton', synonyms: ['pamuk'] },
  { id: 'polyester', name: 'Polyester', synonyms: ['poliester'] },
  { id: 'viscose', name: 'Viscose', synonyms: ['viskon', 'viskoz', 'rayon'] },
  { id: 'elastane', name: 'Elastane', synonyms: ['elastan', 'spandex'] },
  { id: 'wool', name: 'Wool', synonyms: ['yün'] },
  { id: 'polyamide', name: 'Polyamide', synonyms: ['poliamid', 'nylon'] },
]

describe('label parsing vectors (G-T05)', () => {
  test('Turkish shell and lining with prefix percentages and dotted capitals', () => {
    const parts = parseComposition('ANA KUMAŞ: %60 PAMUK, %40 POLİESTER\nASTAR: %100 VİSKON', fibers)
    expect(parts.shell.map(({ fiberId, pct }) => ({ fiberId, pct }))).toEqual([{ fiberId: 'cotton', pct: 60 }, { fiberId: 'polyester', pct: 40 }])
    expect(parts.lining.map(row => [row.fiberId, row.pct, row.line])).toEqual([['viscose', 100, 1]])
  })
  test('English suffix percentages, decimals with comma, filling and unknown terms', () => {
    const parts = parseComposition('Shell: 97,5% cotton 2,5% elastane\nFilling: 80% down 20% feather', fibers)
    expect(parts.shell.map(row => [row.fiberId, row.pct])).toEqual([['cotton', 97.5], ['elastane', 2.5]])
    expect(parts.filling.map(row => [row.label, row.fiberId])).toEqual([['down', null], ['feather', null]])
  })
  test('manual correction and exact 100% validation: 99% is invalid, nothing is inferred', () => {
    expect(() => validateShell([{ fiberId: 'cotton', pct: 60 }, { fiberId: 'polyester', pct: 39 }], fibers)).toThrow(/exactly 100/)
    expect(() => validateShell([{ fiberId: 'cotton', pct: 60 }, { fiberId: null, pct: 40 }], fibers)).toThrow(/fibre/)
    expect(() => validateShell([{ fiberId: 'cotton', pct: 50 }, { fiberId: 'cotton', pct: 50 }], fibers)).toThrow(/unique/)
    expect(validateShell([{ fiberId: 'cotton', pct: 60 }, { fiberId: 'polyester', pct: 40 }], fibers)).toHaveLength(2)
  })
  test('label handoff needs explicit review and uses Cemre’s version 1 payload', () => {
    const shell = [{ fiberId: 'wool', pct: 70 }, { fiberId: 'polyamide', pct: 30 }]
    expect(() => labelHandoff(shell, fibers, 'Care label', false)).toThrow(/reviewed/)
    expect(labelHandoff(shell, fibers, 'Care label', true)).toEqual({ kind: 'label',
      payload: { version: 1, reviewed: true, sourceRef: 'Care label', composition: shell } })
  })
})

function image() {
  const rgba = new Uint8ClampedArray(100 * 100 * 4)
  for (let p = 0; p < 10000; p++) {
    const color = p < 6000 ? [53, 76, 65] : p < 9000 ? [189, 161, 110] : [104, 31, 53]
    rgba.set([...color, p % 97 === 0 ? 0 : 255], p * 4)
  }
  return rgba
}

describe('Chromatic Extraction', () => {
  test('deterministic palette with proportions and transparent pixels ignored', () => {
    const first = kmeansPalette(image(), 5, 20)
    expect(kmeansPalette(image(), 5, 20)).toEqual(first)
    expect(first.map(color => color.hex)).toEqual(['#354C41', '#BDA16E', '#681F35'])
    expect(first[0].proportion).toBeGreaterThan(0.59)
    expect(first.reduce((sum, color) => sum + color.proportion, 0)).toBeCloseTo(1, 10)
    expect(extractPalette(new Uint8ClampedArray(8))).toEqual([])
    expect(() => kmeansPalette(image(), 5, 21)).toThrow(/iterations/)
  })
  test('edited palettes are renormalized for the Fabric Lab handoff', () => {
    const normalized = normalizePalette([{ hex: '#a1ad98', proportion: 0.3 }, { hex: '#354C41', proportion: 0.3 }, { hex: 'bad', proportion: 1 }])
    expect(normalized).toEqual([{ hex: '#A1AD98', proportion: 0.5 }, { hex: '#354C41', proportion: 0.5 }])
    const handoff = paletteHandoff([{ hex: '#111111', proportion: 1 / 3 }, { hex: '#222222', proportion: 1 / 3 }, { hex: '#333333', proportion: 1 / 3 }], 'ref')
    expect(Math.abs(handoff.payload.colors.reduce((sum, c) => sum + c.proportion, 0) - 1)).toBeLessThan(0.005)
    expect(() => paletteHandoff([], 'ref')).toThrow(/at least one/)
  })
})

describe('The Mirror', () => {
  const dataUrl = 'data:image/jpeg;base64,/9j/4AAQ'
  test('no request without consent; a consented call goes only to /dorota without a data URL prefix', async () => {
    const calls = []
    const api = async (path, options) => { calls.push([path, options]); return {} }
    await expect(requestMirror({ api, consent: false, imageBase64: dataUrl })).rejects.toThrow(/consent/)
    expect(calls).toHaveLength(0)
    await requestMirror({ api, consent: true, imageBase64: dataUrl })
    expect(calls[0][0]).toBe('/dorota')
    expect(calls[0][1].body).toMatchObject({ consentImage: true, imageBase64: '/9j/4AAQ', context: { feature: 'mirror' } })
    await expect(requestMirror({ api, consent: true, imageBase64: 'https://example.test/a.jpg' })).rejects.toThrow(/Invalid/)
  })
  test('quota/unavailable errors propagate for manual mode and proposals are sanitized', async () => {
    const quota = Object.assign(new Error('Too many requests.'), { status: 429, code: 'RATE_LIMIT' })
    await expect(requestMirror({ api: async () => { throw quota }, consent: true, imageBase64: dataUrl })).rejects.toMatchObject({ status: 429 })
    expect(readStyleProposal({ proposals: [{ tool: 'extractStyle', args: { pattern: 'plaid', category: 'Blazer', styleTags: ['preppy', 'preppy', '<b>x</b>'],
      composition: [{ fiberId: 'wool', pct: 100 }] } }] })).toEqual({ pattern: 'plaid', category: 'Blazer', styleTags: ['preppy'] })
    expect(readStyleProposal({ proposals: [{ tool: 'saveDesign', args: { pattern: 'plaid' } }] })).toBeNull()
    expect(readStyleProposal({ styleSuggestion: { pattern: 'tartan' } })).toBeNull()
  })
  test('a pattern suggestion updates the shared fabric draft only when one exists', () => {
    const calls = []
    const setDraft = (kind, spec) => calls.push([kind, spec])
    expect(() => applyPatternToDraft(null, setDraft, 'dot')).toThrow(/draft/)
    const draft = { pattern: { kind: 'solid', colors: ['#A1AD98'], scale: 1, angleDeg: 0, repeat: 1 }, composition: [{ fiberId: 'cotton', pct: 100 }] }
    applyPatternToDraft(draft, setDraft, 'dot')
    expect(calls).toEqual([['fabric', { ...draft, pattern: { ...draft.pattern, kind: 'dot' } }]])
  })
})

test.each([
  '%60 Pamuk %40 Polyester', '60% Pamuk 40% Polyester', 'Pamuk %60 Polyester %40',
  'Pamuk 60% Polyester 40%', 'Cotton 60% Polyester 40%', '60% Cotton 40% Polyester',
  'ANA KUMAŞ: %60 PAMUK %40 POLYESTER', 'Pamuk %60, Polyester %40', 'Cotton: 60% / Polyester: 40%',
])('preserves fibre order in %s', text => {
  expect(parseComposition(text, fibers).shell.map(r => [r.fiberId, r.pct])).toEqual([['cotton', 60], ['polyester', 40]])
})

test('multiline labels keep source offsets including decomposed Turkish accents', () => {
  const lines = ['%60,5 Pamuk %39.5 Polyester', 'ASTAR: %100 VİSKON', 'DOLGU: %100 YÜN', 'Trim: Yu\u0308n %30, Pamuk %70']
  const parts = parseComposition(lines.join('\r\n'), fibers)
  expect(parts.shell.map(r => r.pct)).toEqual([60.5, 39.5])
  expect(parts.lining[0]).toMatchObject({ line: 1, fiberId: 'viscose', pct: 100 })
  expect(parts.filling[0]).toMatchObject({ line: 2, fiberId: 'wool', pct: 100 })
  expect(parts.trim.map(r => lines[r.line].slice(...r.span))).toEqual(['Yu\u0308n %30', 'Pamuk %70'])
})

test.each(['-100% Cotton', 'Cotton %-100', 'Pamuk %0 Polyester %100', '%1O0 cotton',
  '99% cotton', '101% cotton', '%60 Pamuk %40 Pamuk', 'Cotton %60 Polyester %40 Wool',
  'Cotton 100% Polyester', '100% cott0n', '100% wool cotton'])('does not accept uncertain or invalid %s', text => {
  expect(() => validateShell(parseComposition(text, fibers).shell, fibers)).toThrow()
})

test.each(['100% cotton %4O polyester', '100% cotton %4O', '100% cotton / unknown', '−100% Cotton',
  'Cotton - 100%', '%100 Pamuk %', '100% cotton + yak'])('OCR ambiguity stays unresolved in %s', text => {
  expect(() => validateShell(parseComposition(text, fibers).shell, fibers)).toThrow()
})
