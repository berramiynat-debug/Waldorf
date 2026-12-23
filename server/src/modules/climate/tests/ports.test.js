import { existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, test } from 'vitest'
import { configureClimatePorts, isMissingModule, portStatus, resolvePort } from '../ports.js'

const url = 'file:///C:/repo/server/src/services/data/weather.js'

describe('owner port resolution', () => {
  test('only the owner module itself counts as missing', () => {
    expect(isMissingModule({ code: 'ERR_MODULE_NOT_FOUND', url }, url)).toBe(true)
    expect(isMissingModule({ code: 'ERR_MODULE_NOT_FOUND', message: `Cannot find module '${url}' imported from x` }, url)).toBe(true)
    expect(isMissingModule({ code: 'ERR_MODULE_NOT_FOUND', message: `Cannot find module '${fileURLToPath(url)}' imported from x` }, url)).toBe(true)
    // A transitive dependency missing inside an existing owner module is a defect, not "pending".
    expect(isMissingModule({ code: 'ERR_MODULE_NOT_FOUND', url: 'file:///C:/repo/node_modules/x/index.js' }, url)).toBe(false)
    expect(isMissingModule({ code: 'ERR_MODULE_NOT_FOUND', message: "Cannot find module 'zod-extra' imported from weather.js" }, url)).toBe(false)
    expect(isMissingModule({ code: 'ERR_UNKNOWN', url }, url)).toBe(false)
  })

  test('port status reflects whether the real owner modules exist; overrides are explicit', async () => {
    configureClimatePorts(null)
    const status = await portStatus()
    const platform = existsSync(fileURLToPath(new URL('../../../services/data/index.js', import.meta.url)))
    // Baseline: platform services are stubs without these exports. After Berra's merge: all real.
    for (const name of ['getWeather', 'readProducts', 'getProduct', 'listDesigns', 'getDesign', 'listLooks']) {
      expect(status[name]).toEqual({ owner: 'Berra', status: platform ? 'available' : 'pending_integration' })
    }
    if (!platform) {
      await expect(resolvePort('readProducts')).rejects.toMatchObject({ status: 503, code: 'FEATURE_UNAVAILABLE',
        details: { port: 'readProducts', owner: 'Berra', status: 'pending_integration' } })
    }
    configureClimatePorts({ getWeather: 'not-a-function' })
    await expect(resolvePort('getWeather')).rejects.toMatchObject({ code: 'FEATURE_UNAVAILABLE', details: { status: 'pending_integration' } })
    configureClimatePorts(null)
  })
})
