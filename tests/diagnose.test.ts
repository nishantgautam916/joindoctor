import { expect, test } from 'vitest'
import { diagnose } from '../src/engine/detectors'
import { baseline } from '../src/engine/match'
import { defaults, rules } from '../src/engine/model'
import type { Code, Tables, Rule } from '../src/engine/model'
import { suggest, warning } from '../src/engine/suggest'
import { simulate } from '../src/engine/simulate'
import { tables } from './fixtures/tables'

function findings(t: Tables, enabled: readonly Rule[] = []) {
  const columns = [0, 0] as const
  const b = baseline(t, columns)
  return diagnose({ tables: t, columns, ranking: suggest(t), baseline: b, approved: b,
    impact: simulate(t, columns, b, b, { ...defaults, enabled }) })
}

const cases: [Code, Tables, string[]][] = [
  ['J02', tables([' a'], ['a']), ['L:2', 'R:2']],
  ['J03', tables([42], ['42']), ['L:2', 'R:2']],
  ['J04', tables(['A'], ['A', 'A']), ['L:2', 'R:2', 'R:3']],
  ['J05', tables([null], [' \u200b']), ['L:2', 'R:2']],
  ['J06', tables([' Missing '], ['missing']), ['L:2', 'R:2']],
  ['J07', tables(['0003'], ['3']), ['L:2', 'R:2']],
  ['J08', tables(['a'], ['b']), ['L:2', 'R:2']],
  ['J09', tables(['Ä'], ['ä']), ['L:2', 'R:2']],
  ['J10', tables(['a', 'a'], ['x']), ['L:2', 'L:3']],
  ['J11', tables(['a\u00a0x'], ['a x']), ['L:2', 'R:2']],
  ['J12', tables(['a\u200bx'], ['ax']), ['L:2', 'R:2']],
  ['J13', tables(['X', 'X'], ['X', 'X', 'X']), ['L:2', 'L:3', 'R:2', 'R:3', 'R:4']],
  ['J16', tables([7, '7'], ['7']), ['L:2', 'L:3', 'R:2']],
  ['J17', tables(['1.23E+11'], ['123000000000']), ['L:2']]
]

test.each(cases)('%s identifies source rows and gives an action', (code, t, ids) => {
  const f = findings(t, rules).find(v => v.code === code)!
  expect(f.rows).toEqual(ids)
  expect(f.reason && f.action).toBeTruthy()
  expect(f.affected).toEqual(['L', 'R'].map(s => ids.filter(id => id.startsWith(s)).length))
  expect(findings(tables(['abc'], ['abc']), rules)).toEqual([])
})

test('mixed causes need the combination and never infer internal ordinary space cleanup', () => {
  const t = tables([' ab7\u00a0', 'a b'], ['AB7', 'ab'])
  for (const rule of rules) expect(findings(t, [rule]).map(f => f.code)).toEqual(['J08'])
  expect(findings(t, rules).map(f => f.code)).toEqual(['J11', 'J02', 'J09', 'J08'])
})

test('avoided pairs respect typed spelling and repeats compare non-key fields', () => {
  const t = tables([...Array(200).fill('MISSING'), '0'], [...Array(300).fill('MISSING'), 0])
  expect(findings(t).find(f => f.code === 'J06')?.avoided).toBe(60000)
  const f = findings(tables(['a'], [['a', 'x'], ['a', 'y']]))[0]
  expect(f.notes.get('L:2')).toMatchObject({ agreement: ['', 'conflict'] })
  expect(f.distinct).toEqual([1, 1])
})

test('rank by unique, minimum coverage and repeats with ties beyond third place', () => {
  const t = tables(['A', 'B', 'B', 'C'], ['A', 'B', 'B', 'D'])
  expect(suggest(t).exact[0]).toMatchObject({ shared: 2, unique: 1, hits: [3, 3], repeated: 4 })
  const rows = [['A', 'A'], ['B', 'B']]
  expect(suggest(tables(rows, rows)).exact.map(s => s.tiedCount)).toEqual([4, 4, 4])
  const ranked = suggest(tables([['K', 'A'], ['K', 'B']], [['K', 'B'], ['K', 'A']]))
  expect(warning(ranked, [0, 0])?.alternative?.columns).toEqual([1, 1])
  expect(warning(ranked, [1, 1])).toBeUndefined()
})

test('tentative passes use the first equally ranked rule, never override duplicate-only evidence', () => {
  expect(suggest(tables([' a', 'B'], ['a', 'b'])).tentative[0].probe).toBe('J02')
  expect(suggest(tables(['x', 'x', ' A'], ['x', 'A'])).tentative).toEqual([])
  expect(suggest(tables([7], ['7'])).tentative[0].probe).toBe('J03')
})

test('customer overlap can outrank the actual orders and cannot establish order identity', () => {
  const data = tables([['C1', 'O1'], ['C2', 'O2'], ['C3', 'O3']], [['C2', 'O4'], ['C3', 'O3'], ['C1', 'O5']])
  const ranking = suggest(data)
  expect(ranking.exact[0]).toMatchObject({ columns: [0, 0], unique: 3, hits: [3, 3] })
  expect(warning(ranking, [0, 0])).toBeUndefined()
  expect(warning(ranking, [1, 1])?.alternative?.columns).toEqual([0, 0])
  expect(baseline(data, [1, 1]).pairs).toEqual([['L:4', 'R:3']])
})
