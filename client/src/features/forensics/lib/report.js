// LOOMTRACE quality report PDF. Built in the browser with jsPDF; the photo never leaves the device.
// Turkish glyphs need an embedded Unicode font: the shared licensed Noto Sans TTF served at /fonts (OFL, Platform-owned).
import { cutMetrics, defectRows, pieceQuantity, pieceShape, scoreInspection, STRIP_POLICY } from './geometry.js'
import { matchesSource } from './evidence.js'

const FONT_URL = '/fonts/NotoSans-Regular.ttf'
let fontData

async function loadFont() {
  if (fontData) return fontData
  const response = await fetch(FONT_URL)
  const bytes = new Uint8Array(response.ok ? await response.arrayBuffer() : new ArrayBuffer(0))
  // A dev server may answer a missing file with index.html, so check the TrueType/OpenType signature.
  const signature = bytes.length > 4 ? String.fromCharCode(...bytes.subarray(0, 4)) : ''
  if (!['\u0000\u0001\u0000\u0000', 'true', 'OTTO'].includes(signature)) {
    throw new Error('The PDF report is unavailable: the shared Unicode font ' + FONT_URL + ' is not installed in this build ' +
      '(provided by the Platform branch). Turkish characters cannot be embedded without it.')
  }
  let binary = ''
  for (let index = 0; index < bytes.length; index += 8192) binary += String.fromCharCode(...bytes.subarray(index, index + 8192))
  fontData = btoa(binary)
  return fontData
}

const fixed = (value, digits = 2) => value === null || value === undefined ? 'n/a' : Number(value).toFixed(digits)
const rect = box => `x ${fixed(box.x, 0)}, y ${fixed(box.y, 0)}, ${fixed(box.w, 0)} × ${fixed(box.h, 0)} px`

/** Crops an approved defect from the local preview canvas for embedding as evidence. */
export function evidenceCrop(photo, boxPx, size = 160) {
  const pad = 0.25
  const sx = Math.max(0, boxPx.x / photo.scaleX - boxPx.w / photo.scaleX * pad)
  const sy = Math.max(0, boxPx.y / photo.scaleY - boxPx.h / photo.scaleY * pad)
  const sw = Math.min(photo.canvas.width - sx, boxPx.w / photo.scaleX * (1 + 2 * pad))
  const sh = Math.min(photo.canvas.height - sy, boxPx.h / photo.scaleY * (1 + 2 * pad))
  const canvas = document.createElement('canvas')
  const ratio = size / Math.max(sw, sh)
  canvas.width = Math.max(1, Math.round(sw * ratio))
  canvas.height = Math.max(1, Math.round(sh * ratio))
  canvas.getContext('2d').drawImage(photo.canvas, sx, sy, sw, sh, 0, 0, canvas.width, canvas.height)
  return { dataUrl: canvas.toDataURL('image/jpeg', 0.85), w: canvas.width, h: canvas.height }
}

/**
 * Builds the report document. `inspection` is the server DTO (scored), `operator` is typed by the user,
 * `photo` is optional (evidence crops only when the original image is loaded locally), `plan` is optional.
 */
export async function buildQualityReport({ inspection, profile, operator, photo, photoSha256, plan, pieces, generatedAt = new Date() }) {
  if (!inspection?.result) throw new Error('Score the saved inspection before exporting the report.')
  if (!profile || profile.id !== inspection.profileVersion) throw new Error('The scoring profile of this inspection is not loaded.')
  const verified = scoreInspection(inspection, profile)
  if (!verified || Object.entries(verified).some(([key, value]) => inspection.result[key] !== value)) {
    throw new Error('The saved score is out of date. Score the inspection again before exporting.')
  }
  if (plan && plan.inspectionId !== inspection.id) throw new Error('This cut plan belongs to another inspection.')
  if ((photo || photoSha256) && !matchesSource(inspection, photo, photoSha256)) {
    throw new Error('The original photo could not be verified. Export without photo evidence.')
  }
  const { jsPDF } = await import('jspdf')
  const pdf = new jsPDF({ unit: 'mm', format: 'a4', compress: true })
  pdf.addFileToVFS('NotoSans-Regular.ttf', await loadFont())
  pdf.addFont('NotoSans-Regular.ttf', 'NotoSans', 'normal')
  pdf.setFont('NotoSans')
  let y = 0

  function page() {
    pdf.setFillColor('#A1AD98')
    pdf.rect(0, 0, 210, 297, 'F')
    pdf.setFillColor('#354C41')
    pdf.rect(0, 0, 210, 32, 'F')
    pdf.setTextColor('#F1E6D9')
    pdf.setFontSize(18)
    pdf.text('WALDORF · LOOMTRACE kalite raporu / quality report', 14, 20)
    pdf.setTextColor('#211C22')
    y = 42
  }
  function ensure(height) {
    if (y + height <= 283) return
    pdf.addPage()
    page()
  }
  function line(text, size = 10) {
    pdf.setFontSize(size)
    for (const part of pdf.splitTextToSize(String(text), 182)) {
      ensure(6)
      pdf.text(part, 14, y)
      y += size > 11 ? 7 : 5.2
    }
  }
  function heading(text) {
    y += 3
    line(text, 13)
  }

  page()
  const { result, segment, roi, reference, pixelsPerMm } = inspection
  line('Tarih / Date: ' + generatedAt.toISOString())
  line('Operatör / Operator: ' + (operator?.trim() || 'Not recorded'))
  line('Rulo / Roll: ' + inspection.rollId + ' · Inspection ID ' + inspection.id)
  line(`Segment: start ${fixed(segment.startMm, 1)} mm · width ${fixed(segment.widthMm, 1)} mm · length ${fixed(segment.lengthMm, 1)} mm`)
  line(`Ölçek / Scale: ${fixed(pixelsPerMm, 4)} px/mm · Image ${inspection.imageSize.w} × ${inspection.imageSize.h} px`)
  line('ROI: ' + rect(roi) + ' · Reference: ' + rect(reference) + ' · coordinates are original image pixels')
  line('Result revision: ' + (inspection.revision === undefined ? '' : inspection.revision + ' · ') + 'inspection updated ' + inspection.updatedAt + (photoSha256 ? ' · source image SHA-256 ' + photoSha256 : ''))

  if (inspection.detector) {
    const { algorithmVersion, threshold, minArea, analysisScale } = inspection.detector
    line(`Tarama / Scan: ${algorithmVersion} · z > ${threshold} · minimum area ${minArea} px · analysis scale ${fixed(analysisScale, 3)}`)
  }

  heading('Sonuç / Result')
  line(`Ham puan / raw points ${result.rawPoints} · Sınırlı / capped points ${result.cappedPoints}`)
  line(`Alan / area ${fixed(result.areaYd2, 3)} yd² · ${fixed(result.score100, 2)} points per ${profile.reportAreaYd2} yd² · ${result.grade} (review threshold ${profile.reviewThreshold})`)
  line('Profile ' + profile.id + ' · ' + profile.sourceUrl)
  line(`Length breakpoints ${profile.lengthBreakpointsMm.join(' / ')} mm give ${profile.lengthPoints.join(' / ')} points · holes up to ${profile.holeBreakpointMm} mm ${profile.holePoints[0]}, larger ${profile.holePoints[1]} · cap ${profile.capPerLinearYard} per ${profile.linearYardMm} mm`)
  line(profile.context + ' ' + STRIP_POLICY)

  heading('Onaylı kusurlar / Approved defects')
  const rows = defectRows(inspection, profile)
  if (!rows.length) line('No approved defects in this segment.')
  for (const row of rows) {
    ensure(photo ? 30 : 6)
    const top = y
    line(`${row.id} · ${row.type} · ${rect(row.boxPx)} · ${fixed(row.lengthMm, 1)} mm (${fixed(row.lengthMm / 25.4, 2)} in) · ` +
      `${row.points} points · yard strip ${row.strip}`)
    if (photo) {
      const crop = evidenceCrop(photo, row.boxPx)
      const scale = 24 / Math.max(crop.w, crop.h)
      pdf.addImage(crop.dataUrl, 'JPEG', 14, y, crop.w * scale, crop.h * scale)
      y = Math.max(y + crop.h * scale + 3, top + 8)
    }
  }
  if (!photo) line('Evidence images omitted. No verified original photo was available when the report was made.')

  if (plan) {
    heading('Ghost Cut')
    const metrics = cutMetrics(plan, pieces ?? plan.pieces, segment)
    line(`Full sheet: utilization ${fixed(metrics.fullSheet.utilizationPct, 1)}%, waste ${fixed(metrics.fullSheet.wastePct, 1)}% · used length ${fixed(metrics.usedLengthMm, 0)} mm: utilization ${fixed(metrics.usedLength.utilizationPct, 1)}%`)
    line(`${plan.algorithmVersion} · margin ${plan.marginMm} mm · ` +
      `placed ${plan.positions.length}/${plan.pieces.reduce((sum, piece) => sum + pieceQuantity(piece), 0)}` + (plan.unplaced.length ? ' · unplaced ' + plan.unplaced.join(', ') : ''))
    const scale = Math.min(182 / segment.widthMm, 90 / segment.lengthMm)
    ensure(segment.lengthMm * scale + 4)
    pdf.setDrawColor('#211C22')
    pdf.rect(14, y, segment.widthMm * scale, segment.lengthMm * scale)
    pdf.setFillColor('#681F35')
    for (const defect of inspection.confirmed.filter(item => item.status === 'approved')) {
      pdf.rect(14 + (defect.boxPx.x - roi.x) / pixelsPerMm * scale, y + (defect.boxPx.y - roi.y) / pixelsPerMm * scale,
        Math.max(0.5, defect.boxPx.w / pixelsPerMm * scale), Math.max(0.5, defect.boxPx.h / pixelsPerMm * scale), 'F')
    }
    pdf.setFillColor('#BDA16E')
    for (const position of plan.positions) {
      const piece = (pieces ?? plan.pieces).find(item => item.id === position.pieceId)
      const shape = pieceShape(piece, position)
      const left = 14 + shape.x * scale
      const top = y + shape.y * scale
      if (shape.points) {
        const [start, ...rest] = shape.points
        const steps = rest.map((point, index) => [0, 1].map(axis => (point[axis] - shape.points[index][axis]) * scale))
        pdf.lines(steps, left + start[0] * scale, top + start[1] * scale, [1, 1], 'FD', true)
      } else pdf.rect(left, top, shape.w * scale, shape.h * scale, 'FD')
    }
    y += segment.lengthMm * scale + 4
    line('Greedy first-fit layout from the same input; not optimal nesting and no savings guarantee.')
  }

  heading('Sınırlamalar / Disclaimer')
  line('Educational profile; not an ASTM or other official certification, and not a whole-roll grade unless the full roll was inspected.')
  line('Candidates come from rule-based pixel analysis and were approved by the operator. The detector does not find every ' +
    'defect; lighting, perspective and pattern phase affect the result. This report covers the scored segment only.')
  const total = pdf.getNumberOfPages()
  for (let number = 1; number <= total; number++) {
    pdf.setPage(number)
    pdf.setFontSize(9)
    pdf.text(`${number} / ${total}`, 196, 290, { align: 'right' })
  }
  return pdf
}

export async function downloadQualityReport(options) {
  const pdf = await buildQualityReport(options)
  pdf.save('loomtrace-' + options.inspection.rollId.replace(/[^\p{L}\p{N}-]+/gu, '-') + '.pdf')
}

export function cutPlanSvg({ widthMm, lengthMm, blocked, boxes, title }) {
  const escape = value => String(value).replace(/[&<>"']/g, char => `&#${char.charCodeAt(0)};`)
  const shapes = [
    `<rect x="0" y="0" width="${widthMm}" height="${lengthMm}" fill="#A1AD98" stroke="#211C22" stroke-width="2"/>`,
    ...blocked.map(box => `<rect x="${box.x}" y="${box.y}" width="${box.w}" height="${box.h}" fill="#681F35" opacity=".8"/>`),
    ...boxes.map(box => '<g>' + (box.points ? `<polygon points="${box.points.map(([x, y]) => (box.x + x) + ',' + (box.y + y)).join(' ')}"` : `<rect x="${box.x}" y="${box.y}" width="${box.w}" height="${box.h}"`) +
      ' fill="#BDA16E" stroke="#211C22" stroke-width="2"/>' +
      `<text x="${box.x + 6}" y="${box.y + 24}" font-size="20">${escape(box.id)}</text></g>`),
  ]
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${widthMm} ${lengthMm}" width="${widthMm}mm" height="${lengthMm}mm">` +
    `<title>${escape(title)}</title>${shapes.join('')}</svg>`
}
