import { readFile } from 'node:fs/promises'
import mongoose from 'mongoose'
import { Library } from '@waldorf/contracts'

const dataFile = new URL('../data/library.json', import.meta.url)
const snapshot = Library.parse(JSON.parse(await readFile(dataFile, 'utf8')))
const aliases = new Map(snapshot.fibers.flatMap(fiber => [fiber.id, fiber.name, ...fiber.synonyms]
  .map(alias => [searchKey(alias), fiber.id])))
const librarySchema = new mongoose.Schema({ _id: String, content: mongoose.Schema.Types.Mixed }, { versionKey: false })
const LibraryModel = mongoose.model('TextileLibrary', librarySchema)

export function searchKey(value) {
  return value.normalize('NFKD').toLowerCase().replace(/\p{M}/gu, '').replaceAll('ı', 'i').trim()
}
export const fiberAlias = label => aliases.get(searchKey(label)) ?? null
export const librarySnapshot = () => structuredClone(snapshot)

export async function getLibrary() {
  const stored = await LibraryModel.findById('verified-v1').lean()
  return stored ? Library.parse(stored.content) : librarySnapshot()
}

export async function seedLibrary() {
  await LibraryModel.updateOne({ _id: 'verified-v1' }, { $set: { content: snapshot } }, { upsert: true })
  return { fibers: snapshot.fibers.length, samples: snapshot.samples.length }
}
