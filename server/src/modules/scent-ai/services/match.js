import { z } from 'zod'
import { FragranceSpec, Name, PageQuery, Perfume, Slug } from '@waldorf/contracts'
import { ApiError } from '../../../utils/http.js'
import {
  ATTRIBUTION, activeDatasetVersion, getActiveMetadata, loadPermittedNotes, loadPermittedPerfumes,
} from './catalog.js'
import { ALGORITHM_VERSION, LAYERS, WEIGHT_MODE, rankPerfumes } from './similarity.js'

export const DISCLAIMERS = Object.freeze([
  'Archival catalog comparison only; not a formula equivalence or allergen guarantee.',
])

const filtersSchema = z.strictObject({
  house: Name.optional(),
  family: Name.optional(),
})

export const FragranceMatchInput = z.strictObject({
  spec: FragranceSpec,
  filters: filtersSchema.default({}),
  page: PageQuery.shape.page,
  limit: PageQuery.shape.limit,
})

const LayerResult = z.strictObject({
  status: z.enum(['overlap', 'no_overlap', 'unknown_candidate', 'skipped_user_empty']),
  jaccard: z.number().min(0).max(1).nullable(),
  weight: z.number().min(0),
  commonNotes: z.array(Slug),
  missingNotes: z.array(Slug),
  extraNotes: z.array(Slug),
})

export const FragranceMatchItem = z.strictObject({
  perfume: Perfume,
  rankable: z.literal(true),
  score: z.number().min(0).max(100),
  coverage: z.number().min(0).max(1),
  rankScore: z.number().min(0).max(100),
  layers: z.strictObject({ top: LayerResult, heart: LayerResult, base: LayerResult }),
  knownLayers: z.array(z.enum(LAYERS)),
  unknownLayers: z.array(z.enum(LAYERS)),
  explanation: z.string().min(1),
  algorithmVersion: z.literal(ALGORITHM_VERSION),
  weightMode: z.literal(WEIGHT_MODE),
})

export const FragranceMatchResult = z.strictObject({
  items: z.array(FragranceMatchItem),
  unrankableCount: z.int().nonnegative(),
  totalEligible: z.int().nonnegative(),
  datasetVersion: z.string().min(1).nullable(),
  algorithmVersion: z.literal(ALGORITHM_VERSION),
  weightMode: z.literal(WEIGHT_MODE),
  attribution: z.string().min(1),
  disclaimers: z.array(z.string().min(1)).min(1),
  meta: z.strictObject({
    page: z.int().positive(),
    limit: z.int().positive(),
    total: z.int().nonnegative(),
  }),
})

function hasLayerKeys(input) {
  return input && typeof input === 'object' && !Array.isArray(input) &&
    (Object.hasOwn(input, 'top') || Object.hasOwn(input, 'heart') || Object.hasOwn(input, 'base'))
}

export function normalizeMatchInput(input) {
  return hasLayerKeys(input) && !Object.hasOwn(input, 'spec') ? { spec: input } : input
}

function referencedNoteIds(spec) {
  return [...new Set(LAYERS.flatMap(layer => spec[layer].map(item => item.noteId)))]
}

function filterPerfumes(perfumes, filters, familyByNote) {
  let eligible = perfumes
  if (filters.house !== undefined) {
    eligible = eligible.filter(perfume => perfume.house === filters.house)
  }
  if (filters.family !== undefined) {
    eligible = eligible.filter(perfume => LAYERS.some(layer => (
      Array.isArray(perfume[layer]) &&
      perfume[layer].some(noteId => familyByNote.get(noteId) === filters.family)
    )))
  }
  return eligible
}

export async function matchFragrance(input, ctx) {
  const parsed = FragranceMatchInput.parse(normalizeMatchInput(input))
  const [active, notes, perfumes] = await Promise.all([
    getActiveMetadata(),
    loadPermittedNotes(ctx),
    loadPermittedPerfumes(ctx),
  ])

  const noteIds = referencedNoteIds(parsed.spec)
  const familyByNote = new Map(notes.map(note => [note.id, note.family ?? null]))
  if (notes.length > 0) {
    const unknown = noteIds.filter(noteId => !familyByNote.has(noteId))
    if (unknown.length > 0) {
      throw new ApiError(
        422,
        'UNKNOWN_NOTE_ID',
        `Unknown catalog note ID(s): ${unknown.join(', ')}.`,
        { noteIds: unknown },
      )
    }
  }

  const eligible = filterPerfumes(perfumes, parsed.filters, familyByNote)
  const ranked = rankPerfumes(parsed.spec, eligible)
  const total = ranked.length
  const items = ranked.slice((parsed.page - 1) * parsed.limit, parsed.page * parsed.limit)

  return {
    items,
    unrankableCount: ranked.unrankableCount ?? 0,
    totalEligible: eligible.length,
    datasetVersion: activeDatasetVersion(active),
    algorithmVersion: ALGORITHM_VERSION,
    weightMode: WEIGHT_MODE,
    attribution: ATTRIBUTION,
    disclaimers: [...DISCLAIMERS],
    meta: { page: parsed.page, limit: parsed.limit, total },
  }
}
