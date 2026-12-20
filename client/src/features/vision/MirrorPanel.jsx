import { useEffect, useId, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useWorkspace } from '../../app/WorkspaceProvider.jsx'
import { api } from '../../services/apiClient.js'
import { Button, ErrorState, Field } from '../../ui/index.jsx'
import ImagePicker, { useCroppedImage } from './ImagePicker.jsx'
import { mirrorImage, PATTERN_KINDS, readStyleProposal, requestMirror } from './mirror.js'
import { kmeansPalette } from './palette.js'
import { measureRegion } from './measure.js'
import { applyPatternToDraft, paletteHandoff, sourceReference } from './handoff.js'
import './vision.css'

const empty = { pattern: '', category: '', styleTags: '' }

/**
 * The Mirror: visible style suggestions (pattern, category, style tags). Manual mode works locally.
 * The optional AI suggestion goes through Dorota only after consent; fibre content is never inferred.
 */
export default function MirrorPanel() {
  const id = useId()
  const navigate = useNavigate()
  const { fabricDraft, setDraft } = useWorkspace()
  const image = useCroppedImage()
  const [consent, setConsent] = useState(false)
  const [suggestion, setSuggestion] = useState(empty)
  const [origin, setOrigin] = useState('manual')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  const [status, setStatus] = useState('')
  const [edgeThreshold, setEdgeThreshold] = useState(64)
  const [stats, setStats] = useState(null)
  const controller = useRef(null)

  useEffect(() => {
    setConsent(false)
    setStats(null)
    setSuggestion(empty)
    setOrigin('manual')
    setBusy(false)
    setStatus('')
    setError(null)
    return () => controller.current?.abort()
  }, [image.photo, image.region])

  async function ask() {
    setError(null)
    setBusy(true)
    const current = new AbortController()
    controller.current = current
    try {
      const data = await requestMirror({ api, consent, imageBase64: mirrorImage(image.crop()), signal: current.signal })
      if (current.signal.aborted) return
      const proposal = readStyleProposal(data)
      if (!proposal) throw new Error('Dorota returned no style proposal. Continue in manual mode.')
      setSuggestion({ pattern: proposal.pattern ?? '', category: proposal.category ?? '', styleTags: proposal.styleTags.join(', ') })
      setOrigin('dorota')
      setStatus('Dorota suggestion loaded. Edit anything before using it.')
    } catch (problem) {
      if (current.signal.aborted || problem.name === 'AbortError') return
      const unavailable = [0, 408, 429, 503].includes(problem.status)
      setError(unavailable ? `The AI assistant is unavailable right now (${problem.code ?? 'network'}). Manual mode still works.` : problem)
    } finally {
      if (controller.current === current) setBusy(false)
    }
  }

  function measure() {
    setError(null)
    try {
      const crop = image.crop()
      const data = crop.getContext('2d').getImageData(0, 0, crop.width, crop.height).data
      setStats({ ...measureRegion(data, crop.width, crop.height, { edgeThreshold }), region: image.region })
    } catch (problem) {
      setError(problem)
    }
  }

  function applyPattern() {
    setError(null)
    try {
      applyPatternToDraft(fabricDraft, setDraft, suggestion.pattern)
      navigate('/fabric')
    } catch (problem) {
      setError(problem)
    }
  }

  function sendPalette() {
    setError(null)
    try {
      const crop = image.crop()
      const colors = kmeansPalette(crop.getContext('2d').getImageData(0, 0, crop.width, crop.height).data, 5, 20)
      if (!colors.length) throw new Error('No result: the selected region has no opaque pixels.')
      navigate('/fabric', { state: { materialHandoff: paletteHandoff(colors, sourceReference('Mirror region palette')) } })
    } catch (problem) {
      setError(problem)
    }
  }

  return <div className="vision-panel">
    <p>Get inspiration from a garment photo: pattern, category and style. A photo cannot reveal fibre content, so none is suggested.</p>
    <ImagePicker image={image} label="Inspiration photo" />
    {image.photo && <fieldset className="vision-box"><legend>Local measurements of the selected region</legend>
      <div className="actions">
        <label className="vision-inline" htmlFor={id + 'edge'}>Edge threshold (Sobel, luma units)</label>
        <input id={id + 'edge'} type="number" min="1" max="1000" step="1" value={edgeThreshold}
          onChange={event => setEdgeThreshold(Math.max(1, Number(event.target.value) || 1))} />
        <Button onClick={measure}>Measure region</Button>
      </div>
      {stats && (stats.pixels ? <table className="vision-table">
        <caption className="vision-mono">{stats.method} · region {stats.region.x},{stats.region.y} {stats.region.w} × {stats.region.h} preview px · {stats.pixels} opaque pixels</caption>
        <tbody>
          <tr><th scope="row">Mean colour</th><td><span className="vision-swatch" style={{ background: stats.meanHex }} /> {stats.meanHex} (RGB {stats.meanRgb.join(', ')})</td></tr>
          <tr><th scope="row">Normalized RGB r : g : b</th><td>{stats.normalizedRgb.join(' : ')}</td></tr>
          <tr><th scope="row">Mean luma Y′ (8-bit, Rec.709 weights)</th><td>{stats.lumaMean.toFixed(1)}</td></tr>
          <tr><th scope="row">Contrast σ(Y′) · RMS contrast</th><td>{stats.lumaStd.toFixed(1)} · {stats.rmsContrast === null ? 'n/a' : stats.rmsContrast.toFixed(3)}</td></tr>
          <tr><th scope="row">Edge density (Sobel &gt; {stats.edgeThreshold})</th><td>{stats.edgeDensity === null ? 'n/a (region too small)' : (stats.edgeDensity * 100).toFixed(1) + '%'}</td></tr>
        </tbody>
      </table> : <p className="vision-mono">No result: the selected region has no opaque pixels.</p>)}
      <p className="vision-mono">Photo statistics only. They do not reveal fibre, brand, authenticity or verified composition.</p>
    </fieldset>}
    <fieldset className="vision-box"><legend>Suggestion ({origin === 'dorota' ? 'from Dorota, edited by you' : 'manual'})</legend>
      <Field label="Pattern" id={id + 'pattern'}><select id={id + 'pattern'} value={suggestion.pattern}
        onChange={event => setSuggestion(value => ({ ...value, pattern: event.target.value }))}>
        <option value="">Not set</option>{PATTERN_KINDS.map(kind => <option key={kind} value={kind}>{kind}</option>)}</select></Field>
      <Field label="Garment category" id={id + 'category'}><input id={id + 'category'} maxLength={60} value={suggestion.category}
        onChange={event => setSuggestion(value => ({ ...value, category: event.target.value }))} /></Field>
      <Field label="Style tags (comma separated)" id={id + 'tags'}><input id={id + 'tags'} maxLength={300} value={suggestion.styleTags}
        onChange={event => setSuggestion(value => ({ ...value, styleTags: event.target.value }))} /></Field>
    </fieldset>
    {image.photo && <fieldset className="vision-box"><legend>Optional AI suggestion</legend>
      <label className="vision-check"><input type="checkbox" checked={consent} onChange={event => setConsent(event.target.checked)} />
        I agree to send this cropped, downscaled image to Waldorf's assistant (Dorota) for one style suggestion. It is not stored by Waldorf.</label>
      <div className="actions">
        <Button onClick={ask} disabled={!consent || busy}>{busy ? 'Asking Dorota…' : 'Ask Dorota'}</Button>
        {busy && <Button variant="quiet" onClick={() => controller.current?.abort()}>Cancel</Button>}
      </div>
    </fieldset>}
    {error && <ErrorState error={error} />}
    <p aria-live="polite">{status}</p>
    <div className="actions">
      <Button onClick={applyPattern} disabled={!suggestion.pattern || !fabricDraft}>Apply pattern to my Fabric Lab draft</Button>
      <Button variant="quiet" onClick={sendPalette} disabled={!image.photo}>Send photo palette to Fabric Lab</Button>
    </div>
    {!fabricDraft && <p className="vision-mono">No Fabric Lab draft is open; the pattern can be applied once one exists.</p>}
  </div>
}
