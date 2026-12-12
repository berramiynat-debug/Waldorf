import { useId, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useWorkspace } from '../../app/WorkspaceProvider.jsx'
import { api } from '../../services/apiClient.js'
import { Button, ErrorState, Field } from '../../ui/index.jsx'
import ImagePicker, { useCroppedImage } from './ImagePicker.jsx'
import { mirrorImage, PATTERN_KINDS, readStyleProposal, requestMirror } from './mirror.js'
import { kmeansPalette } from './palette.js'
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
  const controller = useRef(null)

  async function ask() {
    setError(null)
    setBusy(true)
    controller.current = new AbortController()
    try {
      const data = await requestMirror({ api, consent, imageBase64: mirrorImage(image.crop()), signal: controller.current.signal })
      const proposal = readStyleProposal(data)
      if (!proposal) throw new Error('Dorota returned no style proposal. Continue in manual mode.')
      setSuggestion({ pattern: proposal.pattern ?? '', category: proposal.category ?? '', styleTags: proposal.styleTags.join(', ') })
      setOrigin('dorota')
      setStatus('Dorota suggestion loaded. Edit anything before using it.')
    } catch (problem) {
      if (problem.name === 'AbortError') return
      const unavailable = [0, 408, 429, 503].includes(problem.status)
      setError(unavailable ? `The AI assistant is unavailable right now (${problem.code ?? 'network'}). Manual mode still works.` : problem)
    } finally {
      setBusy(false)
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
      navigate('/fabric', { state: { materialHandoff: paletteHandoff(colors, sourceReference('Mirror palette')) } })
    } catch (problem) {
      setError(problem)
    }
  }

  return <div className="vision-panel">
    <p>Get inspiration from a garment photo: pattern, category and style. A photo cannot reveal fibre content, so none is suggested.</p>
    <ImagePicker image={image} label="Inspiration photo" />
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
