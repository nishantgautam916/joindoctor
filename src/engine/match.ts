import { defaults } from './model'
import type { Columns, Group, Outcome, Pair, Policy, ResultRow, RowId, Snapshot, Tables } from './model'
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

function classify(id: RowId, g: Group): [Outcome, RowId?] {
  if (g.collision || g.left.length > 1 || g.right.length > 1) return ['ambiguous']
  if (!g.left.length) return ['rightOnly']
  if (!g.right.length) return ['leftOnly']
  return ['exact', id[0] === 'L' ? g.right[0] : g.left[0]]
}

function calculate(tables: Tables, columns: Columns, policy: Policy, base?: Snapshot): Snapshot {
  const project = projector(policy)
  const projections = tables.flatMap((table, side) =>
    table.rows.map(row => project(row.id, row.cells[columns[side]])))
  const groups = group(projections)
  const index = members(groups)
  const exact = new Map(base?.pairs)
  const pairs: Pair[] = []
  const rows = projections.map((projection): ResultRow => {
    const id = projection.id
    if (projection.excluded) return { projection, outcome: 'excluded' }
    const [outcome, partner] = classify(id, index.get(id)!)
    if (!partner) return { projection, outcome }
    const pair: Pair = id[0] === 'L' ? [id, partner] : [partner, id]
    if (id === pair[0]) pairs.push(pair)
    return { projection, outcome: !base || exact.get(pair[0]) === pair[1] ? 'exact' : 'cleaned', partner }
  })
  const snapshot = { policy, groups, rows, pairs }
  assertAccounted(tables, snapshot)
  return snapshot
}

export function baseline(tables: Tables, columns: Columns): Snapshot {
  return calculate(tables, columns, defaults)
}

export function evaluate(tables: Tables, columns: Columns, base: Snapshot, policy: Policy): Snapshot {
  return calculate(tables, columns, policy, base)
}

export function assertAccounted(tables: Tables, snapshot: Snapshot): void {
  const input = new Set<RowId>()
  for (const [i, table] of tables.entries()) for (const row of table.rows) {
    requireValid(row.id === (i === 0 ? 'L:' : 'R:') + row.record && !input.has(row.id))
    input.add(row.id)
  }
  const keys = new Set<string | number>()
  for (const g of snapshot.groups) {
    requireValid((g.left.length || g.right.length) && !keys.has(g.key[1]))
    keys.add(g.key[1])
  }
  const index = members(snapshot.groups)
  const rows = new Map(snapshot.rows.map(r => [r.projection.id, r]))
  const pairs = new Map(snapshot.pairs)
  requireValid(pairs.size === snapshot.pairs.length)
  for (const { projection: { id, key, excluded }, partner, outcome } of snapshot.rows) {
    requireValid(input.delete(id))
    const g = index.get(id)
    if (excluded) {
      requireValid(!g && outcome === 'excluded' && partner === undefined)
      continue
    }
    requireValid(g && key && g.key[1] === key[1])
    index.delete(id)
    const [expected, other] = classify(id, g)
    requireValid(partner === other && (expected === outcome || (expected === 'exact' && outcome === 'cleaned')))
    if (partner) {
      const opposite = rows.get(partner)
      requireValid(opposite?.partner === id && opposite.outcome === outcome)
      if (id[0] === 'L') requireValid(pairs.get(id) === partner && pairs.delete(id))
    }
  }
  requireValid(!input.size && !index.size && !pairs.size)
}
