// LOOMTRACE quality report PDF. Built in the browser with jsPDF; the photo never leaves the device.
// Turkish glyphs need an embedded Unicode font: the shared licensed Noto Sans TTF served at /fonts (OFL, Platform-owned).
import { DEMO_PROFILE, defectRows, pieceSize } from './geometry.js'

const FONT_URL = '/fonts/NotoSans-Regular.ttf'
let fontData

async function loadFont() {
  if (fontData) return fontData
  const response = await fetch(FONT_URL)
  if (!response.ok) throw new Error('The licensed PDF font is unavailable, so Turkish characters cannot be embedded.')
  const bytes = new Uint8Array(await response.arrayBuffer())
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
export async function buildQualityReport({ inspection, operator, photo, plan, pieces, generatedAt = new Date() }) {
  if (!inspection?.result) throw new Error('Score the saved inspection before exporting the report.')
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
  line('ROI: ' + rect(roi) + ' · Reference: ' + rect(reference))

  heading('Sonuç / Result')
  line(`Ham puan / raw points ${result.rawPoints} · Sınırlı / capped points ${result.cappedPoints}`)
  line(`Alan / area ${fixed(result.areaYd2, 3)} yd² · ${fixed(result.score100, 2)} points per 100 yd² · Grade ${result.grade}`)
  line('Profile ' + inspection.profileVersion + ' · ' + DEMO_PROFILE.source)
  line(DEMO_PROFILE.purchaserRules)

  heading('Onaylı kusurlar / Approved defects')
  const rows = defectRows(inspection)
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
  if (!photo) line('Evidence images omitted: the original photo was not loaded on this device when the report was made.')

  if (plan) {
    heading('Ghost Cut')
    line(`${plan.algorithmVersion} · margin ${plan.marginMm} mm · utilization ${fixed(plan.utilization * 100, 1)}% · ` +
      `placed ${plan.positions.length}/${plan.pieces.length}` + (plan.unplaced.length ? ' · unplaced ' + plan.unplaced.join(', ') : ''))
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
      const size = pieceSize(piece, position.rotationDeg)
      pdf.rect(14 + position.xMm * scale, y + position.yMm * scale, size.w * scale, size.h * scale, 'FD')
    }
    y += segment.lengthMm * scale + 4
    line('Greedy first-fit layout from the same input; not optimal nesting and no savings guarantee.')
  }

  heading('Sınırlamalar / Disclaimer')
  line(DEMO_PROFILE.disclaimer)
  line('Candidates come from rule-based pixel analysis and were approved by the operator. The detector does not find every ' +
    'defect; lighting, perspective and pattern phase affect the result. This report covers the scored segment only.')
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
    ...boxes.map(box => `<g><rect x="${box.x}" y="${box.y}" width="${box.w}" height="${box.h}" fill="#BDA16E" stroke="#211C22" stroke-width="2"/>` +
      `<text x="${box.x + 6}" y="${box.y + 24}" font-size="20">${escape(box.id)}</text></g>`),
  ]
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${widthMm} ${lengthMm}" width="${widthMm}mm" height="${lengthMm}mm">` +
    `<title>${escape(title)}</title>${shapes.join('')}</svg>`
}
