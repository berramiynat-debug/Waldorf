import { z } from 'zod'
import mongoose from 'mongoose'
import { FragranceSpec, Name, Slug } from '@waldorf/contracts'
import { requireOwner } from '../../../middleware/session.js'
import { ApiError } from '../../../utils/http.js'
import { ATTRIBUTION, loadPermittedNotes } from './catalog.js'
import { matchFragrance, FragranceMatchItem } from './match.js'
import { ALGORITHM_VERSION as TWIN_ALGORITHM_VERSION, WEIGHT_MODE } from './similarity.js'

export const SIGNATURE_VERSION = 'signature-dna-v1'
export const PREFERENCES_COLLECTION = 'scentPreferences'
export const LAYERS = Object.freeze(['top', 'heart', 'base'])

export const Preferences = z.strictObject({
  favoriteNotes: z.array(Slug).max(30).default([]),
  avoidedNotes: z.array(Slug).max(30).default([]),
  favoriteHouses: z.array(Name).max(20).default([]),
  styleContext: Name.nullable().default(null),
})

export const SignatureInput = z.strictObject({
  action: z.enum(['compute', 'savePreferences', 'clearPreferences']).default('compute'),
  expectedVersion: z.int().min(0).optional(),
  preferences: Preferences.optional(),
  specs: z.array(FragranceSpec).max(10).optional(),
  limit: z.coerce.number().int().min(1).max(20).default(5),
})

const SignaturePreferences = z.strictObject({
  favoriteNotes: Preferences.shape.favoriteNotes,
  avoidedNotes: Preferences.shape.avoidedNotes,
  favoriteHouses: Preferences.shape.favoriteHouses,
  styleContext: Preferences.shape.styleContext,
  version: z.int().min(0),
  updatedAt: z.iso.datetime().nullable(),
})

const NoteFrequency = z.strictObject({
  noteId: Slug,
  name: Name,
  family: Name.nullable(),
  top: z.int().nonnegative(),
  heart: z.int().nonnegative(),
  base: z.int().nonnegative(),
  total: z.int().nonnegative(),
  frequency: z.number().min(0).max(1),
})

const FamilyFrequency = z.strictObject({
  family: Name,
  count: z.int().nonnegative(),
  frequency: z.number().min(0).max(1),
})

const DesignContribution = z.strictObject({
  id: z.string().min(1),
  name: Name,
  version: z.int().min(1).nullable().or(z.number().int().nullable()),
  revisionId: z.string().min(1).nullable(),
})

const LayerTotals = z.strictObject({
  top: z.int().nonnegative(),
  heart: z.int().nonnegative(),
  base: z.int().nonnegative(),
})

export const SignatureDna = z.strictObject({
  hasData: z.boolean(),
  algorithmVersion: z.literal(SIGNATURE_VERSION),
  preferences: SignaturePreferences,
  totalOccurrences: z.int().nonnegative(),
  layers: LayerTotals,
  notes: z.array(NoteFrequency),
  families: z.array(FamilyFrequency),
  topFamilies: z.array(FamilyFrequency),
  designs: z.array(DesignContribution),
  distributions: z.strictObject({
    totalOccurrences: z.int().nonnegative(),
    layers: LayerTotals,
    notes: z.array(NoteFrequency),
    families: z.array(FamilyFrequency),
  }),
  recommendations: z.array(FragranceMatchItem),
  recommendationMeta: z.strictObject({
    datasetVersion: z.string().min(1).nullable(),
    algorithmVersion: z.literal(TWIN_ALGORITHM_VERSION),
    weightMode: z.literal(WEIGHT_MODE),
    attribution: z.string().min(1),
    disclaimers: z.array(z.string().min(1)),
    totalEligible: z.int().nonnegative(),
    unrankableCount: z.int().nonnegative(),
    total: z.int().nonnegative(),
  }),
  disclaimers: z.array(z.string().min(1)),
})

function compareStrings(left, right) {
  const a = String(left ?? '')
  const b = String(right ?? '')
  return a < b ? -1 : a > b ? 1 : 0
}

function preferencesCollection() {
  const db = mongoose.connection.db
  if (!db) throw new Error('MongoDB connection is not ready.')
  return db.collection(PREFERENCES_COLLECTION)
}

function designsCollection() {
  const db = mongoose.connection.db
  if (!db) throw new Error('MongoDB connection is not ready.')
  return db.collection('designs')
}

function conflict() {
  return new ApiError(409, 'REVISION_CONFLICT', 'Preferences were updated elsewhere.')
}

function ownerIdVariants(ownerId) {
  const variants = [ownerId]
  if (/^[0-9a-f]{24}$/i.test(ownerId)) variants.push(new mongoose.Types.ObjectId(ownerId))
  return variants
}

async function readStoredPreferences(ownerId) {
  return preferencesCollection().findOne({ _id: ownerId })
}

async function savePreferences(ownerId, stored, preferences, expectedVersion) {
  if (stored && expectedVersion !== undefined && expectedVersion !== stored.version) {
    throw conflict()
  }
  const fields = Preferences.parse(preferences ?? {})
  const version = stored ? (stored.version ?? 0) + 1 : 1
  const updatedAt = new Date()
  if (stored) {
    const result = await preferencesCollection().updateOne(
      { _id: ownerId, version: stored.version },
      { $set: { ownerId, ...fields, version, updatedAt } },
    )
    if (!result.matchedCount) throw conflict()
    return { _id: ownerId, ownerId, ...fields, version, updatedAt }
  }
  const document = { _id: ownerId, ownerId, ...fields, version, updatedAt }
  try {
    await preferencesCollection().insertOne(document)
  } catch (error) {
    if (error?.code === 11000) throw conflict()
    throw error
  }
  return document
}

async function clearPreferences(ownerId, stored, expectedVersion) {
  if (stored && expectedVersion !== undefined && expectedVersion !== stored.version) {
    throw conflict()
  }
  if (!stored) return
  const result = await preferencesCollection().deleteOne({ _id: ownerId, version: stored.version })
  if (!result.deletedCount) throw conflict()
}

async function readDesigns(ownerId) {
  const variants = ownerIdVariants(ownerId)
  const docs = await designsCollection().find({
    ownerId: { $in: variants },
    kind: 'fragrance',
    $and: [
      { $or: [{ archivedAt: null }, { archivedAt: { $exists: false } }] },
      { $or: [{ deletedAt: null }, { deletedAt: { $exists: false } }] },
    ],
  }).sort({ _id: 1 }).toArray()
  return docs
}

function designEntries(docs, draftSpecs) {
  const entries = []
  for (const doc of docs) {
    const raw = doc.spec ?? doc.snapshot?.spec
    if (!raw) continue
    const parsed = FragranceSpec.safeParse(raw)
    if (!parsed.success) continue
    entries.push({
      meta: {
        id: String(doc._id),
        name: typeof doc.name === 'string' && doc.name.trim() ? doc.name : 'Untitled fragrance',
        version: Number.isInteger(doc.version) && doc.version >= 1 ? doc.version : null,
        revisionId: doc.revisionId === null || doc.revisionId === undefined ? null : String(doc.revisionId),
      },
      spec: parsed.data,
    })
  }
  for (const [index, spec] of (draftSpecs ?? []).entries()) {
    entries.push({
      meta: {
        id: `draft-${index + 1}`,
        name: `Draft ${index + 1}`,
        version: null,
        revisionId: null,
      },
      spec,
    })
  }
  return entries
}

function buildDistributions(entries, catalogNotes) {
  const noteMap = new Map(catalogNotes.map(note => [note.id, note]))
  const stats = new Map()
  const layerTotals = { top: 0, heart: 0, base: 0 }
  let totalOccurrences = 0

  for (const entry of entries) {
    for (const layer of LAYERS) {
      for (const choice of entry.spec[layer]) {
        const current = stats.get(choice.noteId) ?? {
          noteId: choice.noteId, top: 0, heart: 0, base: 0, total: 0,
        }
        current[layer] += 1
        current.total += 1
        stats.set(choice.noteId, current)
        layerTotals[layer] += 1
        totalOccurrences += 1
      }
    }
  }

  const notes = [...stats.values()].map(stat => {
    const catalogNote = noteMap.get(stat.noteId)
    return {
      noteId: stat.noteId,
      name: catalogNote?.name ?? stat.noteId,
      family: catalogNote?.family ?? null,
      top: stat.top,
      heart: stat.heart,
      base: stat.base,
      total: stat.total,
      frequency: totalOccurrences > 0 ? stat.total / totalOccurrences : 0,
    }
  }).sort((left, right) => right.total - left.total || compareStrings(left.noteId, right.noteId))

  const familyCounts = new Map()
  for (const note of notes) {
    if (!note.family) continue
    familyCounts.set(note.family, (familyCounts.get(note.family) ?? 0) + note.total)
  }
  const families = [...familyCounts.entries()].map(([family, count]) => ({
    family,
    count,
    frequency: totalOccurrences > 0 ? count / totalOccurrences : 0,
  })).sort((left, right) => right.count - left.count || compareStrings(left.family, right.family))

  return { notes, families, layerTotals, totalOccurrences }
}

function buildSyntheticSpec(preferences, notes, catalogNotes) {
  const avoided = new Set(preferences.avoidedNotes)
  const catalogIds = new Set(catalogNotes.map(note => note.id))
  const hasCatalog = catalogNotes.length > 0
  const layers = { top: new Map(), heart: new Map(), base: new Map() }
  const seen = new Set()

  for (const note of notes) {
    if (avoided.has(note.noteId)) continue
    if (hasCatalog && !catalogIds.has(note.noteId)) continue
    seen.add(note.noteId)
    for (const layer of LAYERS) {
      if (note[layer] > 0) layers[layer].set(note.noteId, note[layer])
    }
  }
  for (const favorite of preferences.favoriteNotes) {
    if (avoided.has(favorite) || seen.has(favorite)) continue
    if (hasCatalog && !catalogIds.has(favorite)) continue
    layers.heart.set(favorite, Math.max(layers.heart.get(favorite) ?? 0, 1))
    seen.add(favorite)
  }

  const choices = layer => [...layers[layer].entries()]
    .sort((left, right) => right[1] - left[1] || compareStrings(left[0], right[0]))
    .slice(0, 60)
    .map(([noteId]) => ({ noteId, intensity: 3 }))
  const top = choices('top')
  const heart = choices('heart')
  const base = choices('base')
  if (top.length + heart.length + base.length === 0) return null
  return FragranceSpec.parse({
    top,
    heart,
    base,
    bottleStyle: preferences.styleContext ?? 'signature',
    sources: [],
  })
}

function emptyRecommendationMeta() {
  return {
    datasetVersion: null,
    algorithmVersion: TWIN_ALGORITHM_VERSION,
    weightMode: WEIGHT_MODE,
    attribution: ATTRIBUTION,
    disclaimers: ['Archival catalog comparison only; not a formula equivalence or allergen guarantee.'],
    totalEligible: 0,
    unrankableCount: 0,
    total: 0,
  }
}

export async function getSignatureDna(input = {}, ctx) {
  const parsed = SignatureInput.parse(input ?? {})
  const ownerId = String(requireOwner(ctx))
  let stored = await readStoredPreferences(ownerId)

  if (parsed.action === 'savePreferences') {
    stored = await savePreferences(ownerId, stored, parsed.preferences, parsed.expectedVersion)
  } else if (parsed.action === 'clearPreferences') {
    await clearPreferences(ownerId, stored, parsed.expectedVersion)
    stored = null
  }

  const designDocs = await readDesigns(ownerId)
  const entries = designEntries(designDocs, parsed.specs)
  const catalogNotes = await loadPermittedNotes(ctx)
  const { notes, families, layerTotals, totalOccurrences } = buildDistributions(entries, catalogNotes)

  const preferenceFields = Preferences.parse({
    favoriteNotes: stored?.favoriteNotes ?? [],
    avoidedNotes: stored?.avoidedNotes ?? [],
    favoriteHouses: stored?.favoriteHouses ?? [],
    styleContext: stored?.styleContext ?? null,
  })
  const preferences = {
    ...preferenceFields,
    version: typeof stored?.version === 'number' ? stored.version : 0,
    updatedAt: stored?.updatedAt ? new Date(stored.updatedAt).toISOString() : null,
  }

  const hasData = stored !== null || entries.length > 0
  const syntheticSpec = hasData ? buildSyntheticSpec(preferences, notes, catalogNotes) : null
  let recommendations = []
  let recommendationMeta = emptyRecommendationMeta()
  if (syntheticSpec) {
    const result = await matchFragrance({ spec: syntheticSpec, limit: parsed.limit }, ctx)
    recommendations = result.items
    recommendationMeta = {
      datasetVersion: result.datasetVersion,
      algorithmVersion: result.algorithmVersion,
      weightMode: result.weightMode,
      attribution: result.attribution,
      disclaimers: result.disclaimers,
      totalEligible: result.totalEligible,
      unrankableCount: result.unrankableCount,
      total: result.meta.total,
    }
  }

  const designMeta = entries.map(entry => entry.meta)
  return {
    hasData,
    algorithmVersion: SIGNATURE_VERSION,
    preferences,
    totalOccurrences,
    layers: layerTotals,
    notes,
    families,
    topFamilies: families,
    designs: designMeta,
    distributions: {
      totalOccurrences,
      layers: layerTotals,
      notes,
      families,
    },
    recommendations,
    recommendationMeta,
    disclaimers: recommendationMeta.disclaimers,
  }
}

export const suggestSignature = getSignatureDna
export const signatureSuggest = getSignatureDna
export const computeSignature = getSignatureDna
export const saveSignaturePreferences = async (input, ctx) => getSignatureDna({
  ...(input ?? {}), action: 'savePreferences',
}, ctx)
export const clearSignaturePreferences = async (input, ctx) => getSignatureDna({
  ...(input ?? {}), action: 'clearPreferences',
}, ctx)
