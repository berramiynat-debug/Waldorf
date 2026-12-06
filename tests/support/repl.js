import { MongoMemoryReplSet } from 'mongodb-memory-server'

export const startReplicaSet = () => MongoMemoryReplSet.create({
  binary: { version: '8.0.12' },
  replSet: { count: 1, storageEngine: 'wiredTiger' },
})
