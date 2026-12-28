import { defaults } from './model'
import type { Columns, Direction, Group, Pair, Projection, Policy, ResultRow, RowId, Snapshot, Tables } from './model'
import { group, projector } from './keys'

export class AccountingError extends Error {}

export function requireValid(ok: unknown): asserts ok {
  if (!ok) throw new AccountingError('Row accounting failed')
}

export function members(groups: readonly Group[]): Map<RowId, Group> {
  const index = new Map<RowId, Group>()
  for (const g of groups) {
    for (const side of [g.left, g.right]) for (const id of side) {
      requireValid(!index.has(id) && id[0] === (side === g.left ? 'L' : 'R'))
      index.set(id, g)
    }
  }
  return index
}

export function partners(row: ResultRow): readonly RowId[] {
  return row.sharedWith ?? (row.partner ? [row.partner] : [])
}

export function samePartners(a: ResultRow, b: ResultRow) {
  const x = partners(a), y = partners(b)
  return x.length === y.length && x.every((id,i) => id === y[i])
}

export function allowed(g: Group, direction: Direction) {
  const l = g.left.length, r = g.right.length
  if (g.collision || !l || !r) return false
  return direction === 'main' ? r === 1 : direction === 'lookup' ? l === 1 : l === 1 || r === 1
}

function classify(projection: Projection, g: Group, direction: Direction): ResultRow {
  if (!allowed(g,direction)) {
    const blocked = g.collision || g.left.length > 1 || g.right.length > 1
    return {projection,outcome:blocked ? 'ambiguous' : g.left.length ? 'leftOnly' : 'rightOnly'}
  }
  const ids = projection.id[0] === 'L' ? g.right : g.left
  const shared = g.left.length > 1 ? 'lookup' : g.right.length > 1 ? 'main' : undefined
  return {projection,outcome:'exact',shared,...(ids.length === 1 ? {partner:ids[0]} : {sharedWith:ids})}
}

function calculate(tables: Tables, columns: Columns, policy: Policy, direction: Direction, base?: Snapshot): Snapshot {
  const project = projector(policy)
  const projections = tables.flatMap((table, side) =>
    table.rows.map(row => project(row.id, row.cells[columns[side]])))
  const groups = group(projections)
  const index = members(groups)
  const exact = new Map(base?.rows.map(r => [r.projection.id,r]))
  const pairs: Pair[] = []
  const rows = projections.map((projection): ResultRow => {
    const id = projection.id
    if (projection.excluded) return {projection,outcome:'excluded'}
    const row = classify(projection,index.get(id)!,direction)
    if (row.outcome === 'exact') {
      if (base && !samePartners(row,exact.get(id)!)) row.outcome = 'cleaned'
      if (id[0] === 'L') for (const other of partners(row)) pairs.push([id,other])
    }
    return row
  })
  const snapshot = { direction, policy, groups, rows, pairs }
  assertAccounted(tables, snapshot)
  return snapshot
}

export function baseline(tables: Tables, columns: Columns, direction: Direction = 'main'): Snapshot {
  return calculate(tables, columns, defaults, direction)
}

export function evaluate(tables: Tables, columns: Columns, base: Snapshot, policy: Policy): Snapshot {
  return calculate(tables, columns, policy, base.direction, base)
}

export function assertAccounted(tables: Tables, snapshot: Snapshot): void {
  const input = new Set<RowId>()
  let offset = 0
  for (const [i, table] of tables.entries()) for (const row of table.rows) {
    requireValid(row.id === (i === 0 ? 'L:' : 'R:') + row.record && !input.has(row.id))
    requireValid(snapshot.rows[offset++]?.projection.id === row.id)
    input.add(row.id)
  }
  const keys = new Set<string | number>()
  for (const g of snapshot.groups) {
    requireValid((g.left.length || g.right.length) && !keys.has(g.key[1]))
    keys.add(g.key[1])
  }
  const index = members(snapshot.groups)
  const rows = new Map(snapshot.rows.map(r => [r.projection.id, r]))
  const order = new Map(snapshot.rows.map((r,i)=>[r.projection.id,i]))
  for (const g of snapshot.groups) {
    let collision = false
    for (const ids of [g.left,g.right]) {
      const first = rows.get(ids[0])?.projection.original
      for (const [i,id] of ids.entries()) {
        const cell = rows.get(id)?.projection.original
        requireValid(first && cell && (!i || order.get(ids[i-1])! < order.get(id)!))
        if (cell.kind !== first.kind || cell.value !== first.value) collision = true
      }
    }
    requireValid(g.collision === collision)
  }
  let position = 0
  for (const row of snapshot.rows) {
    const {projection, outcome} = row
    const {id,key,excluded} = projection
    requireValid(input.delete(id))
    const g = index.get(id)
    if (excluded) {
      requireValid(!g && outcome === 'excluded' && !row.partner && !row.sharedWith && !row.shared)
      continue
    }
    requireValid(g && key && g.key[1] === key[1])
    index.delete(id)
    const expected = classify(projection,g,snapshot.direction)
    requireValid(row.partner === expected.partner && row.shared === expected.shared &&
      !!row.sharedWith === !!expected.sharedWith && samePartners(row,expected) &&
      (expected.outcome === outcome || (expected.outcome === 'exact' && outcome === 'cleaned')))
    if (id[0] === 'L') for (const other of partners(row)) {
      const pair = snapshot.pairs[position++]
      requireValid(pair?.[0] === id && pair[1] === other && rows.get(other)?.outcome === outcome)
    }
  }
  requireValid(!input.size && !index.size && position === snapshot.pairs.length)
}
