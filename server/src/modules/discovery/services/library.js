import { readFile } from 'node:fs/promises'
import mongoose from 'mongoose'
import { Library } from '@waldorf/contracts'
import { ApiError } from '../../../utils/http.js'

const dataFile = new URL('../data/library.json', import.meta.url)
const snapshot = Library.parse(JSON.parse(await readFile(dataFile, 'utf8')))
const librarySchema = new mongoose.Schema({
  _id: String, content: mongoose.Schema.Types.Mixed, version: String, taxonomy: mongoose.Schema.Types.Mixed,
  verification: mongoose.Schema.Types.Mixed,
}, { versionKey: false })
export const LibraryModel = mongoose.model('TextileLibrary', librarySchema)

export function searchKey(value) {
  return value.normalize('NFKD').toLowerCase().replace(/\p{M}/gu, '').replaceAll('ı', 'i').trim()
}
export function libraryAliases(library) {
  const aliases = new Map(library.fibers.flatMap(fiber => [fiber.id, fiber.name, ...fiber.synonyms]
    .map(alias => [searchKey(alias), fiber.id])))
  return label => aliases.get(searchKey(label)) ?? null
}
export const fiberAlias = libraryAliases(snapshot)
export const librarySnapshot = () => structuredClone(snapshot)

export async function getLibrary(session = null) {
  const stored = await LibraryModel.findById('verified-v1').select('content').session(session).lean()
  if (!stored) throw new ApiError(503, 'LIBRARY_UNSEEDED', 'Textile Library data has not been imported yet.')
  return Library.parse(stored.content)
}

export async function seedLibrary() {
  await LibraryModel.updateOne({ _id: 'verified-v1' }, { $setOnInsert: {
    content: snapshot, version: 'verified-v1',
    taxonomy: { weaveStructures: ['plain', 'twill', 'satin'], knitStructures: ['knit'], finishes: [], fabricTypes: [] },
    verification: { attribution: 'Wikidata and The Met Open Access' },
  } }, { upsert: true })
  const current = await getLibrary()
  return { fibers: current.fibers.length, samples: current.samples.length }
}
