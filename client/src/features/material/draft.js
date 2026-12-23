import { Composition, FabricSpec, Id, Slug, Source } from '@waldorf/contracts'
import { blendTotal, checkBlend, MAX_FIBERS } from './blend.js'
import { canonicalPattern, validPattern } from './pattern.js'
import { parseLabelHandoff, parsePaletteHandoff } from './ports.js'
import { wovenRepeat } from './weave.js'

export const draftLimit = 40
export const defaultPattern = { kind: 'solid', colors: ['#A1AD98', '#354C41'], scale: 1, angleDeg: 0, repeat: 1 }
export const defaultOffsets = { offsetX: 0, offsetY: 0 }
export const defaultWeave = { ...wovenRepeat('plain', 2, 2), warpColor: '#A1AD98', weftColor: '#354C41' }
const storedFabricFields = FabricSpec.pick({ structure: true, pattern: true, weave: true, modelId: true, sources: true })
const textLimits = { name: 120, targetGsm: 12, use: 100, widthMm: 12, finish: 100, density: 12 }

export function newDraft(spec, name = '') {
  return {
    name, composition: (spec?.composition ?? []).map(row => ({ fiberId: row.fiberId, pct: String(row.pct), locked: false })),
    structure: spec?.structure ?? 'plain', pattern: spec?.pattern ?? defaultPattern, weave: spec?.weave ?? defaultWeave,
    targetGsm: String(spec?.targetGsm ?? ''), use: spec?.use ?? '', modelId: spec?.modelId ?? 'dress',
    sources: spec?.sources ?? [], catalogOrigin: spec?.catalogOrigin ?? null,
    widthMm: '', finish: '', density: '', offsets: defaultOffsets,
  }
}

export function draftNumber(raw, maximum) {
  if (raw.trim() === '') return null
  const value = Number(raw)
  return /^\d+(?:\.\d+)?$/.test(raw.trim()) && Number.isFinite(value) && value > 0 && value <= maximum ? value : NaN
}

export function draftSpec(draft, permitted) {
  const blendIssue = checkBlend(draft.composition, permitted)
  if (blendIssue) return { issue: blendIssue }
  if (!validPattern(draft.pattern)) return { issue: 'Review the pattern palette, scale, angle and repeat count.' }
  const targetGsm = draftNumber(draft.targetGsm, 6000)
  if (Number.isNaN(targetGsm)) return { issue: 'Enter a target weight above 0 and up to 6000 g/m².' }
  if (Number.isNaN(draftNumber(draft.widthMm, 100000)) || Number.isNaN(draftNumber(draft.density, 10000))) {
    return { issue: 'Review the local width and density values.' }
  }
  const parsed = FabricSpec.safeParse({
    composition: draft.composition.map(row => ({ fiberId: row.fiberId, pct: Number(row.pct) })),
    structure: draft.structure, pattern: canonicalPattern(draft.pattern), weave: draft.weave, targetGsm,
    use: draft.use.trim() || null, modelId: draft.modelId, sources: draft.sources,
    ...(draft.catalogOrigin && { catalogOrigin: draft.catalogOrigin }),
  })
  return parsed.success ? { spec: parsed.data } : { issue: parsed.error.issues[0]?.message ?? 'Review the draft fields.' }
}

export function previewSpec(draft) {
  return { structure: draft.structure, pattern: draft.pattern, weave: draft.weave, modelId: draft.modelId }
}

export function summaryOf(draft) {
  return {
    structure: draft.structure, motif: draft.pattern.kind, palette: draft.pattern.colors.join(', '),
    composition: draft.composition.map(row => row.fiberId + ' ' + row.pct + '%').join(', ') || 'Empty blend',
    total: blendTotal(draft.composition),
  }
}

// Mirror sends a complete FabricSpec with only the motif changed. Retain local
// metadata when the payload matches the current blend in every other field.
function receiveDraft(spec, previous) {
  const current = previous && draftSpec(previous).spec
  if (current && sameWorkspaceSpec({ ...current, pattern: { ...current.pattern, kind: spec.pattern.kind } }, spec)) {
    return { ...previous, pattern: spec.pattern }
  }
  return newDraft(spec)
}

export function startDraftHistory({ workspace, saved, loaded, replayed }) {
  if (!loaded && workspace && (!saved || !replayed)) {
    return { past: saved ? [saved.draft] : [], next: [], draft: receiveDraft(workspace, saved?.draft), workspaceReceipt: workspace }
  }
  const draft = saved?.draft ?? newDraft(loaded?.spec, loaded?.name)
  return { past: [], next: [], draft: loaded ? { ...draft, catalogOrigin: loaded.spec.catalogOrigin ?? null } : draft,
    workspaceReceipt: loaded ? null : saved?.workspaceReceipt ?? null }
}

export function sameWorkspaceSpec(left, right) {
  return JSON.stringify(left ?? null) === JSON.stringify(right ?? null)
}

export function isWorkspaceReplay(incoming, previous, receipt) {
  if (!incoming) return false
  if (previous) return incoming === previous
  return Boolean(receipt && sameWorkspaceSpec(incoming, receipt))
}

export function historyReducer(state, action) {
  if (action.type === 'undo') {
    if (!state.past.length) return state
    return { ...state, past: state.past.slice(0, -1), draft: state.past.at(-1), next: [state.draft, ...state.next] }
  }
  if (action.type === 'redo') {
    if (!state.next.length) return state
    return { ...state, past: [...state.past, state.draft], draft: state.next[0], next: state.next.slice(1) }
  }
  if (action.type === 'receive') {
    return { past: [...state.past.slice(1 - draftLimit), state.draft], draft: receiveDraft(action.spec, state.draft),
      next: [], workspaceReceipt: action.spec }
  }
  if (action.type === 'published') {
    // Sharing one's own draft is not an edit and must not add an Undo step.
    return sameWorkspaceSpec(state.workspaceReceipt, action.spec) ? state : { ...state, workspaceReceipt: action.spec }
  }
  const draft = typeof action.change === 'function' ? action.change(state.draft) : { ...state.draft, ...action.change }
  if (draft === state.draft) return state
  return { ...state, past: [...state.past.slice(1 - draftLimit), state.draft], draft, next: [] }
}

export function draftKey(userId, designId) {
  return 'waldorf.material.v1.' + userId + '.' + (designId ?? 'new')
}

function parseStoredOrigin(origin) {
  if (origin === null) return null
  if (!origin || typeof origin.dataVersion !== 'string' || !origin.dataVersion || origin.dataVersion.length > 180) {
    return undefined
  }
  const productId = Id.safeParse(origin.productId)
  const composition = Composition.safeParse(origin.composition)
  const source = Source.safeParse(origin.source)
  if (!productId.success || !composition.success || !source.success) return undefined
  return { productId: productId.data, dataVersion: origin.dataVersion, composition: composition.data, source: source.data }
}

export function parseLocalDraft(stored, version) {
  const value = stored?.draft
  if (stored?.version !== version || !value || !Object.entries(textLimits).every(([field, max]) =>
    typeof value[field] === 'string' && value[field].length <= max)) return null

  const validated = storedFabricFields.safeParse({
    structure: value.structure, pattern: value.pattern, weave: value.weave, modelId: value.modelId, sources: value.sources,
  })
  const { composition, offsets } = value
  if (!validated.success || !Array.isArray(composition) || composition.length > MAX_FIBERS || !composition.every(row =>
    Slug.safeParse(row?.fiberId).success && typeof row.pct === 'string' && row.pct.length <= 6 &&
    typeof row.locked === 'boolean') || new Set(composition.map(row => row.fiberId)).size !== composition.length ||
    !offsets || ![offsets.offsetX, offsets.offsetY].every(offset => Number.isFinite(offset) && Math.abs(offset) <= 1)) {
    return null
  }
  const catalogOrigin = parseStoredOrigin(value.catalogOrigin)
  if (catalogOrigin === undefined) return null

  try {
    const draft = { ...validated.data, ...Object.fromEntries(Object.keys(textLimits).map(field => [field, value[field]])),
      composition: composition.map(({ fiberId, pct, locked }) => ({ fiberId, pct, locked })),
      offsets: { offsetX: offsets.offsetX, offsetY: offsets.offsetY }, catalogOrigin }
    if (value.paletteOrigin !== undefined) draft.paletteOrigin = parsePaletteHandoff(value.paletteOrigin)
    if (value.labelOrigin !== undefined) draft.labelOrigin = parseLabelHandoff(value.labelOrigin)
    const receipt = FabricSpec.safeParse(stored.workspaceReceipt)
    return { draft, workspaceReceipt: receipt.success ? receipt.data : null }
  } catch { return null }
}

export function getLocalDraft(key, version) {
  try { return parseLocalDraft(JSON.parse(sessionStorage.getItem(key)), version) }
  catch { return null }
}

export function storeLocalDraft(key, version, draft, workspaceReceipt = null) {
  try { sessionStorage.setItem(key, JSON.stringify({ version, draft, workspaceReceipt })); return true }
  catch { return false }
}
