import { expect, test } from 'vitest'
import { diagnose } from '../src/engine/detectors'
import { baseline } from '../src/engine/match'
import { defaults, rules } from '../src/engine/model'
import type { Policy, Rule, Tables } from '../src/engine/model'
import { simulate } from '../src/engine/simulate'
import { suggest, warning } from '../src/engine/suggest'
import { Session } from '../src/session'
import type { Action, Page } from '../src/protocol'
import { tables } from './fixtures/tables'

const columns = [0, 0] as const

test.each([
  ['orders', 0, 2], ['invoices', 1, 0], ['stock', 2, 1], ['shipments', 0, 1], ['claims', 1, 2],
  ['receipts', 2, 0], ['returns', 0, 0], ['tickets', 1, 1], ['bookings', 2, 2], ['assets', 2, 1]
] as const)('T01 %s · choose the labelled key despite shared status and sequence columns', (label, l, r) => {
  const records = (key: number, order: number[]) => order.map((n, i) => {
    const row = [i < 2 ? 'Open' : 'Closed', i < 2 ? String(i + 1) : '']
    row.splice(key, 0, label + n)
    return row
  })
  const data = tables(records(l, [1, 2, 3, 4]), records(r, [3, 4, 1, 2, 5]))
  const best = suggest(data).exact[0]
  expect(best).toMatchObject({ columns: [l, r], unique: 4, tiedCount: 1, hits: [4, 4] })
  expect(best.samples).toEqual([['L:2', 'R:4'], ['L:3', 'R:5'], ['L:4', 'R:2'], ['L:5', 'R:3']])
})

test('T01 · minimum coverage wins before repeats, including a one-sided J08 override', () => {
  const data = tables([['A', 'Z'], ['B', 'Y'], ['B', 'W'], ['C', 'V']],
    [['A', 'Z'], ['B', 'S'], ['B', 'T'], ['D', 'U']])
  expect(suggest(data).exact[0].columns).toEqual([0, 0])
  const tied = tables([['A', 'Z'], ['B', 'Y'], ['B', 'W']], [['A', 'Z'], ['C', 'S'], ['D', 'T']])
  expect(suggest(tied).exact[0].columns).toEqual([1, 1])
  const unequal = tables([['A', 'X'], ['B', 'Y'], ['B', 'Z']], [['A', 'X'], ['B', 'Y'], ['D', 'W']])
  expect(suggest(unequal).exact[0].columns).toEqual([1, 1])
  expect(warning(suggest(unequal), columns)).toBeUndefined()
  expect(suggest(tables(['x'], ['y'])).tentative).toEqual([])
})

function diagnoseWith(data: Tables, enabled: readonly Rule[]) {
  const b = baseline(data, columns)
  const impact = simulate(data, columns, b, b, { ...defaults, enabled })
  return diagnose({ tables: data, columns, ranking: suggest(data), baseline: b, approved: b, impact })
}

test.each([
  ['J02', 'A  B', 'A B'], ['J03', 42, '042'], ['J04', 'A', 'a'], ['J05', '\u200dX', 'X'],
  ['J06', 'missing!', 'missing!'], ['J07', '00A', 'A'], ['J08', 'x', 'x'], ['J09', 'Straße', 'STRASSE'],
  ['J10', 'a', 'A'], ['J11', 'A\tB', 'A B'], ['J12', 'A\u200eB', 'AB'], ['J13', 'a', 'b'],
  ['J16', 'A', 'a'], ['J17', '1.2.3e1', '123']
] as const)('T02 %s · near miss', (code, a, b) => {
  const input = code === 'J13' ? tables([a, a], [b, b]) : tables([a], [b])
  // A combined J03 + J07 probe can align 42 and 042, but neither single change can.
  const enabled = rules.filter(rule => rule === code)
  expect(diagnoseWith(input, enabled).map(f => f.code)).not.toContain(code)
})

test('T02 · distinguish numeric exponent display, literal and malformed tokens', () => {
  const data = tables([{ kind: 'number', value: 120, display: '1.20E+02' }, '1.2E2', '.12e3', '1e-999', '1e+'],
    [120, '120', '1e+'])
  const note = diagnoseWith(data, []).find(f => f.code === 'J17')!
  expect(note.rows).toEqual(['L:2', 'L:3', 'L:4', 'L:5'])
  expect(note.notes.get('L:2')).toContain('Numeric display only')
  expect(note.notes.get('L:3')).toContain('120 · possible opposite value')
  expect(note.notes.get('L:5')).toContain('limit')
  expect(baseline(data, columns).pairs).toEqual([['L:2', 'R:2'], ['L:6', 'R:4']])
})

test('T02 · a collision without an opposite row still requires review', () => {
  const data = tables([' A', 'a', 'B', 'b', 42, '42'], ['b', '42'])
  const result = diagnoseWith(data, rules).find(f => f.code === 'J16')!
  expect(result.rows).toEqual(['L:2', 'L:3', 'L:4', 'L:5', 'L:6', 'L:7', 'R:2', 'R:3'])
  expect(result.distinct).toEqual([6, 2])
  expect(result.notes.get('L:2')).toMatchObject({ counts: [2, 0] })
})

test('T04 · every placeholder stays excluded across all policies, including newly exposed tokens', () => {
  const ids = [...defaults.placeholders, ' MISSING ', 'n/\u200ba', '00', 'NULL', 'nullish']
  const data = tables(ids, ids)
  const base = baseline(data, columns)
  for (let mask = 0; mask < 64; ++mask) {
    const enabled = rules.filter((_, i) => mask & (1 << i))
    const result = simulate(data, columns, base, base, { ...defaults, enabled })
    const pairs = result.proposed.pairs.map(([id]) => id)
    // An invisible mark cannot make a configured placeholder eligible, even before J12.
    expect(pairs).toEqual([...(enabled.includes('J07') ? [] : ['L:10']), 'L:12'])
  }
  const repeated = tables(Array(200).fill('MISSING'), Array(300).fill('MISSING'))
  expect(baseline(repeated, columns).pairs).toEqual([])
  expect(diagnoseWith(repeated, []).find(f => f.code === 'J06')).toMatchObject({ affected: [200, 300], avoided: 60000 })
  expect(diagnoseWith(tables(Array(200).fill('legitimate'), ['legitimate']), []).map(f => f.code)).toEqual(['J10'])
})

test('T05 · six potential pairs, five ambiguous rows and no multiplication', () => {
  const data = tables(['X', 'X'], ['X', 'X', 'X'])
  const f = diagnoseWith(data, []).find(f => f.code === 'J13')!
  expect(f.notes.get('R:4')).toMatchObject({ counts: [2, 3] })
  expect(baseline(data, columns).rows.map(row => row.outcome)).toEqual(Array(5).fill('ambiguous'))
  expect(baseline(data, columns).pairs).toEqual([])
})

async function session(left: string, right: string) {
  const instance = new Session()
  let revision = 0
  await instance.handle({ state: 0, revision: ++revision, action: { kind: 'goal', goal: 'matched' } })
  const send = async (action: Action) => (await instance.handle({ state: instance.state, revision: ++revision, action })).data
  for (const side of ['L', 'R'] as const) {
    const bytes = new TextEncoder().encode('ID\n' + (side === 'L' ? left : right)).buffer
    await send({ kind: 'open', side, source: { name: side === 'L' ? 'main.csv' : 'lookup.csv' }, format: 'csv', bytes })
  }
  await send({ kind: 'rank' })
  const first = await send({ kind: 'confirm', columns }) as Page
  const preview = async (policy: Policy) => (await send({ kind: 'simulate', policy }) as Page).report!
  const apply = async (preview: number) => send({ kind: 'apply', preview, acknowledgeLoss: true }) as Promise<Page>
  return { send, first, preview, apply }
}

test('T03 · three rules together recover exactly one pair, then undo restores the original report', async () => {
  const { first, send, preview, apply } = await session(' ab7\u00a0', 'AB7')
  for (const rule of rules) {
    expect((await preview({ ...defaults, enabled: [rule] })).changes?.recovered).toEqual([0, 0])
  }
  const p = await preview({ ...defaults, enabled: ['J11', 'J02', 'J09'] })
  expect(p.changes?.recovered).toEqual([1, 1])
  expect(p.initial?.rows.map(r => r.proposed?.partner)).toEqual(['R:2', 'L:2'])
  expect((await apply(p.preview!)).report?.current.cleaned).toEqual([1, 1])
  expect(await send({ kind: 'undo' })).toEqual(first)
})

test('T04 · allowing zero is a reversible policy change', async () => {
  const { first, send, preview, apply } = await session('0', '0')
  expect(first.report?.current.excluded).toEqual([1, 1])
  const p = await preview({ enabled: [], placeholders: defaults.placeholders.filter(v => v !== '0') })
  expect(p.changes?.recovered).toEqual([1, 1])
  expect((await apply(p.preview!)).report?.current.cleaned).toEqual([1, 1])
  expect(await send({ kind: 'undo' })).toEqual(first)
})

test('T06/T07 · every rule mask, both placeholder policies, complete report and export restored by undo', async () => {
  const { first, send, preview, apply } = await session('07\n7\n003\nX\n A\u200b\u00a0\n0\nB\nb', '7\n3\nX\na\n0\nB')
  const baselineBytes = await send({ kind: 'export', book: 'audit' })
  for (let mask = 0; mask < 64; ++mask) {
    for (const placeholders of [defaults.placeholders, []]) {
      const enabled = rules.filter((_, i) => mask & (1 << i))
      const p = await preview({ enabled, placeholders })
      expect(p.risks?.collisions).toBe(Number(enabled.includes('J07')) + Number(enabled.includes('J09')))
      if (p.risks?.collisions) expect(p.summaries.some(f => f.code === 'J16')).toBe(true)
      expect((await apply(p.preview!)).report?.current).toEqual(p.proposed)
      expect(await send({ kind: 'undo' })).toEqual(first)
    }
  }
  expect(await send({ kind: 'export', book: 'audit' })).toEqual(baselineBytes)
})

test('T02 · boundary evidence names the problem and the next action for each detector', () => {
  const checks: [string, Tables, Rule[], string, string][] = [
    ['J02', tables([' A '], ['A']), ['J02'], 'ordinary spaces', 'edge spaces'],
    ['J03', tables([-999999999999999], ['-999999999999999']), ['J03'], 'integer', 'unpadded'],
    ['J04', tables(['Y'], [['X', 1], ['X', 1]]), [], 'lookup ID', 'agree'],
    ['J05', tables(['\u0085\u2060'], [null]), [], 'whitespace', 'real ID'],
    ['J06', tables(['\u202f#N/A'], ['#n/a']), [], 'placeholder', 'legitimate'],
    ['J07', tables(['0001'], ['01']), ['J07'], 'digit strings', 'fixed widths'],
    ['J08', tables(['A'], ['B']), [], 'overlap', 'known record'],
    ['J09', tables(['İ'], ['i\u0307']), ['J09'], 'Lowercasing', 'case'],
    ['J10', tables([['X', 1], ['X', 2]], ['Y']), [], 'main ID', 'transactions'],
    ['J11', tables(['A\u00a0\u202fB'], ['A  B']), ['J11'], 'nonbreaking', 'edge spaces'],
    ['J12', tables(['A\u200b\u200c\u200d\u2060\ufeffB'], ['AB']), ['J12'], 'invisible', 'Joiners'],
    ['J13', tables(['Z', 'Z'], ['Z', 'Z']), [], 'Both files', 'specific ID'],
    ['J16', tables(['7', '07'], ['7']), ['J07'], 'Distinct original', 'cannot pair'],
    ['J17', tables(['1e255'], ['1' + '0'.repeat(255)]), [], 'Exponent text', 'original text']
  ]
  for (const [code, data, enabled, reason, action] of checks) {
    const finding = diagnoseWith(data, enabled).find(f => f.code === code)!
    expect(finding.reason, code).toContain(reason)
    expect(finding.action, code).toContain(action)
    if (code === 'J04') expect(finding.notes.get('R:2')).toMatchObject({ agreement: ['', 'agree'] })
    if (code === 'J10') expect(finding.notes.get('L:2')).toMatchObject({ agreement: ['conflict', ''] })
    if (code === 'J17') expect(finding.notes.get('L:2')).toContain('possible opposite value')
    if (code === 'J07') expect(finding.rows).toEqual(['L:2', 'R:2'])
  }
})

test('T07 · preserve a nonbaseline approval across a second apply and both undos', async () => {
  const { send, first, preview, apply } = await session('A \nB\n0', 'A\nb\n0')
  const one = await preview({ ...defaults, enabled: ['J02'] })
  const approved = await apply(one.preview!)
  const exportOne = await send({ kind: 'export', book: 'audit' })
  const two = await preview({ enabled: ['J02', 'J09'], placeholders: [] })
  expect(two.changes).toEqual({ pairCounts:{kept:1,atRisk:0,recovered:2,unresolved:0}, kept: [1, 1], atRisk: [0, 0], recovered: [2, 2], unresolved: [0, 0] })
  expect((await apply(two.preview!)).report?.current.cleaned).toEqual([3, 3])
  expect(await send({ kind: 'undo' })).toEqual(approved)
  expect(await send({ kind: 'export', book: 'audit' })).toEqual(exportOne)
  expect(await send({ kind: 'undo' })).toEqual(first)
})
