import mongoose from 'mongoose'
import { ApiError } from '../../utils/http.js'
import { CatalogueMetadata, ImportJob } from './models.js'
import { digest } from './policy.js'

export function importKey(catalogue, provider, version, hash) {
  return digest(JSON.stringify([catalogue, provider, version, hash]))
}

export async function runImport(job, ctx, apply, { retry = true } = {}) {
  const { id, ...fields } = job
  const expiresAt = new Date(Date.now() + 90 * 86400000)
  try {
    await ImportJob.create({ _id: id, ...fields, approvedBy: ctx.userId, requestId: ctx.requestId,
      status: 'running', expiresAt })
  } catch (error) {
    if (error.code !== 11000) throw error
    const prior = await ImportJob.findById(id).lean()
    if (prior?.status === 'completed') return { ...prior.summary, jobId: id, reused: true }
    if (!retry || prior?.status !== 'failed' || !(await ImportJob.updateOne(
      { _id: id, status: 'failed' }, { $set: { status: 'running', approvedBy: ctx.userId, requestId: ctx.requestId, expiresAt },
        $unset: { failureCode: 1 } },
    )).matchedCount) throw new ApiError(409, 'IMPORT_ALREADY_STARTED', 'This import has already been started. Check import history.')
  }
  try {
    const summary = await apply()
    return { ...summary, jobId: id, reused: false }
  } catch (error) {
    await ImportJob.updateOne({ _id: id, status: 'running' }, { $set: { status: 'failed',
      failureCode: error instanceof ApiError ? error.code : 'IMPORT_FAILED' } })
    throw error
  }
}

export async function finishImport(job, summary, source, write) {
  return mongoose.connection.transaction(async session => {
    const counts = await write(session)
    const data = { ...summary, ...counts }
    await CatalogueMetadata.updateOne({ _id: job.catalogue + ':' + job.provider }, { $set: {
      version: job.version, fileHash: summary.fileHash ?? job.fileHash, source, status: 'active', counts,
      importedAt: new Date(),
    } }, { upsert: true, session })
    await ImportJob.updateOne({ _id: job.id, status: 'running' },
      { $set: { status: 'completed', summary: data, fileHash: summary.fileHash ?? job.fileHash } }, { session })
    return data
  })
}
