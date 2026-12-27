import { expect, test } from 'vitest'
import { defaults, rules } from '../src/engine/model'
import { project, scientific } from '../src/engine/keys'
import { assertAccounted, baseline, evaluate } from '../src/engine/match'
import { simulate, assertImpact } from '../src/engine/simulate'
import { cell, tables } from './fixtures/tables'

const columns = [0, 0] as const
const fixture = tables(['07', '7', '003', 'X'], ['7', '3', 'X'])
const base = baseline(fixture, columns)
const all = { ...defaults, enabled: rules }

test('same pair count can hide a loss and a recovery', () => {
  const impact = simulate(fixture, columns, base, base, { ...defaults, enabled: ['J07'] })
  expect(base.pairs).toEqual([['L:3', 'R:2'], ['L:5', 'R:4']])
  expect(impact.proposed.pairs).toEqual([['L:4', 'R:3'], ['L:5', 'R:4']])
  expect([...impact.changes.values()]).toEqual(['unresolved', 'atRisk', 'recovered', 'kept', 'atRisk', 'recovered', 'kept'])
  expect(impact.proposed.groups[0].collision).toBe(true)
})

test('every row occurs exactly once in both partitions for all 64 rule combinations and both zero policies', () => {
  const data = tables(['07', '7', '003', 'X', 42, ' A\u200b\u00a0', null, '00'], ['7', '3', 'X', '42', 'a', '0'])
  const before = JSON.stringify(data)
  const b = baseline(data, columns)
  const ids = data.flatMap(t => t.rows.map(r => r.id))
  for (let mask = 0; mask < 64; ++mask) for (const placeholders of [defaults.placeholders, []]) {
    const enabled = rules.filter((_, i) => mask & (1 << i)).reverse()
    const impact = simulate(data, columns, b, b, { enabled, placeholders })
    assertAccounted(data, impact.proposed)
    assertImpact(b, impact)
    const rows = impact.proposed.rows
    expect(rows.map(r => r.projection.id)).toEqual(ids)
    expect([...impact.changes.keys()]).toEqual(ids)
    for (const side of ['L', 'R']) {
      const outcomes = ['excluded', 'ambiguous', 'exact', 'cleaned', 'leftOnly', 'rightOnly']
      const labels = ['kept', 'recovered', 'atRisk', 'unresolved']
      const expected = ids.filter(id => id[0] === side)
      expect(outcomes.flatMap(o => rows.filter(r => r.outcome === o && r.projection.id[0] === side)
        .map(r => r.projection.id)).sort()).toEqual(expected.sort())
      expect(labels.flatMap(c => expected.filter(id => impact.changes.get(id) === c)).sort()).toEqual(expected)
    }
  }
  expect(JSON.stringify(data)).toBe(before)
})

test('a proposed replacement remains unresolved and blocks approval', () => {
  const t = tables(['ab'], ['AB', 'ab '])
  const b = baseline(t, columns)
  const a = evaluate(t, columns, b, { ...defaults, enabled: ['J09'] })
  const p = simulate(t, columns, b, a, { ...defaults, enabled: ['J02'] })
  expect(p.switches).toEqual(['L:2'])
  expect([...p.changes.values()]).toEqual(['atRisk', 'atRisk', 'unresolved'])
})

test('invisible-only IDs and disguised tokens never pair by default, in either direction', () => {
  const ids = ['\u200e', ' \u00ad', '\u001b', '\ufeff0', 'n/\u200ba', ' MISSING\u2060 ', 'A\u200dB', 'AB']
  for (const data of [tables(ids, [...ids].reverse()), tables([...ids].reverse(), ids)]) {
    const b = baseline(data, columns)
    expect(b.pairs).toEqual(data[0].rows[0].cells[0].value === 'AB'
      ? [['L:2', 'R:9'], ['L:3', 'R:8']] : [['L:8', 'R:3'], ['L:9', 'R:2']])
    const p = simulate(data, columns, b, b, { enabled: [], placeholders: [] })
    expect([...p.changes.values()].filter(v => v === 'recovered')).toHaveLength(6)
    expect(p.proposed.rows.filter(r => r.outcome === 'excluded')).toHaveLength(6)
    const cleaned = simulate(data, columns, b, b, all)
    expect(cleaned.proposed.pairs).toEqual([])
    expect([...cleaned.changes.values()].filter(v => v === 'atRisk')).toHaveLength(4)
  }
})

test('fixed order, internal spaces, exclusions, and Unicode case limits', () => {
  const run = (v: string | number) => project('L:2', cell(v), all)
  expect(run(' A\u200d\u202f').steps.map(s => s.rule)).toEqual(['J12', 'J11', 'J02', 'J09'])
  expect(run('Straße A').key).toEqual(['text', 'straße a'])
  expect(run('00').excluded).toContain('J06')
  expect(run('\u0085\ufeff').excluded).toContain('J05')
  expect(run('1e\u20602').excluded).toContain('J17')
  expect(run(999999999999999).key).toEqual(['text', '999999999999999'])
  expect(run(1000000000000000).excluded).toContain('Unsafe')
  expect(run('0001234567890123456789').key?.[1]).toBe('1234567890123456789')
  expect(scientific(' -1.20E-2 ')).toBe('-0.012')
  expect(scientific('+.23e3')).toBe('+230')
  expect(scientific('1e256')).toContain('limit')
  expect(scientific('e+2')).toBeUndefined()
})

test('accounting fails closed on duplicate IDs, missing partners and incorrect change labels', () => {
  expect(() => assertAccounted(fixture, { ...base, rows: [...base.rows, base.rows[0]] })).toThrow()
  expect(() => assertAccounted(fixture, { ...base, pairs: [] })).toThrow()
  const impact = simulate(fixture, columns, base, base, defaults)
  expect(() => assertImpact(base, { ...impact, changes: new Map() })).toThrow()
})
