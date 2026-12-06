import { randomUUID } from 'node:crypto'
import mongoose from 'mongoose'
import { ApiError } from '../../utils/http.js'
import { CatalogueMetadata, ImportJob } from './models.js'
import { digest } from './policy.js'

export function importKey(catalogue, provider, version, hash) {
  return digest(JSON.stringify([catalogue, provider, version, hash]))
}

const conflict = () => new ApiError(409, 'IMPORT_ALREADY_STARTED', 'Check the import approval and history before retrying.')

export async function stageImport({ id, ...fields }, ctx, summary) {
  await ImportJob.updateOne({ _id: id }, { $setOnInsert: {
    ...fields, status: 'staged', checkpoint: 'validated', summary, stagedBy: ctx.userId,
    requestId: ctx.requestId, expiresAt: new Date(Date.now() + 90 * 86400000),
  } }, { upsert: true })
  const current = await ImportJob.findById(id).lean()
  if (current.fileHash !== fields.fileHash || !['staged', 'failed', 'completed'].includes(current.status)) throw conflict()
  return { ...current.summary, jobId: id, status: current.status }
}

export async function runImport(job, ctx, apply, { retry = true, staged = false } = {}) {
  const { id, ...fields } = job
  const now = new Date()
  const lease = randomUUID()
  const expiresAt = new Date(now.getTime() + 90 * 86400000)
  const claim = { approvedBy: ctx.userId, requestId: ctx.requestId, status: 'running', expiresAt, lease,
    leaseUntil: new Date(now.getTime() + 30 * 60000), checkpoint: 'publishing' }
  if (!staged) {
    try {
      await ImportJob.create({ _id: id, ...fields, ...claim })
    } catch (error) {
      if (error.code !== 11000) throw error
      const result = await reclaim()
      if (result) return result
    }
  } else {
    const result = await reclaim()
    if (result) return result
  }

  async function reclaim() {
    const prior = await ImportJob.findById(id).lean()
    if (!prior || (staged && (!prior.stagedBy || fields.fileHash !== prior.fileHash || prior.expiresAt <= now))) throw conflict()
    if (prior.status === 'completed') return { ...prior.summary, jobId: id, reused: true }
    const states = [{ status: 'staged' }]
    if (retry) states.push({ status: 'failed' }, { status: 'running', leaseUntil: { $lte: now } })
    const claimable = staged ? states : states.slice(1)
    if (!claimable.length || !(await ImportJob.updateOne({ _id: id, $or: claimable },
      { $set: claim, $unset: { failureCode: 1 } })).matchedCount) throw conflict()
  }

  try {
    const summary = await apply({ ...job, lease })
    return { ...summary, jobId: id, reused: false }
  } catch (error) {
    await ImportJob.updateOne({ _id: id, status: 'running', lease }, {
      $set: { status: 'failed', failureCode: error instanceof ApiError ? error.code : 'IMPORT_FAILED' },
      $unset: { lease: 1, leaseUntil: 1 },
    })
    throw error
  }
}

export async function finishImport(job, summary, source, write) {
  return mongoose.connection.transaction(async session => {
    const fileHash = summary.fileHash ?? job.fileHash
    const result = await ImportJob.updateOne({ _id: job.id, status: 'running', lease: job.lease }, {
      $set: { status: 'completed', checkpoint: 'published', fileHash },
      $unset: { lease: 1, leaseUntil: 1 },
    }, { session })
    if (!result.matchedCount) throw conflict()

    const counts = await write(session)
    const data = { ...summary, ...counts, fileHash }
    await CatalogueMetadata.updateOne({ _id: job.catalogue + ':' + job.provider }, { $set: {
      version: job.version, fileHash, source, status: 'active', counts, importedAt: new Date(),
    } }, { upsert: true, session })
    await ImportJob.updateOne({ _id: job.id }, { $set: { summary: data } }, { session })
    return data
  })
}
