// Read-only access to the source-defined inspection profile stored by Berra in sourceManifests
// (field inspectionProfile, see docs/database/SOURCE_MANIFEST.json). Uses the shared Mongoose connection;
// this module never writes to sourceManifests.
import mongoose from 'mongoose'
import { ApiError } from '../../../utils/http.js'
import { normalizeProfile, ScoringError } from './scoring.js'

const PROFILE_ID = /^[a-z0-9][a-z0-9.-]{0,79}$/

export async function loadInspectionProfile(id) {
  if (typeof id !== 'string' || !PROFILE_ID.test(id)) {
    throw new ApiError(422, 'UNKNOWN_PROFILE', 'Unknown scoring profile version.')
  }
  const docs = await mongoose.connection.db.collection('sourceManifests')
    .find({ 'inspectionProfile.id': id }, { projection: { _id: 0, inspectionProfile: 1 }, limit: 5 }).toArray()
  if (!docs.length) {
    throw new ApiError(422, 'PROFILE_UNAVAILABLE',
      'The source-defined inspection profile is not available, so formal scoring is blocked. Detection still works.')
  }
  try {
    const profiles = docs.map(doc => normalizeProfile(doc.inspectionProfile))
    // Several manifest versions may pin the same profile ID; they must agree exactly.
    if (profiles.some(profile => JSON.stringify(profile) !== JSON.stringify(profiles[0]))) {
      throw new ScoringError('INVALID_PROFILE', 'Stored manifests disagree on this inspection profile.')
    }
    return profiles[0]
  } catch (error) {
    if (error instanceof ScoringError) throw new ApiError(422, 'PROFILE_UNAVAILABLE', error.message)
    throw error
  }
}
