import { evaluate, partners, requireValid, samePartners } from './match'
import type { Change, Columns, Impact, Policy, RowId, Snapshot, Tables } from './model'

function partition(approved: Snapshot, proposed: Snapshot): Impact {
  requireValid(approved.direction === proposed.direction)
  const old = new Map(approved.rows.map(row => [row.projection.id, row]))
  const changes = new Map<RowId, Change>()
  const switches: RowId[] = []
  requireValid(old.size === approved.rows.length)
  for (const row of proposed.rows) {
    const id = row.projection.id, previous = old.get(id)
    requireValid(previous && !changes.has(id))
    const next = partners(row)
    const wasUsed = partners(previous).length > 0
    const kept = wasUsed && samePartners(previous,row)
    if (wasUsed && next.length && !kept) switches.push(id)
    const label: Change = wasUsed ? (kept ? 'kept' : 'atRisk')
      : next.length && next.every(other => !partners(old.get(other)!).length) ? 'recovered' : 'unresolved'
    changes.set(id, label)
  }
  requireValid(changes.size === old.size)
  return { proposed, changes, switches, lostPairs: approved.pairs.filter(([l,r]) => changes.get(l) !== 'kept' || changes.get(r) !== 'kept').length }
}

export function assertImpact(approved: Snapshot, impact: Impact): void {
  const { changes, proposed, switches } = impact
  const expected = partition(approved, proposed)
  requireValid(expected.lostPairs === impact.lostPairs && expected.changes.size === changes.size && expected.switches.length === switches.length &&
    expected.switches.every((id, i) => switches[i] === id))
  for (const [id, change] of expected.changes) requireValid(changes.get(id) === change)
  if (!switches.length) {
    for (const [a,b] of [...approved.pairs,...proposed.pairs]) requireValid(changes.get(a) === changes.get(b))
  }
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
