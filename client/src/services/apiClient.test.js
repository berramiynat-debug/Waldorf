import { expect, test, vi } from 'vitest'
import { api } from './apiClient.js'

test('the longer catalog import deadline preserves ordinary timeouts and caller cancellation', async () => {
  const timer = vi.spyOn(AbortSignal, 'timeout')
  const request = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => Response.json({ data: {} }))
  try {
    const controller = new AbortController()
    await api('/catalog/import?phase=stage', { method: 'POST', body: {}, signal: controller.signal, token: null })
    expect(timer).toHaveBeenCalledWith(120000)
    controller.abort()
    expect(request.mock.calls[0][1].signal.aborted).toBe(true)
    await api('/catalog/imports', { token: null })
    expect(timer).toHaveBeenLastCalledWith(15000)
  } finally {
    request.mockRestore()
    timer.mockRestore()
  }
})

test('a DOROTA turn may outlast the ordinary deadline, but its confirmation may not', async () => {
  const timer = vi.spyOn(AbortSignal, 'timeout')
  const request = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => Response.json({ data: {} }))
  try {
    await api('/dorota', { method: 'POST', body: {}, token: null })
    expect(timer).toHaveBeenLastCalledWith(90000)
    await api('/dorota/approve', { method: 'POST', body: {}, token: null })
    expect(timer).toHaveBeenLastCalledWith(15000)
  } finally {
    request.mockRestore()
    timer.mockRestore()
  }
})
