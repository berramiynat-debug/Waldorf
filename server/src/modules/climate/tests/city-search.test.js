import { afterEach, expect, test } from 'vitest'
import { ApiError } from '../../../utils/http.js'
import { configureClimatePorts } from '../ports.js'
import { readForecastRange } from '../services/forecast.js'
import { syntheticWeather } from './fixtures.js'

afterEach(() => configureClimatePorts(null))

// The searching browser and the city can be on different calendar days, and the city's zone is unknown until it is found.
for (const [name, now, browserDay, nextDay, cityToday, timezone] of [
  ['a browser in Istanbul finds Tokyo in the evening', '2026-12-16T18:00:00Z', '2026-12-16', '2026-12-17', '2026-12-17', 'Asia/Tokyo'],
  ['a browser in Los Angeles finds a local city after UTC midnight', '2026-12-17T01:00:00Z', '2026-12-16', '2026-12-17', '2026-12-16', 'America/Los_Angeles'],
]) {
  test(name, async () => {
    configureClimatePorts({ getWeather: async ({ date, endDate }) => {
      if (date < cityToday) throw new ApiError(422, 'DATE_OUT_OF_RANGE', 'Outside the forecast range.')
      return syntheticWeather({ startDate: date, days: 1 + (Date.parse(endDate) - Date.parse(date)) / 86_400_000, timezone })
    } })
    const search = endDate => readForecastRange({ location: { city: 'Fixture' }, startDate: browserDay, endDate },
      { userId: 'fixture' }, { now: new Date(now), env: {} })
    const oneDay = await search(browserDay).catch(error => error)
    expect(oneDay.kind).not.toBe('forecast')
    const twoDays = await search(nextDay)
    expect(twoDays.kind).toBe('forecast')
    expect(twoDays.forecast.location).toMatchObject({ timezone })
  })
}
