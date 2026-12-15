import { ATTRIBUTION, clearCatalogCache } from '../services/catalog.js'

export const TEST_DATASET_VERSION = 'test-v1'
export const TEST_CATALOGUE_KEY = 'test-catalogue-key-v1'
export const TEST_IMPORTED_AT = new Date('2026-01-01T00:00:00.000Z')

const FIXTURE_SOURCE = externalId => ({
  provider: 'Scento',
  externalId,
  url: `https://www.scento.com/perfume-database/${externalId}`,
  fetchedAt: '2026-01-01T00:00:00.000Z',
  mode: 'snapshot',
  license: 'CC BY 4.0',
  rights: 'allowed',
})

const note = (id, name, family) => ({ id, name, family, source: FIXTURE_SOURCE(`note-${id}`) })

export const TEST_NOTES = [
  note('bergamot', 'Bergamot', 'Citrus'),
  note('lemon', 'Lemon', 'Citrus'),
  note('orange', 'Orange', 'Citrus'),
  note('rose', 'Rose', 'Floral'),
  note('jasmine', 'Jasmine', 'Floral'),
  note('iris', 'Iris', 'Floral'),
  note('cedar', 'Cedar', 'Woody'),
  note('sandalwood', 'Sandalwood', 'Woody'),
  note('patchouli', 'Patchouli', 'Woody'),
  note('amber', 'Amber', 'Amber'),
  note('vanilla', 'Vanilla', 'Amber'),
  note('white-musk', 'White Musk', 'Musk'),
  note('lavender', 'Lavender', 'Aromatic'),
  note('rosemary', 'Rosemary', 'Aromatic'),
]

const perfume = ({ id, house, name, top, heart, base }) => ({
  id,
  externalId: id,
  house,
  name,
  top,
  heart,
  base,
  source: FIXTURE_SOURCE(id),
})

export const TEST_PERFUMES = [
  perfume({
    id: 'p-identical-a',
    house: 'Maison Lumen',
    name: 'Solar Bloom',
    top: ['bergamot', 'lemon'],
    heart: ['rose', 'jasmine'],
    base: ['cedar', 'amber'],
  }),
  perfume({
    id: 'p-partial-b',
    house: 'Maison Lumen',
    name: 'Amber Veil',
    top: ['bergamot'],
    heart: ['rose', 'iris'],
    base: ['amber', 'vanilla'],
  }),
  perfume({
    id: 'p-null-c',
    house: 'Atelier Nord',
    name: 'Unknown Pyramid',
    top: ['bergamot', 'cedar'],
    heart: null,
    base: null,
  }),
  perfume({
    id: 'p-empty-d',
    house: 'Atelier Nord',
    name: 'Known Empty',
    top: [],
    heart: ['rose'],
    base: [],
  }),
  perfume({
    id: 'p-tie-e1',
    house: 'House Tie',
    name: 'Twin One',
    top: ['bergamot'],
    heart: ['rose'],
    base: ['cedar'],
  }),
  perfume({
    id: 'p-tie-e2',
    house: 'House Tie',
    name: 'Twin Two',
    top: ['bergamot'],
    heart: ['rose'],
    base: ['cedar'],
  }),
  perfume({
    id: 'p-cluster-f1',
    house: 'House Cluster',
    name: 'Woody Amber',
    top: ['orange', 'rosemary'],
    heart: ['patchouli', 'rose', 'lavender'],
    base: ['cedar', 'amber', 'vanilla', 'sandalwood'],
  }),
  perfume({
    id: 'p-cluster-f2',
    house: 'House Cluster',
    name: 'Citrus Musk',
    top: ['bergamot', 'orange', 'lemon'],
    heart: ['lavender'],
    base: ['white-musk', 'vanilla'],
  }),
]

export async function seedFragranceFixtures(db, options = {}) {
  const database = typeof db?.collection === 'function' ? db : db?.db
  if (!database) throw new Error('A connected MongoDB database is required.')
  const version = options.version ?? TEST_DATASET_VERSION
  const catalogueKey = options.catalogueKey ?? TEST_CATALOGUE_KEY
  const notes = options.notes ?? TEST_NOTES
  const perfumes = options.perfumes ?? TEST_PERFUMES
  const importedAt = options.importedAt ?? TEST_IMPORTED_AT

  const metadata = database.collection('catalogueMetadata')
  const noteCollection = database.collection('fragranceNotes')
  const perfumeCollection = database.collection('perfumes')
  await Promise.all([
    metadata.deleteMany({}),
    noteCollection.deleteMany({}),
    perfumeCollection.deleteMany({}),
  ])
  await metadata.insertOne({
    _id: 'fragrance:scento',
    status: 'active',
    version,
    source: { catalogueKey },
    attribution: ATTRIBUTION,
    importedAt,
  })
  if (notes.length > 0) {
    await noteCollection.insertMany(notes.map(row => ({
      _id: `${catalogueKey}:${row.id}`,
      datasetVersion: catalogueKey,
      version,
      row,
      attribution: ATTRIBUTION,
      importedAt,
    })))
  }
  if (perfumes.length > 0) {
    await perfumeCollection.insertMany(perfumes.map(row => ({
      _id: `${catalogueKey}:${row.id}`,
      datasetVersion: catalogueKey,
      version,
      row,
      attribution: ATTRIBUTION,
      importedAt,
    })))
  }
  clearCatalogCache()
  return { version, catalogueKey, datasetVersion: catalogueKey, notes, perfumes }
}
