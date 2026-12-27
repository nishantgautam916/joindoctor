import { expect, test } from 'vitest'
import { defaults, rules } from '../src/engine/model'

test('baseline excludes only the configured tokens and enables no cleanup', () => {
  expect(defaults).toEqual({ enabled: [], placeholders: ['missing', 'n/a', '-', '0', 'null', '#n/a'] })
  expect(rules).toEqual(['J03', 'J12', 'J11', 'J02', 'J09', 'J07'])
})
