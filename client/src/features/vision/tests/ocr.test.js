import { expect, test, vi } from 'vitest'
import { recognizeLabel } from '../ocr.js'

test('a new image cancels even while the old OCR worker starts', async () => {
  const controller = new AbortController()
  const worker = { recognize: vi.fn(async () => ({ data: { text: 'old' } })), terminate: vi.fn(async () => {}) }
  const createWorker = async () => { controller.abort(); return worker }
  await expect(recognizeLabel({}, { signal: controller.signal, createWorker })).rejects.toMatchObject({ name: 'AbortError' })
  expect(worker.recognize).not.toHaveBeenCalled()
  expect(worker.terminate).toHaveBeenCalledTimes(1)
})

test('OCR failure terminates the worker and permits manual recovery', async () => {
  const terminate = vi.fn(async () => {})
  const createWorker = async () => ({ recognize: async () => { throw new Error('Unreadable') }, terminate })
  await expect(recognizeLabel({}, { createWorker })).rejects.toThrow('Unreadable')
  expect(terminate).toHaveBeenCalledTimes(1)
})
