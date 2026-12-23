import { useEffect, useId, useMemo, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { useAuth } from '../../app/AuthProvider.jsx'
import { api, apiEnvelope } from '../../services/apiClient.js'
import { Button, EmptyState, ErrorState, Field, LoadingState, PageShell, RoomHeader, Segmented } from '../../ui/index.jsx'
import { openImage } from '../vision/image.js'
import ImageStage from './ImageStage.jsx'
import GhostCut from './GhostCut.jsx'
import QualityTable from './QualityTable.jsx'
import CandidatePanel from './CandidatePanel.jsx'
import { STEP_NAMES, Steps } from './Steps.jsx'
import { useScan } from './useScan.js'
import { calibratePixelsPerMm, checkPerspective, DEFAULT_PROFILE_ID, DEFECT_TYPES, reviewComplete, segmentCoverage } from './lib/geometry.js'
import { downloadQualityReport } from './lib/report.js'
import { matchesSource, readSource, rememberSource, sameInspectionVersion } from './lib/evidence.js'
import { detectorSettings, nextManualNumber, restoreDetectorSettings, STORES_DETECTOR } from './lib/support.js'
import { nextPending, reviewKey } from './lib/review.js'
import { MAX_FLATTEN_RADIUS } from './lib/detect.js'
import './forensics.css'

const TYPE_LABELS = { stain: 'Stain / leke', 'yarn-anomaly': 'Yarn anomaly / iplik kaçığı', hole: 'Hole / delik', other: 'Other / diğer' }
// Drawing tools belong to a step, so a drag during the review can never move the scanned region.
const TOOLS = {
  scale: [['ruler', 'Ruler'], ['ruler2', 'Second ruler (perspective)'], ['roi', 'Inspection region'], ['reference', 'Sound reference']],
  review: [['none', 'Choose a box'], ['defect', 'Add defect box']],
}
// Measured on 500 public test images at IoU 0.5: docs/evidence/caglar.md, photo mode.
const ACCURACY = {
  photo: 'On 500 public test photos, 6.33% of the candidates in photo mode were real defects and 11.35% of the real defects were found.',
  reference: 'On 500 public test photos, 0.029% of the candidates in reference mode were real defects and 5.95% of the real defects were found.',
}
const AXES = [['x', 'X'], ['y', 'Y'], ['w', 'Width'], ['h', 'Height']]
const round = (value, digits = 2) => Math.round(value * 10 ** digits) / 10 ** digits
const num = value => value === '' || value === null || value === undefined ? NaN : Number(value)

function clampRegion(rect, image) {
  const x = Math.max(0, Math.min(image.w - 1, rect.x))
  const y = Math.max(0, Math.min(image.h - 1, rect.y))
  return { x, y, w: Math.max(1, Math.min(image.w - x, rect.w)), h: Math.max(1, Math.min(image.h - y, rect.h)) }
}

/** Integer preview-pixel region the worker accepts (1 px away from the border), plus its exact original-pixel twin. */
function workerRegion(rect, photo) {
  const { width, height } = photo.canvas
  const x = Math.max(1, Math.round(rect.x / photo.scaleX))
  const y = Math.max(1, Math.round(rect.y / photo.scaleY))
  const w = Math.max(3, Math.min(width - 1 - x, Math.round(rect.w / photo.scaleX)))
  const h = Math.max(3, Math.min(height - 1 - y, Math.round(rect.h / photo.scaleY)))
  return { preview: { x, y, w, h }, original: { x: x * photo.scaleX, y: y * photo.scaleY, w: w * photo.scaleX, h: h * photo.scaleY } }
}

function useCalibration(rulers, samePlane) {
  return useMemo(() => {
    const primary = rulers.ruler
    if (!(num(primary.px) > 0) || !(num(primary.mm) > 0)) return { pixelsPerMm: null, error: '' }
    try {
      const first = calibratePixelsPerMm(num(primary.px), num(primary.mm), samePlane)
      const second = num(rulers.ruler2.px) > 0 && num(rulers.ruler2.mm) > 0
        ? calibratePixelsPerMm(num(rulers.ruler2.px), num(rulers.ruler2.mm), samePlane) : null
      return { pixelsPerMm: checkPerspective(first, second), error: '' }
    } catch (error) {
      return { pixelsPerMm: null, error: error.message }
    }
  }, [rulers, samePlane])
}

function SavedInspections({ refresh, onOpen }) {
  const [state, setState] = useState({ loading: true })
  useEffect(() => {
    const controller = new AbortController()
    apiEnvelope('/inspections?limit=20', { signal: controller.signal })
      .then(envelope => setState({ data: envelope.data, total: envelope.meta.total }))
      .catch(error => { if (!controller.signal.aborted) setState({ error }) })
    return () => controller.abort()
  }, [refresh])
  if (state.loading) return <LoadingState>Loading saved inspections…</LoadingState>
  if (state.error) return <ErrorState error={state.error} />
  if (!state.data.length) return <EmptyState>No saved inspections yet. Save one in the Score step.</EmptyState>
  return <div className="table-scroll"><table>
    <caption>{state.total} saved inspections (latest 20)</caption>
    <thead><tr><th scope="col">Roll</th><th scope="col">Segment (mm)</th><th scope="col">Grade</th><th scope="col">Updated</th><th scope="col"><span className="sr-only">Action</span></th></tr></thead>
    <tbody>{state.data.map(item => <tr key={item.id}>
      <th scope="row">{item.rollId}</th>
      <td>{round(item.segment.startMm, 0)}–{round(item.segment.startMm + item.segment.lengthMm, 0)}</td>
      <td>{item.result ? item.result.grade + ' · ' + round(item.result.score100) : 'Not scored'}</td>
      <td><time dateTime={item.updatedAt}>{item.updatedAt.slice(0, 16).replace('T', ' ')}</time></td>
      <td><Button variant="text" onClick={() => onOpen(item)}>Open</Button></td>
    </tr>)}</tbody>
  </table></div>
}

/** Loads the source-defined scoring profile; without it detection works but formal scoring is blocked. */
function useInspectionProfile() {
  const [state, setState] = useState({ profile: null, error: null })
  useEffect(() => {
    const controller = new AbortController()
    api('/inspection-profiles/' + DEFAULT_PROFILE_ID, { signal: controller.signal })
      .then(profile => setState({ profile, error: null }))
      .catch(error => { if (!controller.signal.aborted) setState({ profile: null, error }) })
    return () => controller.abort()
  }, [])
  return state
}

export default function Loomtrace() {
  const id = useId()
  const { profile, error: profileError } = useInspectionProfile()
  const fileRun = useRef(0)
  const { user } = useAuth()
  const scan = useScan()
  const [photo, setPhoto] = useState(null)
  const [imageSize, setImageSize] = useState(null)
  const [fileError, setFileError] = useState('')
  const [readingPhoto, setReadingPhoto] = useState(false)
  const [sourceHash, setSourceHash] = useState(null)
  const fileInput = useRef(null)
  const [regions, setRegions] = useState({ roi: null, reference: null })
  const [step, setStep] = useState('photo')
  const [mode, setMode] = useState('none')
  const [fileName, setFileName] = useState('')
  const [currentId, setCurrentId] = useState(null)
  const heading = useRef(null)
  const moved = useRef(false)
  const [rulers, setRulers] = useState({ ruler: { px: '', mm: '', line: null }, ruler2: { px: '', mm: '', line: null } })
  const [samePlane, setSamePlane] = useState(false)
  const [patterned, setPatterned] = useState(false)
  const [threshold, setThreshold] = useState(3)
  const [minArea, setMinArea] = useState(10)
  // Keep the reference workflow intact. Photo mode starts with colour contrast enabled.
  const [flattenRadius, setFlattenRadius] = useState(0)
  const [photoMode, setPhotoMode] = useState(false)
  const [referenceColour, setReferenceColour] = useState(false)
  const [photoColour, setPhotoColour] = useState(true)
  const chroma = photoMode ? photoColour : referenceColour
  const [detector, setDetector] = useState(null) // settings of the last scan, stored with the inspection
  // True while the candidates belong to the current regions: after a scan or when a saved inspection is opened.
  const [analysed, setAnalysed] = useState(false)
  const [layer, setLayer] = useState('boxes')
  const [zoom, setZoom] = useState(1)
  const [candidates, setCandidates] = useState([])
  const [decisions, setDecisions] = useState({})
  const [selected, setSelected] = useState(new Set())
  const counter = nextManualNumber(candidates)
  const [segment, setSegment] = useState({ rollId: '', startMm: '0', widthMm: '', lengthMm: '' })
  const [operator, setOperator] = useState('')
  const [saved, setSaved] = useState(null)
  const [busy, setBusy] = useState('')
  const [status, setStatus] = useState('')
  const [problem, setProblem] = useState(null)
  const [listVersion, setListVersion] = useState(0)
  const [plan, setPlan] = useState(null)
  const calibration = useCalibration(rulers, samePlane)

  // The heading of the new step takes the focus, so the keyboard and screen readers follow.
  useEffect(() => {
    if (!moved.current) return
    moved.current = false
    heading.current?.focus()
  }, [step])

  const boxes = candidates.map(candidate => ({ ...candidate, ...decisions[candidate.id] }))
  const confirmed = boxes.filter(box => box.status !== 'pending')
    .map(({ id: boxId, boxPx, type, status: decision }) => ({ id: boxId, boxPx, type, status: decision }))
  const input = imageSize && regions.roi && regions.reference ? {
    rollId: segment.rollId.trim(), imageSize, roi: regions.roi, reference: regions.reference,
    pixelsPerMm: calibration.pixelsPerMm, segment: { widthMm: num(segment.widthMm), lengthMm: num(segment.lengthMm), startMm: num(segment.startMm) },
    candidates: candidates.map(({ id: cid, boxPx, areaPx, typeHint, deviation }) => ({ id: cid, boxPx, areaPx, typeHint, deviation })),
    confirmed, ...(detector && STORES_DETECTOR && { detector }),
  } : null
  const savedInput = saved && Object.fromEntries(Object.keys(input ?? {}).map(key => [key, saved[key]]))
  const dirty = !saved || JSON.stringify(savedInput) !== JSON.stringify(input)
  const coverage = input && calibration.pixelsPerMm && input.segment.widthMm > 0 && input.segment.lengthMm > 0 ? segmentCoverage(input) : null
  const pending = boxes.filter(box => box.status === 'pending').length
  const current = boxes.find(box => box.id === currentId) ?? boxes.find(box => box.status === 'pending') ?? boxes[0]

  function goTo(name) {
    moved.current = name !== step
    setStep(name)
    setMode(TOOLS[name]?.[0][0] ?? 'none')
  }

  function report(error) {
    if (error.code === 'CONFLICT') setListVersion(value => value + 1)
    setStatus('')
    setProblem(error)
  }

  function resetAnalysis() {
    scan.reset()
    setAnalysed(false)
    setDetector(null)
    setCandidates([])
    setDecisions({})
    setSelected(new Set())
    setCurrentId(null)
    setPlan(null)
  }

  async function chooseFile(file) {
    if (!file) return
    setFileError('')
    const current = ++fileRun.current
    setReadingPhoto(true)
    setStatus('')
    setPhoto(null)
    if (saved) scan.reset()
    else {
      setRegions({ roi: null, reference: null })
      resetAnalysis()
      setSamePlane(false)
      setRulers({ ruler: { px: '', mm: '', line: null }, ruler2: { px: '', mm: '', line: null } })
    }
    try {
      const image = await openImage(file)
      if (current !== fileRun.current) return
      if (image.canvas.width < 32 || image.canvas.height < 32) throw new RangeError('Choose a photo of at least 32 × 32 pixels.')
      const size = { w: image.originalWidth, h: image.originalHeight }
      if (saved && !matchesSource(saved, image, sourceHash)) {
        throw new Error(sourceHash
          ? 'This file does not match the original photo. Choose the original file or start a new inspection.'
          : 'This tab cannot verify the original photo. Start a new inspection to analyse this file.')
      }
      setPhoto(image)
      setFileName(file.name)
      if (!saved) {
        setImageSize(size)
        setRegions({
          roi: workerRegion({ x: size.w * 0.05, y: size.h * 0.05, w: size.w * 0.9, h: size.h * 0.9 }, image).original,
          reference: workerRegion({ x: size.w * 0.08, y: size.h * 0.08, w: size.w * 0.15, h: size.h * 0.15 }, image).original,
        })
      }
      setStatus(`${size.w} × ${size.h} px photo loaded locally (analysed at ${image.canvas.width} × ${image.canvas.height}). It is not uploaded.`)
      if (!saved) goTo('scale')
    } catch (error) {
      if (current !== fileRun.current) return
      setFileError(error.message)
    } finally {
      if (current === fileRun.current) setReadingPhoto(false)
    }
  }

  function clearFile() {
    if (fileInput.current) fileInput.current.value = ''
  }

  function newInspection() {
    fileRun.current++
    clearFile()
    setReadingPhoto(false)
    setSourceHash(null)
    setFileError('')
    setSaved(null)
    setPhoto(null)
    setImageSize(null)
    setRegions({ roi: null, reference: null })
    setSegment({ rollId: '', startMm: '0', widthMm: '', lengthMm: '' })
    setRulers({ ruler: { px: '', mm: '', line: null }, ruler2: { px: '', mm: '', line: null } })
    setSamePlane(false)
    resetAnalysis()
    setProblem(null)
    setStatus('Started a new inspection.')
    goTo('photo')
  }

  function onDraw(shape) {
    const sx = photo.scaleX
    const sy = photo.scaleY
    if (mode === 'ruler' || mode === 'ruler2') {
      const px = Math.hypot((shape.x2 - shape.x1) * sx, (shape.y2 - shape.y1) * sy)
      setRulers(value => ({ ...value, [mode]: { ...value[mode], px: String(round(px)), line: shape } }))
      return
    }
    const rect = clampRegion({ x: Math.min(shape.x1, shape.x2) * sx, y: Math.min(shape.y1, shape.y2) * sy,
      w: Math.abs(shape.x2 - shape.x1) * sx, h: Math.abs(shape.y2 - shape.y1) * sy }, imageSize)
    if (mode === 'defect') addManual(rect)
    else {
      setRegions(value => ({ ...value, [mode]: workerRegion(rect, photo).original }))
      resetAnalysis()
      setStatus('The region changed. Scan the new selection before saving.')
    }
  }

  function addManual(rect) {
    const roi = regions.roi
    if (rect.x < roi.x || rect.y < roi.y || rect.x + rect.w > roi.x + roi.w || rect.y + rect.h > roi.y + roi.h) {
      setStatus('Draw the defect box inside the inspection region.')
      return
    }
    const boxId = 'manual-' + counter
    setCandidates(value => [...value, { id: boxId, boxPx: rect, areaPx: Math.max(1, Math.round(rect.w * rect.h)), typeHint: 'other', deviation: 0 }])
    setDecisions(value => ({ ...value, [boxId]: { type: 'other', status: 'pending' } }))
    setCurrentId(boxId)
    setStatus('Manual box ' + boxId + ' added. Choose its type and decision.')
  }

  async function runScan() {
    if (!photo) return
    const roi = workerRegion(regions.roi, photo)
    const reference = workerRegion(regions.reference, photo)
    setRegions({ roi: roi.original, reference: reference.original })
    const { canvas, scaleX, scaleY } = photo
    const rgba = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data
    setPlan(null)
    const result = await scan.run({ rgba, width: canvas.width, height: canvas.height, roi: roi.preview, reference: reference.preview,
      threshold, minArea, scaleX, scaleY, flattenRadius, chroma, photoMode })
    if (!result) return
    setDetector(detectorSettings({ threshold, minArea, scaleX, scaleY, flattenRadius, chroma, photoMode }))
    setAnalysed(true)
    // Manual boxes survive a re-scan; detector candidates are replaced.
    setCandidates(value => [...value.filter(item => item.id.startsWith('manual-')), ...result.candidates.map(
      ({ id: cid, boxPx, areaPx, typeHint, deviation }) => ({ id: cid, boxPx, areaPx, typeHint, deviation }))])
    setDecisions(value => Object.fromEntries([
      ...Object.entries(value).filter(([key]) => key.startsWith('manual-')),
      ...result.candidates.map(candidate => [candidate.id, { type: candidate.typeHint, status: 'pending' }]),
    ]))
    setSelected(new Set())
    setCurrentId(null)
    goTo('review')
    setStatus(`${result.candidates.length} candidates at z > ${threshold} and area ≥ ${minArea} px${flattenRadius ? `, shading correction ${flattenRadius} px` : ''}${chroma ? ', colour channels on' : ''}. Review each one; the detector does not find every defect.`)
  }

  function decide(ids, change) {
    setDecisions(value => Object.fromEntries(Object.entries(value).map(([key, item]) => [key, ids.includes(key) ? { ...item, ...change } : item])))
  }

  function decideCurrent(status) {
    const next = nextPending(boxes, current.id)
    decide([current.id], { status })
    setCurrentId(next ?? current.id)
    setStatus(`Candidate ${boxes.indexOf(current) + 1} ${status}. ` +
      (next ? `Candidate ${boxes.findIndex(box => box.id === next) + 1} is next.` : 'Every candidate is decided.'))
  }

  function onReviewKey(event) {
    const action = step === 'review' && current && reviewKey(event)
    if (!action) return
    event.preventDefault()
    if (action === 'approve') decideCurrent('approved')
    else if (action === 'reject') decideCurrent('rejected')
    else setCurrentId(boxes[Math.max(0, Math.min(boxes.length - 1, boxes.indexOf(current) + (action === 'next' ? 1 : -1)))].id)
  }

  function pick(boxId, select) {
    if (select) return toggle(boxId)
    setCurrentId(boxId)
    if (step !== 'review') goTo('review')
  }

  function merge() {
    const chosen = boxes.filter(box => selected.has(box.id))
    if (chosen.length < 2) return setStatus('Select at least two boxes to merge.')
    const x = Math.min(...chosen.map(box => box.boxPx.x))
    const y = Math.min(...chosen.map(box => box.boxPx.y))
    const boxPx = { x, y, w: Math.max(...chosen.map(box => box.boxPx.x + box.boxPx.w)) - x, h: Math.max(...chosen.map(box => box.boxPx.y + box.boxPx.h)) - y }
    const type = chosen.every(box => box.type === chosen[0].type) ? chosen[0].type : 'other'
    const merged = { id: 'manual-' + counter + '-merged', boxPx, areaPx: chosen.reduce((sum, box) => sum + box.areaPx, 0), typeHint: type,
      deviation: Math.max(...chosen.map(box => box.deviation)) }
    replace(chosen, [merged], type)
    setStatus('Merged ' + chosen.length + ' boxes into ' + merged.id + '.')
  }

  function split() {
    const chosen = boxes.filter(box => selected.has(box.id))
    if (chosen.length !== 1) return setStatus('Select exactly one box to split.')
    const [box] = chosen
    const [size, axis] = box.boxPx.w >= box.boxPx.h ? ['w', 'x'] : ['h', 'y']
    const half = box.boxPx[size] / 2
    const parts = [0, 1].map(index => ({
      id: 'manual-' + counter + '-split-' + (index + 1), boxPx: { ...box.boxPx, [axis]: box.boxPx[axis] + index * half, [size]: half },
      areaPx: Math.max(1, Math.round(box.areaPx / 2)), typeHint: box.type, deviation: box.deviation,
    }))
    replace(chosen, parts, box.type)
    setStatus('Split ' + box.id + ' along its long side.')
  }

  function replace(previous, next, type) {
    const removed = new Set(previous.map(box => box.id))
    setCandidates(value => [...value.filter(item => !removed.has(item.id)), ...next])
    setDecisions(value => ({ ...Object.fromEntries(Object.entries(value).filter(([key]) => !removed.has(key))),
      ...Object.fromEntries(next.map(item => [item.id, { type, status: 'pending' }])) }))
    setSelected(new Set(next.map(item => item.id)))
    setCurrentId(next[0].id)
  }

  function toggle(boxId) {
    setSelected(value => {
      const next = new Set(value)
      if (next.has(boxId)) next.delete(boxId)
      else next.add(boxId)
      return next
    })
  }

  function fillSegmentFromRoi() {
    if (!calibration.pixelsPerMm) return setStatus('Calibrate the ruler before measuring the region.')
    setSegment(value => ({ ...value, widthMm: String(round(regions.roi.w / calibration.pixelsPerMm, 1)),
      lengthMm: String(round(regions.roi.h / calibration.pixelsPerMm, 1)) }))
  }

  async function save() {
    const current = fileRun.current
    setBusy('save')
    setProblem(null)
    try {
      const body = saved ? Object.fromEntries(Object.entries(input).filter(([key, value]) => JSON.stringify(value) !== JSON.stringify(saved[key]))) : input
      const version = saved && (saved.revision === undefined ? '?updatedAt=' + encodeURIComponent(saved.updatedAt) : '?revision=' + saved.revision)
      const result = saved ? await api('/inspections/' + saved.id + version, { method: 'PATCH', body }) : await api('/inspections', { method: 'POST', body })
      // Only creation can bind a new file. Edits carry forward the existing source.
      const digest = saved ? sourceHash : photo?.sha256
      rememberSource(result, digest)
      setListVersion(value => value + 1)
      if (current !== fileRun.current) return
      setSourceHash(digest)
      setSaved(result)
      setPlan(null)
      setStatus(saved ? 'Inspection updated. Any earlier score was invalidated.' : 'Inspection saved (geometry and decisions only, no image).')
    } catch (error) {
      report(error)
    } finally {
      setBusy('')
    }
  }

  async function score() {
    const current = fileRun.current
    setBusy('score')
    setProblem(null)
    try {
      const body = { profileVersion: profile.id, revision: saved.revision, updatedAt: saved.updatedAt }
      const result = await api('/inspections/' + saved.id + '/score', { method: 'POST', body })
      if (current !== fileRun.current) return
      // Scoring never creates a revision or transfers the photo binding to another one.
      if (!sameInspectionVersion(saved, result)) {
        setListVersion(value => value + 1)
        throw new Error('The inspection changed. Reopen it before scoring.')
      }
      setSaved(result)
      setListVersion(value => value + 1)
      setStatus(`Server score: ${round(result.result.score100)} points per 100 yd², ${result.result.grade} (profile ${profile.id}, threshold ${profile.reviewThreshold}).`)
      goTo('report')
    } catch (error) {
      if (current === fileRun.current) report(error)
    } finally {
      setBusy('')
    }
  }

  async function exportPdf() {
    setBusy('pdf')
    setProblem(null)
    try {
      const current = await api('/inspections/' + saved.id)
      if (!sameInspectionVersion(saved, current) || !current.result) {
        throw new Error('This inspection changed. Reopen the saved inspection before exporting.')
      }
      await downloadQualityReport({ inspection: current, profile, operator, photo: sourceHash ? photo : null,
        photoSha256: photo ? sourceHash : null, plan: plan?.inspectionId === saved.id ? plan : null })
      setStatus('Quality report PDF created on this device.')
    } catch (error) {
      report(error)
    } finally {
      setBusy('')
    }
  }

  function open(item) {
    fileRun.current++
    setProblem(null)
    clearFile()
    setReadingPhoto(false)
    setFileError('')
    const digest = readSource(item)
    setSourceHash(digest)
    setSaved(item)
    setDetector(item.detector ?? null)
    setAnalysed(true)
    // A later re-scan uses the stored settings instead of whatever the form showed.
    const restored = restoreDetectorSettings(item.detector)
    if (restored) {
      setPhotoMode(restored.photoMode)
      if (restored.photoMode) setPhotoColour(restored.chroma)
      else setReferenceColour(restored.chroma)
      setThreshold(restored.threshold)
      setMinArea(restored.minArea)
      setFlattenRadius(restored.flattenRadius)
    }
    setImageSize(item.imageSize)
    setRegions({ roi: item.roi, reference: item.reference })
    setCandidates(item.candidates)
    const decided = Object.fromEntries(item.confirmed.map(({ id: cid, type, status: decision }) => [cid, { type, status: decision }]))
    setDecisions(Object.fromEntries(item.candidates.map(candidate => [candidate.id,
      decided[candidate.id] ?? { type: DEFECT_TYPES.includes(candidate.typeHint) ? candidate.typeHint : 'other', status: 'pending' }])))
    setSegment({ rollId: item.rollId, startMm: String(item.segment.startMm), widthMm: String(item.segment.widthMm), lengthMm: String(item.segment.lengthMm) })
    // The saved scale is restored as a 1 mm ruler so the same pixelsPerMm is reused exactly.
    setRulers({ ruler: { px: item.pixelsPerMm ? String(item.pixelsPerMm) : '', mm: item.pixelsPerMm ? '1' : '', line: null }, ruler2: { px: '', mm: '', line: null } })
    setSamePlane(item.pixelsPerMm !== null)
    setPlan(null)
    scan.reset()
    setPhoto(null)
    setCurrentId(null)
    goTo(item.result ? 'report' : reviewComplete(item) ? 'score' : 'review')
    setStatus(`Opened ${item.rollId}. ` + (digest ? 'Load the original photo to see overlays and evidence.'
      : 'No verified photo in this tab. Reports will omit photo evidence.')
      + (item.detector && !restored ? ' The stored scan settings could not be read, so check them before any re-scan.' : ''))
  }

  const inputProblems = []
  if (input) {
    if (!input.rollId) inputProblems.push('Enter a roll ID.')
    if (!(input.segment.widthMm > 0) || !(input.segment.lengthMm > 0) || !(input.segment.startMm >= 0)) inputProblems.push('Enter the segment width, length and start in mm.')
  }
  const ready = !scan.running && analysed
  const photoBlocked = readingPhoto || Boolean(fileError)
  const canSave = user && input && ready && !photoBlocked && !inputProblems.length && dirty && !busy
  const canScore = user && saved && ready && !photoBlocked && !dirty && !busy && !pending

  const scored = Boolean(saved?.result && !dirty && ready)
  const started = Boolean(regions.roi)
  const items = {
    photo: { open: true, done: Boolean(photo), detail: photo ? fileName : saved ? 'Original not loaded' : readingPhoto ? 'Reading' : 'Choose a file' },
    scale: { open: started, done: Boolean(calibration.pixelsPerMm), detail: calibration.pixelsPerMm ? round(calibration.pixelsPerMm) + ' px per mm' : 'Not calibrated' },
    scan: { open: started && Boolean(photo), done: ready, detail: scan.running ? Math.round(scan.progress * 100) + '%' : ready ? boxes.length + (boxes.length === 1 ? ' candidate' : ' candidates') : 'Not scanned' },
    review: { open: started, done: boxes.length > 0 && !pending, detail: boxes.length ? boxes.length - pending + ' of ' + boxes.length + ' done' : ready ? 'Nothing to review' : 'After the scan' },
    score: { open: started, done: scored, detail: scored ? round(saved.result.score100) + ' points' : saved && !dirty ? 'Not scored' : 'After review' },
    report: { open: started, done: false, detail: scored ? 'PDF ready' : 'After the score' },
  }
  const tools = photo && TOOLS[step]
  const photoModeUsed = detector ? Boolean(restoreDetectorSettings(detector)?.photoMode) : photoMode
  const accuracy = <p className="lt-accuracy">{ACCURACY[photoModeUsed ? 'photo' : 'reference']} Look over the whole cloth too.</p>
  const warnings = scan.result?.warnings.map(warning => <p key={warning.code} className="lt-warning" role="alert">{warning.message}</p>)
  const scanFirst = !ready && !scan.running && <p>Complete a scan of the selected fabric before saving or scoring this photo.</p>
  const title = <h2 ref={heading} tabIndex={-1} id={id + 'step'}>{STEP_NAMES[step]}</h2>

  return <PageShell room="navy" className="lt-room">
    <RoomHeader title="Forensics" className="lt-header"
      description="Loomtrace marks candidates with fixed pixel rules. You decide which are defects. It is not an AI diagnosis or a certification.">
      {(saved || photo) && <div className="lt-roll">{segment.rollId && <strong>{segment.rollId}</strong>}
        <Button variant="text" onClick={newInspection}>New inspection</Button></div>}
    </RoomHeader>
    <Steps items={items} step={step} onStep={goTo} />
    <p aria-live="polite" className="lt-status">{status}</p>
    {problem && <ErrorState error={problem.code === 'PARTIAL_SEGMENT' ? problem.message + ' Partial area only.' : problem} />}

    <div className="lt-work" onKeyDown={onReviewKey}>
      <div className="lt-stage-wrap"><div className="lt-stage-sticky">
        {photo ? <ImageStage photo={photo} regions={regions} rulers={rulers} boxes={boxes} current={step === 'review' ? current?.id : null}
          selected={selected} result={scan.result} layer={layer} zoom={zoom} mode={mode} scan={scan} onDraw={onDraw} onPick={pick} />
          : <EmptyState className="lt-placeholder"><p>{saved ? `Load the original ${saved.imageSize.w} × ${saved.imageSize.h} px photo to view overlays.`
            : 'Load a fabric photo. It is processed in this browser and is not uploaded.'}</p></EmptyState>}
        {photo && <div className="lt-stage-foot">
          {tools && <Segmented label="Drawing tool" options={tools.map(([value, label]) => ({ value, label }))} value={mode} onChange={setMode} />}
          <div className="lt-view">
            <Field label="Overlay" id={id + 'layer'}><select id={id + 'layer'} value={layer} onChange={event => setLayer(event.target.value)}>
              <option value="boxes">Boxes only</option><option value="mask">X-ray mask</option><option value="heat">Heatmap</option></select></Field>
            <Field label={'Zoom ' + zoom + '×'} id={id + 'zoom'}><input id={id + 'zoom'} type="range" min="1" max="4" step="0.5" value={zoom}
              onChange={event => setZoom(Number(event.target.value))} /></Field>
          </div>
          <p>{calibration.pixelsPerMm ? `Region ${round(regions.roi.w / calibration.pixelsPerMm, 0)} × ${round(regions.roi.h / calibration.pixelsPerMm, 0)} mm. `
            : `Photo ${photo.originalWidth} × ${photo.originalHeight} px. `}
            Dashed boxes with a number are waiting, solid boxes are approved, crossed boxes are rejected.</p>
        </div>}
      </div></div>

      <section className="lt-panel stack" aria-labelledby={id + 'step'}>
        {step === 'photo' && <>
          {title}
          <p>Use uniform light, a flat camera directly above the fabric and a ruler on the same plane. Shadows, folds and perspective imitate defects.</p>
          <Field label="Fabric photo (PNG, JPEG or WebP up to 10 MB and 16 MP)" id={id + 'file'} error={fileError}>
            <input ref={fileInput} id={id + 'file'} type="file" disabled={Boolean(busy)} accept="image/png,image/jpeg,image/webp" aria-describedby={fileError ? id + 'file-error' : undefined}
              onChange={event => chooseFile(event.target.files[0])} />
          </Field>
          {photo && <p className="muted">Loaded: {fileName}</p>}
          {saved && fileError && <Button variant="quiet" onClick={() => { clearFile(); setFileError('') }}>Continue without photo</Button>}
          {saved && !photo && !analysed && <p>Complete a scan of the selected fabric before saving or scoring this photo.</p>}
          <label className="lt-check"><input type="checkbox" checked={patterned} onChange={event => setPatterned(event.target.checked)} />
            Patterned fabric (stripe, plaid, print)</label>
          {patterned && <p role="note">Choose a reference covering whole pattern repeats in the same phase as the region. A mismatched phase is reported as a warning.</p>}
          {started && <div><Button onClick={() => goTo('scale')}>Continue to Scale</Button></div>}
        </>}

        {step === 'scale' && started && <>
          {title}
          {photo && <p>Drag along the ruler in the photo, or type its length in pixels. Then enter what it measures in millimetres.</p>}
          {['ruler', 'ruler2'].map(name => {
            const fields = <fieldset className="lt-grid2"><legend>{name === 'ruler' ? 'Ruler' : 'Optional second ruler (other axis)'}</legend>
              <Field label="Measured length (px)" id={id + name + 'px'}><input id={id + name + 'px'} type="number" min="0" step="0.01" value={rulers[name].px}
                onChange={event => setRulers(value => ({ ...value, [name]: { ...value[name], px: event.target.value, line: null } }))} /></Field>
              <Field label="Known length (mm)" id={id + name + 'mm'}><input id={id + name + 'mm'} type="number" min="0" step="0.1" value={rulers[name].mm}
                onChange={event => setRulers(value => ({ ...value, [name]: { ...value[name], mm: event.target.value } }))} /></Field>
            </fieldset>
            return name === 'ruler' ? <div key={name}>{fields}</div> :
              <details key={name}><summary>Check perspective with a second ruler</summary>{fields}</details>
          })}
          <label className="lt-check"><input type="checkbox" checked={samePlane} onChange={event => setSamePlane(event.target.checked)} />
            The ruler lies flat on the same plane as the fabric</label>
          <p aria-live="polite">{calibration.error ? <span className="error">{calibration.error}</span>
            : calibration.pixelsPerMm ? `Scale ${round(calibration.pixelsPerMm, 4)} px/mm (e.g. 400 px / 100 mm = 4 px/mm)` : 'Not calibrated: only pixel sizes and a schematic cut are available.'}</p>
          <details><summary>Inspection region and sound reference</summary><div className="stack">
            <p className="muted">Coordinates are original image pixels{photo ? ` (preview ×${round(photo.scaleX, 3)})` : ''}. A change clears the last scan.</p>
            {['roi', 'reference'].map(name => <fieldset key={name} className="lt-grid4"><legend>{name === 'roi' ? 'Inspection region (ROI)' : 'Sound reference'}</legend>
              {AXES.map(([axis, label]) => <Field key={axis} label={label} id={id + name + axis}>
                <input id={id + name + axis} type="number" min="0" step="1" value={round(regions[name][axis], 1)} onChange={event => {
                  const value = Number(event.target.value)
                  if (!Number.isFinite(value)) return
                  const rect = clampRegion({ ...regions[name], [axis]: value }, imageSize)
                  resetAnalysis()
                  setRegions(current => ({ ...current, [name]: photo ? workerRegion(rect, photo).original : rect }))
                }} /></Field>)}
            </fieldset>)}
          </div></details>
          <div><Button onClick={() => goTo(photo ? 'scan' : 'review')}>{photo ? 'Continue to Scan' : 'Continue to Review'}</Button></div>
        </>}

        {step === 'scan' && photo && started && <>
          {title}
          <label className="lt-check"><input type="checkbox" checked={photoMode} disabled={scan.running}
            onChange={event => setPhotoMode(event.target.checked)} />Photo mode (local contrast)</label>
          {photoMode && <p>Use on unevenly lit fabric to reduce false alarms. Faint or broad defects can be missed.
            Check the entire region and add missing boxes manually. An empty scan does not establish that the fabric is clear.</p>}
          <Field label={'Sensitivity threshold z = ' + threshold} id={id + 'z'}><input id={id + 'z'} type="range" min="1.5" max="8" step="0.5" value={threshold}
            onChange={event => setThreshold(Number(event.target.value))} /></Field>
          <details><summary>Area, shading and color</summary><div className="stack">
            <Field label="Minimum area (preview px)" id={id + 'area'}><input id={id + 'area'} type="number" min="1" max="10000" step="1" value={minArea}
              onChange={event => setMinArea(Math.max(1, Math.round(Number(event.target.value) || 1)))} /></Field>
            <Field label="Shading correction radius (preview px, 0 = off)" id={id + 'flatten'}><input id={id + 'flatten'} type="number" min="0"
              max={MAX_FLATTEN_RADIUS} step="1" value={flattenRadius}
              onChange={event => setFlattenRadius(Math.min(MAX_FLATTEN_RADIUS, Math.max(0, Math.round(Number(event.target.value) || 0))))} /></Field>
            <label className="lt-check"><input type="checkbox" checked={chroma} disabled={scan.running}
              onChange={event => (photoMode ? setPhotoColour : setReferenceColour)(event.target.checked)} />
              Colour channels (coloured stains on pale fabric)</label>
            <p className="muted">Shading correction subtracts the local mean brightness, which reduces folds and uneven light but also weakens
              large uniform stains. Changes apply on the next scan. Review every box, especially near seams, prints and folds.</p>
          </div></details>
          {analysed && detector && <p className="muted">Last scan · {detector.algorithmVersion} · z {detector.threshold} · minimum {detector.minArea} px</p>}
          <div className="actions">
            <Button onClick={runScan} disabled={scan.running}>{candidates.length ? 'Re-scan' : 'Scan region'}</Button>
            <Button variant="text" onClick={scan.cancel} disabled={!scan.running}>Cancel</Button>
            <progress max="1" value={scan.progress} aria-label="Scan progress">{Math.round(scan.progress * 100)}%</progress>
          </div>
          {scanFirst}
          {scan.error && <ErrorState error={scan.error} />}
          {warnings}
          {accuracy}
        </>}

        {step === 'review' && started && <>
          {title}
          {warnings}
          {!boxes.length ? <EmptyState><p>{ready ? 'The scan marked nothing. That does not mean the cloth is clear: look it over and use “Add defect box” under the photo.'
            : 'No candidates yet. Scan the region, or draw boxes with “Add defect box” under the photo.'}</p>
            {photo && !ready && <Button onClick={() => goTo('scan')}>Go to Scan</Button>}</EmptyState> : <>
            <CandidatePanel photo={photo} boxes={boxes} current={current} pixelsPerMm={calibration.pixelsPerMm} profile={profile}
              onType={type => decide([current.id], { type })} onDecide={decideCurrent} onMove={setCurrentId} />
            {!pending && <div className="stack"><p>Every candidate is decided. Add any defect the scan missed, then score the segment.</p>
              <div><Button variant="quiet" onClick={() => goTo('score')}>Continue to Score</Button></div></div>}
          </>}
          {accuracy}
        </>}

        {step === 'score' && started && <>
          {title}
          <div className="lt-grid2">
            <Field label="Roll ID" id={id + 'roll'}><input id={id + 'roll'} maxLength={120} value={segment.rollId}
              onChange={event => setSegment(value => ({ ...value, rollId: event.target.value }))} /></Field>
            <Field label="Segment start along roll (mm)" id={id + 'start'}><input id={id + 'start'} type="number" min="0" step="0.1" value={segment.startMm}
              onChange={event => setSegment(value => ({ ...value, startMm: event.target.value }))} /></Field>
            <Field label="Full fabric width (mm)" id={id + 'width'}><input id={id + 'width'} type="number" min="0" step="0.1" value={segment.widthMm}
              onChange={event => setSegment(value => ({ ...value, widthMm: event.target.value }))} /></Field>
            <Field label="Inspected length (mm)" id={id + 'length'}><input id={id + 'length'} type="number" min="0" step="0.1" value={segment.lengthMm}
              onChange={event => setSegment(value => ({ ...value, lengthMm: event.target.value }))} /></Field>
          </div>
          <div><Button variant="text" onClick={fillSegmentFromRoi}>Use calibrated ROI size</Button></div>
          {coverage && <p className={coverage.full ? undefined : 'lt-warning'} aria-live="polite">ROI measures {round(coverage.roiWidthMm, 1)} × {round(coverage.roiLengthMm, 1)} mm.
            {coverage.full ? ' It covers the declared full-width segment.' : ' Partial area: it does not match the declared segment, so no normalized score or production cut plan.'}</p>}
          {inputProblems.map(text => <p key={text}>{text}</p>)}
          {photoBlocked && <p>{readingPhoto ? 'The photo is still loading.' : 'The chosen photo was refused. Correct it in the Photo step.'}</p>}
          {scanFirst}
          {!user && <p>Analysis runs locally without an account. <Link to="/login" state={{ from: '/forensics' }}>Sign in</Link> to save, score and plan cuts.</p>}
          {saved && dirty && <p>Unsaved changes. Saving invalidates the stored score.</p>}
          {pending > 0 && <p>Decide every pending box before scoring. {pending} left.</p>}
          <div className="actions">
            <Button variant={saved && !dirty ? 'quiet' : 'primary'} onClick={save} disabled={!canSave}>{busy === 'save' ? 'Saving…' : saved ? 'Save changes' : 'Save inspection'}</Button>
            <Button variant={saved && !dirty ? 'primary' : 'quiet'} onClick={score} disabled={!canScore || !profile}>{busy === 'score' ? 'Scoring…' : 'Score on server'}</Button>
          </div>
          {profileError && <p className="lt-warning">Formal scoring is blocked: the source inspection profile {DEFAULT_PROFILE_ID} is unavailable ({profileError.code ?? profileError.message}). Detection and review still work.</p>}
          {profile && <p className="muted">Scoring profile <a href={profile.sourceUrl} target="_blank" rel="noreferrer">{profile.id}</a> · review threshold {profile.reviewThreshold} points per {profile.reportAreaYd2} yd². {profile.context}</p>}
        </>}

        {step === 'report' && started && <>
          {title}
          {scored ? <>
            <dl className="lt-facts"><div><dt>Points per 100 yd²</dt><dd>{round(saved.result.score100)}</dd></div>
              <div><dt>Grade</dt><dd>{saved.result.grade.replaceAll('-', ' ')}</dd></div></dl>
            <Field label="Operator name for the report" id={id + 'operator'}><input id={id + 'operator'} maxLength={80} value={operator}
              onChange={event => setOperator(event.target.value)} /></Field>
            {(!photo || !sourceHash) && <p>The PDF will omit photo evidence until the original file is verified.</p>}
            <div><Button onClick={exportPdf} disabled={Boolean(busy) || photoBlocked}>{busy === 'pdf' ? 'Preparing PDF…' : 'Download PDF report'}</Button></div>
          </> : <EmptyState><p>The quality report opens after the segment is saved and scored on the server. Ghost Cut below can already plan around the approved boxes.</p>
            <Button onClick={() => goTo('score')}>Go to Score</Button></EmptyState>}
        </>}
      </section>
    </div>

    {/* Ghost Cut keeps its pieces while another step is open. */}
    {started && <div hidden={step !== 'report'}>
      {scored && <section className="section-rule stack" aria-labelledby={id + 'result'}><h2 id={id + 'result'}>Quality report</h2>
        <QualityTable inspection={saved} profile={profile} /></section>}
      <GhostCut inspection={saved && !dirty ? saved : input} serverReady={Boolean(ready && !photoBlocked && saved && !dirty && reviewComplete(saved))}
        user={user} onPlan={setPlan} plan={plan} />
    </div>}

    {step === 'review' && boxes.length > 0 && <details className="section-rule lt-all"><summary>All candidates</summary>
      <div className="stack">
        <p>Select boxes here, or hold Shift and click them in the photo, to decide, merge or split them together.</p>
        <div className="actions">
          <Button variant="text" onClick={() => setSelected(new Set(boxes.map(box => box.id)))}>Select all</Button>
          <Button variant="text" onClick={() => setSelected(new Set())} disabled={!selected.size}>Clear selection</Button>
          <Button variant="text" onClick={() => decide([...selected], { status: 'approved' })} disabled={!selected.size}>Approve selected</Button>
          <Button variant="text" onClick={() => decide([...selected], { status: 'rejected' })} disabled={!selected.size}>Reject selected</Button>
          <Button variant="text" onClick={merge} disabled={selected.size < 2}>Merge</Button>
          <Button variant="text" onClick={split} disabled={selected.size !== 1}>Split</Button>
        </div>
        <div className="table-scroll lt-candidates"><table>
          <thead><tr><th scope="col">Select</th><th scope="col">Box</th><th scope="col">Size (px)</th><th scope="col">z / hint</th>
            <th scope="col">Type</th><th scope="col">Decision</th></tr></thead>
          <tbody>{boxes.map((box, index) => <tr key={box.id}>
            <td><label className="lt-check"><input type="checkbox" checked={selected.has(box.id)} onChange={() => toggle(box.id)} aria-label={'Select ' + box.id} /></label></td>
            <th scope="row">{index + 1} <span className="muted">{box.id}</span></th>
            <td>{round(box.boxPx.w, 0)} × {round(box.boxPx.h, 0)}{calibration.pixelsPerMm
              ? ` · ${round(Math.max(box.boxPx.w, box.boxPx.h) / calibration.pixelsPerMm, 1)} mm` : ''}</td>
            <td>{round(box.deviation, 1)} · {box.typeHint}</td>
            <td><select aria-label={'Type of ' + box.id} value={box.type} onChange={event => decide([box.id], { type: event.target.value })}>
              {DEFECT_TYPES.map(type => <option key={type} value={type}>{TYPE_LABELS[type]}</option>)}</select></td>
            <td><select aria-label={'Decision for ' + box.id} value={box.status} onChange={event => decide([box.id], { status: event.target.value })}>
              <option value="pending">Pending</option><option value="approved">Approve</option><option value="rejected">Reject</option></select></td>
          </tr>)}</tbody>
        </table></div>
      </div></details>}

    {user && <section className="section-rule stack" aria-labelledby={id + 'saved'}>
      <h2 id={id + 'saved'}>Saved inspections</h2>
      <SavedInspections refresh={listVersion} onOpen={open} />
    </section>}
  </PageShell>
}
