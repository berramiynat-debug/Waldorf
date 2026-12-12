import { useEffect, useId, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Button, ErrorState, Field, LoadingState } from '../../ui/index.jsx'
import ImagePicker, { useCroppedImage } from './ImagePicker.jsx'
import { parseComposition } from './composition.js'
import { recognizeLabel } from './ocr.js'
import { labelHandoff, sourceReference } from './handoff.js'
import { useLibraryFibers } from './useLibrary.js'
import './vision.css'

const PARTS = { shell: 'Main fabric / ana kumaş', lining: 'Lining / astar', filling: 'Filling / dolgu', other: 'Other / diğer' }
const LOW_CONFIDENCE = 70

function rowsFrom(sections) {
  return Object.entries(sections).flatMap(([part, entries]) => entries.map((entry, index) => ({
    key: part + index + entry.label, part, label: entry.label, line: entry.line, fiberId: entry.fiberId ?? '', pct: String(entry.pct),
  })))
}

/** Label Decoder: local OCR or typed text -> RegExp parse -> operator correction -> explicit approval -> Fabric Lab. */
export default function LabelDecoderPanel() {
  const id = useId()
  const navigate = useNavigate()
  const library = useLibraryFibers()
  const image = useCroppedImage()
  const [text, setText] = useState('')
  const [lines, setLines] = useState([])
  const [ocr, setOcr] = useState({ running: false, progress: 0, status: '', confidence: null })
  const [rows, setRows] = useState([])
  const [reviewed, setReviewed] = useState(false)
  const [capturedAt, setCapturedAt] = useState(null)
  const [error, setError] = useState('')
  const controller = useRef(null)
  useEffect(() => () => controller.current?.abort(), [])

  async function runOcr() {
    setError('')
    controller.current?.abort()
    const current = new AbortController()
    controller.current = current
    setOcr({ running: true, progress: 0, status: 'Starting local OCR', confidence: null })
    try {
      const result = await recognizeLabel(image.crop(true), { signal: current.signal,
        onProgress: ({ progress, status }) => setOcr(value => ({ ...value, progress: progress ?? 0, status })) })
      setText(result.text)
      setLines(result.lines)
      setCapturedAt(new Date())
      setOcr({ running: false, progress: 1, status: 'Done', confidence: result.confidence })
      parse(result.text)
    } catch (problem) {
      setOcr({ running: false, progress: 0, status: '', confidence: null })
      if (!current.signal.aborted) setError(problem.message)
    }
  }

  function parse(value = text) {
    setReviewed(false)
    const sections = parseComposition(value, library.fibers)
    const next = rowsFrom(sections)
    setRows(next)
    if (!capturedAt) setCapturedAt(new Date())
    if (!next.length) setError('No percentage and fibre pairs were found. Check the text or type the values.')
    else setError('')
  }

  function update(key, change) {
    setReviewed(false)
    setRows(value => value.map(row => row.key === key ? { ...row, ...change } : row))
  }

  const shell = rows.filter(row => row.part === 'shell')
  const shellTotal = shell.reduce((sum, row) => sum + Math.round(Number(row.pct) * 100), 0) / 100
  const confidenceOf = row => {
    const source = text.split(/\r?\n/)[row.line]?.trim()
    return lines.find(line => line.text === source)?.confidence ?? null
  }

  function transfer() {
    setError('')
    try {
      const handoff = labelHandoff(shell.map(row => ({ fiberId: row.fiberId, pct: Number(row.pct) })), library.fibers,
        sourceReference('Care label', capturedAt ?? new Date()), reviewed)
      navigate('/fabric', { state: { materialHandoff: handoff } })
    } catch (problem) {
      setError(problem.message)
    }
  }

  if (library.loading) return <LoadingState>Loading the Textile Library fibre names…</LoadingState>
  if (library.error) return <ErrorState error={'The Textile Library is needed to recognize fibre names. ' + library.error.message} onRetry={library.retry} />

  return <div className="vision-panel">
    <p>Photograph or type a care label. Values are read locally, then you correct and approve them. Nothing is guessed when a value is missing.</p>
    <ImagePicker image={image} label="Label photo (optional)" />
    {image.photo && <div className="actions">
      <Button onClick={runOcr} disabled={ocr.running}>Read label locally (Türkçe + English)</Button>
      <Button variant="quiet" onClick={() => controller.current?.abort()} disabled={!ocr.running}>Cancel</Button>
      {ocr.running && <progress max="1" value={ocr.progress} aria-label="OCR progress" />}
      <span className="vision-mono" aria-live="polite">{ocr.status}{ocr.confidence !== null ? ' · mean confidence ' + Math.round(ocr.confidence) + '%' : ''}</span>
    </div>}
    <Field label="Label text (OCR result or typed)" id={id + 'text'}>
      <textarea id={id + 'text'} rows={5} maxLength={4000} value={text} placeholder={'Ana kumaş: %60 pamuk, %40 polyester\nAstar: 100% viscose'}
        onChange={event => { setText(event.target.value); setRows([]); setLines([]); setReviewed(false) }} />
    </Field>
    <div className="actions"><Button variant="quiet" onClick={() => parse()} disabled={!text.trim()}>Parse composition</Button></div>
    {error && <ErrorState error={error} />}
    {rows.length > 0 && <>
      <div className="table-scroll"><table>
        <caption className="vision-mono">Parsed rows. Unknown terms need a fibre choice; low-confidence OCR lines are marked.</caption>
        <thead><tr><th scope="col">Part</th><th scope="col">Label text</th><th scope="col">OCR</th><th scope="col">Fibre</th><th scope="col">%</th></tr></thead>
        <tbody>{rows.map(row => {
          const confidence = confidenceOf(row)
          return <tr key={row.key} className={!row.fiberId || (confidence !== null && confidence < LOW_CONFIDENCE) ? 'vision-flag' : undefined}>
            <td>{PARTS[row.part]}</td>
            <td className="vision-mono">{row.label || '—'}{!row.fiberId && <strong> · unknown term</strong>}</td>
            <td className="vision-mono">{confidence === null ? 'typed' : Math.round(confidence) + '%'}{confidence !== null && confidence < LOW_CONFIDENCE ? ' · low' : ''}</td>
            <td><select aria-label={'Fibre for ' + (row.label || row.part)} value={row.fiberId} onChange={event => update(row.key, { fiberId: event.target.value })}>
              <option value="">Choose fibre</option>
              {library.fibers.map(fiber => <option key={fiber.id} value={fiber.id}>{fiber.name}</option>)}</select></td>
            <td><input type="number" min="0.01" max="100" step="0.01" aria-label={'Percentage for ' + (row.label || row.part)} value={row.pct}
              onChange={event => update(row.key, { pct: event.target.value })} /></td>
          </tr>
        })}</tbody>
        <tfoot><tr><th scope="row" colSpan={4}>Main fabric total</th>
          <td className={shellTotal === 100 ? 'vision-mono' : 'vision-mono error'}>{shellTotal}%</td></tr></tfoot>
      </table></div>
      <p className="vision-mono">Care symbols: unknown (not interpreted). Only the main fabric (shell) is transferred.</p>
      <label className="vision-check"><input type="checkbox" checked={reviewed} onChange={event => setReviewed(event.target.checked)} />
        I compared every value with the physical label and approve them.</label>
      <div className="actions">
        <Button onClick={transfer} disabled={!reviewed || shellTotal !== 100}>Send main fabric to Fabric Lab</Button>
        {shellTotal !== 100 && <span className="vision-mono">The main fabric must total exactly 100%.</span>}
      </div>
    </>}
  </div>
}
