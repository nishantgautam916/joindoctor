import { expect, test } from 'vitest'
import { defaults, rules } from '../src/engine/model'
import type { Cell, Pair, Policy, Table, Tables } from '../src/engine/model'
import { assertAccounted, baseline } from '../src/engine/match'
import { projectMerge } from '../src/engine/merge'
import { simulate } from '../src/engine/simulate'
import { tables } from './fixtures/tables'

// A separate, deliberately quadratic oracle for this generator's alphabet.
function key(c: Cell, policy: Policy): string | number | null {
  let v = c.value
  if (typeof v !== 'number' && typeof v !== 'string') return null
  const allowed = () => {
    const plain = String(v).trim().toLowerCase()
    const visible = plain.split('\u200b').join('').trim()
    return !!visible && !policy.placeholders.includes(visible)
  }
  if (!allowed()) return null
  if (policy.enabled.includes('J03')) v = String(v)
  if (typeof v === 'number') return v
  if (policy.enabled.includes('J12')) v = v.split('\u200b').join('')
  if (!allowed()) return null
  if (policy.enabled.includes('J11')) v = v.split('\u00a0').join(' ')
  if (policy.enabled.includes('J02')) {
    while (v.startsWith(' ')) v = v.slice(1)
    while (v.endsWith(' ')) v = v.slice(0, -1)
  }
  if (policy.enabled.includes('J09')) v = v.toLowerCase()
  if (policy.enabled.includes('J07') && /^\d+$/.test(v)) v = BigInt(v).toString()
  return allowed() ? v : null
}

function expected([left, right]: Tables, policy: Policy): Pair[] {
  const pairs: Pair[] = []
  for (const row of left.rows) {
    const v = key(row.cells[0], policy)
    if (v === null) continue
    const like = (t: Table) => t.rows.filter(r => key(r.cells[0], policy) === v)
    const other = like(right)
    if (like(left).every(r => r.cells[0].value === row.cells[0].value) && other.length === 1) pairs.push([row.id, other[0].id])
  }
  return pairs
}

test('seed 314159 · 1,000 small jobs agree with slow enumeration, including reverse order and sides', () => {
  let seed = 314159
  const take = (n: number) => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
    return Math.floor(seed * n / 2 ** 32)
  }
  const pool = [null, '', ' ', 'a', ' A', 'A', 'A ', 'A\u00a0', 'a\u200b', 'X!', 'X-', '7', 7,
    '07', '7 ', '007', '0', '00', 0, 'Missing', 'N/A', 'a b', 'a\u00a0b', 'a\u200bb', 'n/\u200ba', '\u200b0']
  const values = () => Array.from({ length: 1 + take(8) }, () => pool[take(pool.length)])
  const columns = [0, 0] as const
  for (let n = 0; n < 1000; ++n) {
    const l = values(), r = values()
    const data = tables(l, r), reverse = tables(r, l)
    const policy = { enabled: rules.filter(() => take(2)), placeholders: take(2) ? defaults.placeholders : [] }
    const original = JSON.stringify(data)
    const run = (t: Tables) => {
      const b = baseline(t, columns)
      return simulate(t, columns, b, b, policy)
    }
    const p = run(data)
    const caseId = 'seed 314159 case ' + n
    expect(p.proposed.pairs, caseId).toEqual(expected(data, policy))
    expect(run(data), caseId).toEqual(p)
    const b = baseline(data, columns)
    for (const format of ['matched', 'allMain'] as const) {
      const output = projectMerge({ tables: data, baseline: b, approved: p.proposed, columns }, format)
      expect(output.merged.filter(r => r.lookup).map(r => [r.main!.row.id, r.lookup!.row.id])).toEqual(expected(data, policy))
    }
    const links = (pairs: Pair[], id: string) => pairs.flatMap(([l,r])=>l===id?[r]:r===id?[l]:[])
    const before = expected(data,defaults), after = expected(data,policy)
    const ids = data.flatMap(t => t.rows.map(r => r.id))
    expect(p.proposed.rows.map(r=>r.projection.id), caseId).toEqual(ids)
    expect([...p.changes.keys()], caseId).toEqual(ids)
    for (const row of p.proposed.rows) {
      const { id, original } = row.projection
      const v = key(original, policy)
      const next = links(after,id), old = links(before,id)
      expect(row.sharedWith ?? (row.partner ? [row.partner] : []),caseId).toEqual(next)
      const same = old.join() === next.join()
      const change = old.length ? (same ? 'kept' : 'atRisk')
        : next.length && next.every(other=>!links(before,other).length) ? 'recovered' : 'unresolved'
      expect(p.changes.get(id), caseId).toBe(change)
      const repeated = data.some(t=>t.rows.filter(r=>key(r.cells[0],policy)===v).length>1)
      const outcome = v === null ? 'excluded' : next.length ? (same ? 'exact' : 'cleaned')
        : repeated ? 'ambiguous' : id[0] === 'L' ? 'leftOnly' : 'rightOnly'
      expect(row.outcome, caseId).toBe(outcome)
    }
    const noop = simulate(data, columns, b, p.proposed, policy)
    expect(noop.proposed, caseId).toEqual(p.proposed)
    expect(noop.switches, caseId).toEqual([])
    expect([...noop.changes.values()].every(c => c === 'kept' || c === 'unresolved'), caseId).toBe(true)
    const backwards = data.map(t => ({ ...t, rows: [...t.rows].reverse() }))
    const permuted = run([backwards[0], backwards[1]])
    expect([...permuted.proposed.pairs].reverse()).toEqual(p.proposed.pairs)
    const mirrored = baseline(reverse,columns,'lookup')
    const mirror = simulate(reverse,columns,mirrored,mirrored,policy).proposed.pairs.map(([a, b]) => ['L' + b.slice(1), 'R' + a.slice(1)])
    expect(mirror.sort()).toEqual([...p.proposed.pairs].sort())
    expect(Object.fromEntries(permuted.changes)).toEqual(Object.fromEntries(p.changes))
    expect(JSON.stringify(data)).toBe(original)
  }
})

test('accounting rejects a duplicate group even if the forged groups split the IDs', () => {
  const data = tables(['A', 'A'], ['A', 'A'])
  const b = baseline(data, [0, 0])
  const groups = [0, 1].map(i => ({ ...b.groups[0], left: [data[0].rows[i].id], right: [data[1].rows[i].id] }))
  const rows = b.rows.map((r, i) => ({ ...r, outcome: 'exact' as const, partner: b.rows[(i + 2) % 4].projection.id }))
  expect(() => assertAccounted(data, { ...b, groups, rows, pairs: [['L:2','R:2'], ['L:3','R:3']] })).toThrow()
})
