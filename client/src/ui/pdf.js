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
    const spec = rev.snapshot.spec
    if (rev.snapshot.kind === 'fabric') {
      line('Composition: ' + spec.composition.map(row => row.pct + '% ' + row.fiberId).join(', '))
      line('Structure: ' + spec.structure + ' · Pattern: ' + spec.pattern.kind + ' · Palette: ' + spec.pattern.colors.join(', '))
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
    revision('Fabric revision', entry.fabric)
    revision('Fragrance revision', entry.fragrance)
    for (const product of entry.products ?? []) {
      if (!product.source) { line('Linked product unavailable · ' + product.id); continue }
      line(product.name + ' · ' + product.source.provider + ' · ' + product.source.mode + ' · ' + product.source.fetchedAt)
      line(product.url)
      const match = entry.matches?.find(result => result.id === product.id)
      if (match) line('Material DNA: ' + (match.score === null ? 'unavailable' : match.score.toFixed(2)) +
        ' · Coverage: ' + (match.coverage * 100).toFixed(0) + '%')
    }
  }
  y += 4
  line('Garment displays are design simulations. Fit, drape, garment quality and fragrance performance are unverified.')
  pdf.save(title.toLowerCase().replaceAll(' ', '-') + '.pdf')
}
