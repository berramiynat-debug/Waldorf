import { hasModifiedComposition } from '@waldorf/contracts'
import { api } from '../services/apiClient.js'

let embeddedFont

async function font() {
  if (embeddedFont) return embeddedFont
  const response = await fetch('/fonts/NotoSans-Regular.ttf')
  if (!response.ok) throw new Error('The licensed PDF font is unavailable.')
  const bytes = new Uint8Array(await response.arrayBuffer())
  let binary = ''
  for (let index = 0; index < bytes.length; index += 8192) {
    binary += String.fromCharCode(...bytes.subarray(index, index + 8192))
  }
  embeddedFont = btoa(binary)
  return embeddedFont
}

async function travelPlanLines({ id, revisionId }) {
  try {
    const plan = await api('/climate/plans/' + id + '/revisions/' + revisionId + '/passport')
    const coverage = Number.isFinite(plan.coverage?.ratio) ? (plan.coverage.ratio * 100).toFixed(0) + '% of needs covered' : 'Coverage unavailable'
    const items = plan.items.map(item => (item.name ?? item.id) + ' (' + item.slot + ', ' + (item.owned ? 'owned' : 'not owned') + ')')
    return [
      'Travel plan ' + plan.name + ' · v' + plan.version + ' · ' + (plan.destination ?? 'Destination unreported') + ' · ' +
        plan.startDate + ' to ' + plan.endDate,
      'Travel plan ID ' + plan.planId + ' · Revision ID ' + plan.revisionId,
      'Packing suggestion · ' + (items.join(', ') || 'No items') + ' · ' + coverage,
      plan.forecast ? 'Forecast at planning · ' + plan.forecast.fetchedAt + ' · ' + plan.forecast.attribution : 'Forecast at planning · Unavailable',
      plan.limitations,
    ]
  } catch (error) {
    if (![0, 404, 408, 429, 503].includes(error.status)) throw error
    return ['Travel plan ' + id + ' · Unavailable at export']
  }
}

async function analysisLine(reference) {
  if (reference.kind === 'travelPlan') return travelPlanLines(reference)
  const { kind, id } = reference
  const inspection = kind === 'inspection'
  const label = inspection ? 'Inspection' : 'Cut plan'
  try {
    const item = await api((inspection ? '/inspections/' : '/cut-plans/') + id)
    if (!inspection) return label + ' ' + id + ' · ' + (item.utilization * 100).toFixed(1) +
      '% used · ' + item.unplaced.length + ' unplaced · ' + item.algorithmVersion
    const score = item.result ? item.result.score100.toFixed(2) + ' points per 100 yd² · ' +
      item.result.grade + ' · ' + item.profileVersion : 'Not scored'
    return label + ' ' + id + ' · ' + item.rollId + ' · ' + score + ' · ' + item.updatedAt
  } catch (error) {
    if (![0, 404, 408, 429, 503].includes(error.status)) throw error
    return label + ' ' + id + ' · Unavailable at export'
  }
}

export async function downloadWaldorfPdf(title, entries) {
  const { jsPDF } = await import('jspdf')
  const pdf = new jsPDF({ unit: 'mm', format: 'a4', compress: true })
  pdf.addFileToVFS('NotoSans-Regular.ttf', await font())
  pdf.addFont('NotoSans-Regular.ttf', 'NotoSans', 'normal')
  pdf.setFont('NotoSans')
  let y

  function page() {
    pdf.setFillColor('#C9A3AE')
    pdf.rect(0, 0, 210, 297, 'F')
    pdf.setFillColor('#26364F')
    pdf.rect(0, 0, 210, 35, 'F')
    pdf.setTextColor('#F1E6D9')
    pdf.setFontSize(19)
    pdf.text(title, 16, 22)
    pdf.setTextColor('#211C22')
    y = 46
  }
  function line(value, size = 10) {
    pdf.setFontSize(size)
    const step = size === 15 ? 7 : 5.5
    for (const text of pdf.splitTextToSize(String(value), 176)) {
      if (y > 277) {
        pdf.addPage()
        page()
        pdf.setFontSize(size)
      }
      pdf.text(text, 16, y)
      y += step
    }
  }
  function revision(label, rev) {
    if (!rev) return
    line(label + ': ' + rev.snapshot.name + ' · v' + rev.version + ' · ' + rev.createdAt)
    if (rev.designId) line('Design ID ' + rev.designId)
    if (rev.id) line('Revision ID ' + rev.id)
    const spec = rev.snapshot.spec
    if (rev.snapshot.kind === 'fabric') {
      const composition = parts => parts.map(row => row.pct + '% ' + row.fiberId).join(', ')
      line('Design composition · ' + composition(spec.composition))
      line('Design specification · ' + spec.structure + ' · ' + spec.pattern.kind + ' · ' + spec.pattern.colors.join(', '))
      line('User-specified target mass · ' + (spec.targetGsm === null ? 'Unreported' : spec.targetGsm + ' g/m²'))
      line('Measured mass · Unreported')
      line('Intended use · ' + (spec.use ?? 'Unreported'))
      if (spec.catalogOrigin) {
        const { productId, dataVersion, source, composition: observed } = spec.catalogOrigin
        line('Archived product ID ' + productId + ' · Source version ' + dataVersion)
        line('Verified source shell · ' + composition(observed))
        if (hasModifiedComposition(spec)) line('Composition modified from the archived product.')
        line('Shell provenance · ' + source.provider + ' · ' + source.fetchedAt + ' · ' + source.license)
        if (source.url && !spec.sources.some(item => item.url === source.url)) line(source.url)
      }
    } else {
      for (const layer of ['top', 'heart', 'base']) {
        line(layer + ': ' + (spec[layer].map(note => note.noteId + ' (' + note.intensity + '/5)').join(', ') || 'None'))
      }
    }
    if (!spec.sources.length) line('Source: User design')
    for (const source of spec.sources) {
      line(source.provider + ' · ' + source.mode + ' · ' + source.fetchedAt + ' · ' + source.license)
      if (source.url) line(source.url)
    }
  }

  page()
  line('Exported ' + new Date().toISOString())
  for (const entry of entries) {
    y += 4
    line(entry.name, 15)
    if (entry.look?.id) line('Look ID ' + entry.look.id)
    revision('Fabric revision', entry.fabric)
    revision('Fragrance revision', entry.fragrance)
    for (const product of entry.products ?? []) {
      if (!product.source) { line('Linked product unavailable · ' + product.id); continue }
      line(product.name + ' · ' + product.source.provider + ' · ' + product.source.mode + ' · ' +
        product.source.fetchedAt + ' · ' + product.source.license)
      line('Linked product ID ' + product.id)
      line(product.url)
      const match = entry.matches?.find(result => result.id === product.id)
      if (match) line('Material DNA: ' + (match.score === null ? 'unavailable' : match.score.toFixed(2)) +
        ' · Coverage: ' + (match.coverage * 100).toFixed(0) + '%')
      else line('Material DNA · Unavailable for this linked product')
    }
    const references = entry.fabric?.snapshot.references ?? []
    if (references.length) {
      line('Linked analyses at export')
      const results = await Promise.all(references.map(analysisLine))
      for (const result of results.flat()) line(result)
    }
  }
  y += 4
  line('Garment displays are design simulations. Fit, drape, garment quality and fragrance performance are unverified.')
  pdf.save(title.toLowerCase().replaceAll(' ', '-') + '.pdf')
}
