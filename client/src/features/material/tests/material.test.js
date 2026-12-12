import { test } from 'vitest'
import { cases } from './material-unit.mjs'

for (const [name, run] of cases) test(name, run)
