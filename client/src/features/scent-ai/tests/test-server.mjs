import { once } from 'node:events'
import { readdir } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import mongoose from 'mongoose'
import { createApp } from '../../../../../server/src/app.js'
import { connectDb } from '../../../../../server/src/config/db.js'
import { SessionModel, UserModel } from '../../../../../server/src/modules/platform/models/auth.js'
import { startReplicaSet } from '../../../../../tests/support/repl.js'

const here = path.dirname(fileURLToPath(import.meta.url))
const scentModuleDir = path.resolve(here, '../../../../../server/src/modules/scent-ai')
const fixturesPath = path.join(scentModuleDir, 'tests', 'fixtures.js')
const port = Number(process.env.E2E_API_PORT || 3000)

function isMongooseModel(value) {
  return Boolean(value) && (typeof value === 'function' || typeof value === 'object') &&
    typeof value.modelName === 'string' && typeof value.insertMany === 'function'
}

async function collectModels(directory) {
  const models = []
  async function walk(current) {
    const entries = await readdir(current, { withFileTypes: true })
    for (const entry of entries) {
      const fullPath = path.join(current, entry.name)
      if (entry.isDirectory()) {
        if (entry.name === 'tests') continue
        await walk(fullPath)
      } else if (entry.name.endsWith('.js') && entry.name !== 'index.js') {
        try {
          const module = await import(pathToFileURL(fullPath).href)
          for (const value of Object.values(module)) {
            if (isMongooseModel(value) && !models.includes(value)) models.push(value)
          }
        } catch {
          // Some route modules may require runtime state; model modules are collected from the rest.
        }
      }
    }
  }
  await walk(directory)
  return models
}

function collectFixtureCollections(fixturesModule) {
  const buckets = { notes: [], perfumes: [], relations: [] }
  function classify(key, value) {
    const lower = key.toLowerCase()
    if (/relation|cooccur|co-occurrence|edge|link/.test(lower)) buckets.relations.push(value)
    else if (/perfume|fragrance|catalog/.test(lower)) buckets.perfumes.push(value)
    else if (/note/.test(lower)) buckets.notes.push(value)
  }
  function inspect(source, prefix = '') {
    if (!source || typeof source !== 'object' || isMongooseModel(source)) return
    for (const [key, value] of Object.entries(source)) {
      if (Array.isArray(value)) {
        classify(prefix ? prefix + '.' + key : key, value)
      } else if (value && typeof value === 'object' && !(value instanceof Date)) {
        inspect(value, prefix ? prefix + '.' + key : key)
      }
    }
  }
  for (const [key, value] of Object.entries(fixturesModule)) {
    if (key === 'default') {
      if (Array.isArray(value)) inspect({ fixtures: value })
      else inspect(value)
    } else if (Array.isArray(value)) {
      classify(key, value)
    } else if (value && typeof value === 'object' && !isMongooseModel(value)) {
      inspect(value, key)
    }
  }
  return buckets
}

function findModel(models, kind) {
  const matches = models.filter(model => model.modelName)
  if (kind === 'relations') {
    return matches.find(model => /relation|cooccur|edge|link/i.test(model.modelName + ' ' + model.collection?.name))
  }
  if (kind === 'perfumes') {
    return matches.find(model => /perfume|fragrance/i.test(model.modelName + ' ' + model.collection?.name) &&
      !/relation|cooccur/i.test(model.modelName))
  }
  return matches.find(model => /note/i.test(model.modelName) &&
    !/relation|cooccur|edge/i.test(model.modelName + ' ' + model.collection?.name))
}

async function seedFixtures() {
  let fixturesModule
  try {
    fixturesModule = await import(pathToFileURL(fixturesPath).href)
  } catch (error) {
    console.warn('Scent fixtures module is unavailable:', error.message)
    return
  }

  const seedFunctions = Object.entries(fixturesModule).filter(([key, value]) =>
    typeof value === 'function' && /seed|fixture|setup|populate/i.test(key) && !isMongooseModel(value))
  let seededByFunction = false
  for (const [name, seed] of seedFunctions) {
    try {
      if (seed.length === 0) await seed()
      else await seed(mongoose.connection.db)
      seededByFunction = true
      break
    } catch (error) {
      console.warn('Fixture seed function failed (' + name + '):', error.message)
    }
  }
  if (seededByFunction) return

  const models = await collectModels(scentModuleDir)
  const buckets = collectFixtureCollections(fixturesModule)
  for (const [kind, groups] of Object.entries(buckets)) {
    const docs = groups.flat().filter(doc => doc && typeof doc === 'object')
    if (docs.length === 0) continue
    const model = findModel(models, kind)
    if (!model) continue
    await model.deleteMany({})
    try {
      await model.insertMany(docs, { ordered: true })
    } catch {
      try {
        await model.collection.insertMany(docs)
      } catch (error) {
        console.warn('Could not insert ' + kind + ' fixtures:', error.message)
      }
    }
  }
}

const repl = await startReplicaSet()
let listener = null
let closing = false

async function shutdown(code = 0) {
  if (closing) return
  closing = true
  if (listener) {
    await new Promise(resolve => listener.close(() => resolve()))
  }
  await mongoose.disconnect().catch(() => {})
  await repl?.stop().catch(() => {})
  process.exit(code)
}

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.once(signal, () => { shutdown(0) })
}

try {
  await connectDb(repl.getUri('waldorf_scent_e2e'))
  await Promise.all([UserModel.init(), SessionModel.init()])
  await seedFixtures()
  listener = createApp().listen(port, '127.0.0.1')
  await once(listener, 'listening')
  console.log('Scent AI E2E API listening on http://127.0.0.1:' + port)
} catch (error) {
  console.error('Failed to start Scent AI E2E test server:', error)
  await shutdown(1)
}
