import { expect, test } from 'vitest'
import { InspectionInput } from '@waldorf/contracts'
import { planCut, pieceShape } from '../lib/geometry.js'
import { cutPlanSvg } from '../lib/report.js'
import { detectorSettings, nextManualNumber, parseOutline, restoreDetectorSettings, STORES_DETECTOR } from '../lib/support.js'

test('outline text is read, moved to 0, 0 and measured', () => {
  expect(parseOutline(' 10,20 310,20; 10,420\n')).toEqual({ polygonMm: [[0, 0], [300, 0], [0, 400]], wMm: 300, hMm: 400 })
  for (const text of ['', '0,0 1,1', '0,0 a,1 2,2', '0,0 1, 2,2', '0,0,0 1,1 2,2', '0,0 5,0 9,0']) expect(() => parseOutline(text)).toThrow(RangeError)
})

test('scan settings name the optional aids and fit the shared schema', () => {
  const plain = { threshold: 3, minArea: 10, scaleX: 1, scaleY: 1, flattenRadius: 0, chroma: false }
  expect(detectorSettings(plain)).toEqual({ algorithmVersion: 'loomtrace-robust-z-v1', threshold: 3, minArea: 10, analysisScale: 1 })
  const all = detectorSettings({ ...plain, scaleX: 4, scaleY: 3.99, flattenRadius: 128, chroma: true })
  expect(all).toMatchObject({ algorithmVersion: 'loomtrace-robust-z-v1+flat128+chroma', analysisScale: 0.25 })
  expect(all.algorithmVersion.length).toBeLessThanOrEqual(40)
  if (STORES_DETECTOR) expect(InspectionInput.shape.detector.parse(all)).toEqual(all)
  const local = detectorSettings({ ...plain, photoMode: true, flattenRadius: 128, chroma: true })
  expect(local.algorithmVersion).toBe('loomtrace-local-v2+flat128+chroma')
  if (STORES_DETECTOR) expect(InspectionInput.shape.detector.parse(local)).toEqual(local)
})

test('a reopened inspection gets back the settings of its stored scan', () => {
  const cases = [
    { photoMode: false, flattenRadius: 0, chroma: false, threshold: 3, minArea: 10 },
    { photoMode: true, flattenRadius: 0, chroma: true, threshold: 4.5, minArea: 25 },
    { photoMode: true, flattenRadius: 128, chroma: false, threshold: 2, minArea: 1 },
    { photoMode: false, flattenRadius: 16, chroma: true, threshold: 8, minArea: 300 },
  ]
  for (const settings of cases) {
    expect(restoreDetectorSettings(detectorSettings({ ...settings, scaleX: 2, scaleY: 2 }))).toEqual(settings)
  }
  for (const stored of [null, undefined, {}, { algorithmVersion: 'loomtrace-local-v3', threshold: 3, minArea: 10 },
    { algorithmVersion: 'loomtrace-local-v2+flat129', threshold: 3, minArea: 10 },
    { algorithmVersion: 'loomtrace-local-v2', threshold: 0, minArea: 10 },
    { algorithmVersion: 'loomtrace-local-v2', threshold: 3, minArea: 1.5 }]) {
    expect(restoreDetectorSettings(stored)).toBeNull()
  }
})

test('the SVG export draws outlines and escapes names', () => {
  const piece = { id: '<kol>', ...parseOutline('0,0 300,0 0,400'), rotate90: false, grain: 'any' }
  const flat = { id: 'r', wMm: 100, hMm: 50, rotate90: false, grain: 'any' }
  const inspection = { pixelsPerMm: 1, roi: { x: 0, y: 0, w: 1000, h: 1000 }, segment: { widthMm: 1000, lengthMm: 1000, startMm: 0 }, confirmed: [] }
  const list = [piece, flat]
  const { positions } = planCut(inspection, { pieces: list, marginMm: 0 })
  const boxes = positions.map(position => ({ ...pieceShape(list.find(item => item.id === position.pieceId), position), id: position.pieceId }))
  const svg = cutPlanSvg({ widthMm: 1000, lengthMm: 1000, blocked: [], boxes, title: 'x' })
  expect(svg).toContain('<polygon points="0,0 300,0 0,400" fill=')
  expect(svg).toMatch(/<rect x="\d+" y="\d+" width="100" height="50" fill="#BDA16E"/)
  expect(svg).not.toContain('<kol>')
})

test('a manual box in a reopened inspection never reuses a stored ID', () => {
  const ids = list => list.map(id => ({ id }))
  expect(nextManualNumber([])).toBe(1)
  expect(nextManualNumber(ids(['c1', 'manual-1']))).toBe(2)
  expect(nextManualNumber(ids(['manual-2-merged', 'manual-10-split-1', 'manual-3', 'manual-x']))).toBe(11)
})
