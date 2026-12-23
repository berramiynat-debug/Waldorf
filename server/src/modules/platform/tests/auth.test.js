import mongoose from 'mongoose'
import request from 'supertest'
import { afterAll, beforeAll, expect, test } from 'vitest'
import { createApp } from '../../../app.js'
import { connectDb } from '../../../config/db.js'
import { SessionModel, UserModel } from '../models/auth.js'
import { startReplicaSet } from '../../../../../tests/support/repl.js'

let repl
const http = request(createApp())
const password = 'test-only-password'
beforeAll(async () => {
  repl = await startReplicaSet()
  await connectDb(repl.getUri('waldorf_auth_test'))
  await Promise.all([UserModel.init(), SessionModel.init()])
})
afterAll(async () => {
  await mongoose.disconnect()
  await repl?.stop()
})

test('health checks the replica set and unknown routes are typed', async () => {
  expect((await http.get('/api/v1/health').expect(200)).body.data).toEqual({ status: 'ok', db: 'up' })
  expect((await http.get('/api/v1/nonexistent-test-route').expect(404)).body.error.code).toBe('NOT_FOUND')
})

test('register normalizes email, hashes credentials, login renews the token and logout revokes it', async () => {
  const { body: { data } } = await http.post('/api/v1/auth/register').send({ email: ' Editor@Example.test ', password }).expect(201)
  const { user, token, expiresAt } = data
  expect(user).toMatchObject({ email: 'editor@example.test', role: 'user' })
  expect(Object.keys(user).sort()).toEqual(['email', 'id', 'role'])
  expect(token).toMatch(/^[a-f0-9]{64}$/)
  expect(Date.parse(expiresAt) - Date.now()).toBeGreaterThan(28_000_000)
  expect((await UserModel.findById(user.id).select('+passwordHash')).passwordHash).not.toBe(password)
  expect((await SessionModel.findOne({ userId: user.id })).tokenHash).not.toBe(token)
  await http.post('/api/v1/auth/register').send({ email: user.email, password }).expect(409)
  await http.post('/api/v1/auth/login').send({ email: user.email, password: 'wrong-password' }).expect(401)
  const next = await http.post('/api/v1/auth/login').send({ email: user.email, password }).expect(200)
  expect(next.body.data.token).not.toBe(token)
  await http.get('/api/v1/auth/me').auth(token, { type: 'bearer' }).expect(200)
  await http.post('/api/v1/auth/logout').auth(token, { type: 'bearer' }).expect(204)
  await http.get('/api/v1/auth/me').auth(token, { type: 'bearer' }).expect(401)
  await SessionModel.updateMany({ userId: user.id }, { expiresAt: new Date(Date.now() - 1000) })
  await http.get('/api/v1/auth/me').auth(next.body.data.token, { type: 'bearer' }).expect(401)
})

test('access controls expose typed origin, parse and media errors', async () => {
  await http.get('/api/v1/health').set('Origin', 'https://foreign.example').expect(403)
  await http.post('/api/v1/auth/register').type('json').send('{broken').expect(400)
  await http.post('/api/v1/auth/register').type('text').send('text').expect(415)
})

test('malformed request framing is a client error, not an internal failure', async () => {
  const path = await http.get('/api/v1/perfumes/%E0%A4%A').expect(400)
  expect(path.body.error).toMatchObject({ code: 'INVALID_INPUT', requestId: expect.any(String) })
  const encoded = await http.post('/api/v1/auth/login').set('Content-Type', 'application/json').set('Content-Encoding', 'unknown')
    .send('{}').expect(415)
  expect(encoded.body.error.code).toBe('UNSUPPORTED_MEDIA_TYPE')
  const charset = await http.post('/api/v1/auth/login').set('Content-Type', 'application/json; charset=unknown').send('{}').expect(415)
  expect(charset.body.error.code).toBe('UNSUPPORTED_MEDIA_TYPE')
})
