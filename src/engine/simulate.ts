import { evaluate, requireValid } from './match'
import type { Change, Columns, Impact, Policy, RowId, Snapshot, Tables } from './model'

function partition(approved: Snapshot, proposed: Snapshot): Impact {
  const old = new Map(approved.rows.map(row => [row.projection.id, row.partner]))
  const changes = new Map<RowId, Change>()
  const switches: RowId[] = []
  requireValid(old.size === approved.rows.length)
  for (const { projection: { id }, partner } of proposed.rows) {
    requireValid(old.has(id) && !changes.has(id))
    const previous = old.get(id)
    if (previous && partner && previous !== partner) switches.push(id)
    const label: Change = previous ? (previous === partner ? 'kept' : 'atRisk')
      : partner && !old.get(partner) ? 'recovered' : 'unresolved'
    changes.set(id, label)
  }
  requireValid(changes.size === old.size)
  return { proposed, changes, switches }
}

export function assertImpact(approved: Snapshot, impact: Impact): void {
  const { changes, proposed, switches } = impact
  const expected = partition(approved, proposed)
  requireValid(expected.changes.size === changes.size && expected.switches.length === switches.length &&
    expected.switches.every((id, i) => switches[i] === id))
  const balance = { kept: 0, atRisk: 0, recovered: 0 }
  for (const [id, change] of expected.changes) {
    requireValid(changes.get(id) === change)
    if (change !== 'unresolved') balance[change] += id[0] === 'L' ? 1 : -1
  }
  requireValid(Object.values(balance).every(n => n === 0))
  const retained = approved.pairs.filter(([id]) => changes.get(id) === 'kept').length
  const gained = proposed.pairs.filter(([id]) => changes.get(id) === 'recovered').length
  if (!switches.length) requireValid(retained + gained === proposed.pairs.length)
}

export function compare(approved: Snapshot, proposed: Snapshot): Impact {
  const impact = partition(approved, proposed)
  assertImpact(approved, impact)
  return impact
}

export function simulate(tables: Tables, columns: Columns, base: Snapshot,
  approved: Snapshot, proposal: Policy): Impact {
  return compare(approved, evaluate(tables, columns, base, proposal))
}
