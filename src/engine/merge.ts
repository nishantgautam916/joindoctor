import { members, requireValid, assertAccounted } from './match'
import type { Group, ResultRow, Row, RowId, Snapshot, Tables } from './model'
import type { Run } from './report'

export type MergeFormat = 'matched' | 'allMain' | 'allLookup' | 'full'
export type Slot = 0 | 1
export type Reason = 'formula' | 'error' | 'date' | 'boolean' | 'unsafe' | 'unsupported' |
  'blank' | 'placeholder' | 'exponent' | 'collision' | 'both' | 'repeat' | 'miss'
export type Exception = { reason: Reason, affected: readonly Slot[] }
export type Entry = { slot: Slot, row: Row, result: ResultRow, exception?: Exception }
export type MergeRow = { main?: Entry, lookup?: Entry }
export type Projection = { merged: MergeRow[], exceptions: Entry[], ledgers: [Entry[], Entry[]] }

// Exact adapter over the engine's first recorded exclusion. Unknown states fail closed.
export const exclusions = new Map<string, Reason>([
  ['Formula · supply a values-only text ID', 'formula'],
  ['error · supply a values-only text ID', 'error'],
  ['date · supply a values-only text ID', 'date'],
  ['boolean · supply a values-only text ID', 'boolean'],
  ['Unsafe number · supply a values-only text ID', 'unsafe'],
  ['unsupported · supply a values-only text ID', 'unsupported'],
  ['J05 Missing ID', 'blank'], ['J06 Placeholder', 'placeholder'], ['J17 Exponent text', 'exponent']
])

export function collapsing(g: Group, original: (id: RowId) => ResultRow['projection']['original']): Slot[] {
  const affected: Slot[] = []
  for (const slot of [0, 1] as const) {
    const ids = slot ? g.right : g.left
    if (ids.length < 2) continue
    const first = original(ids[0])
    if (ids.some(id => original(id).kind !== first.kind || original(id).value !== first.value)) affected.push(slot)
  }
  return affected
}

export function classifier(snapshot: Snapshot, rows = new Map(snapshot.rows.map(r => [r.projection.id, r])),
  groups = members(snapshot.groups)) {
  const reasons = new Map<Group, Exception>()
  for (const g of snapshot.groups) {
    const collapsed = collapsing(g, id => rows.get(id)!.projection.original)
    requireValid(g.collision === Boolean(collapsed.length))
    const l = g.left.length, r = g.right.length
    if (g.collision) reasons.set(g, { reason: 'collision', affected: collapsed })
    else if (l > 1 && r > 1) reasons.set(g, { reason: 'both', affected: [0, 1] })
    else if (l > 1 || r > 1) reasons.set(g, { reason: 'repeat', affected: [l > 1 ? 0 : 1] })
    else if (!l || !r) reasons.set(g, { reason: 'miss', affected: [l ? 1 : 0] })
  }
  return (id: RowId): Exception | undefined => {
    const result = rows.get(id)
    requireValid(result)
    if (result.projection.excluded) {
      const reason = exclusions.get(result.projection.excluded)
      requireValid(reason && result.outcome === 'excluded' && !result.partner && !groups.has(id))
      return { reason, affected: [id[0] === 'L' ? 0 : 1] }
    }
    const g = groups.get(id)
    requireValid(g)
    const exception = reasons.get(g)
    requireValid(exception ? !result.partner : result.partner)
    return exception
  }
}

type Approved = Pick<Run, 'tables' | 'columns' | 'baseline' | 'approved'>
export function projectMerge(run: Approved, format: MergeFormat): Projection {
  const { tables, approved, baseline } = run
  assertAccounted(tables, baseline)
  assertAccounted(tables, approved)
  const index = new Map(approved.rows.map(r => [r.projection.id, r]))
  const classify = classifier(approved, index)
  const ledger = (slot: Slot) => tables[slot].rows.map((row): Entry => ({
    slot, row, result: index.get(row.id)!, exception: classify(row.id)
  }))
  const ledgers: Projection['ledgers'] = [ledger(0), ledger(1)]
  const exceptions = ledgers.flatMap(rows => rows.filter(e => e.exception))
  const merged: MergeRow[] = []
  if (format === 'allLookup') {
    const mains = new Map(ledgers[0].map(e => [e.row.id, e]))
    for (const lookup of ledgers[1]) merged.push({ main: lookup.result.partner && mains.get(lookup.result.partner), lookup })
  } else {
    const lookup = new Map(ledgers[1].map(e => [e.row.id, e]))
    for (const main of ledgers[0]) {
      const partner = main.result.partner
      if (partner || format === 'allMain') merged.push({ main, lookup: partner && lookup.get(partner) })
    }
    if (format === 'full') for (const e of exceptions) merged.push(e.slot ? { lookup: e } : { main: e })
  }
  const output = { merged, exceptions, ledgers }
  assertProjection(run, format, output)
  return output
}

function inputSets(tables: Tables) {
  return tables.map(t => new Set(t.rows.map(r => r.id)))
}

// Verify source object identity as well as IDs. A main-only copy never consumes a pair endpoint.
export function assertProjection(run: Approved, format: MergeFormat, output: Projection): void {
  requireValid(['matched','allMain','allLookup','full'].includes(format))
  const { tables, columns, approved, baseline } = run
  const exact = new Map(baseline.pairs)
  const remaining = inputSets(tables)
  const index = new Map(approved.rows.map(r => [r.projection.id, r]))
  const classify = classifier(approved, index)
  const ledger = new Map<RowId, Entry>()
  let exception = 0
  for (const slot of [0, 1] as const) {
    const entries = output.ledgers[slot], rows = tables[slot].rows
    requireValid(entries.length === rows.length)
    for (const [i, row] of rows.entries()) {
      const e = entries[i], expected = classify(row.id)
      requireValid(e && e.slot === slot && e.row === row && e.result === index.get(row.id) &&
        e.result.projection.original === row.cells[columns[slot]] &&
        e.exception?.reason === expected?.reason && e.exception?.affected.join() === expected?.affected.join())
      ledger.set(row.id, e)
      if (expected) requireValid(output.exceptions[exception++] === e && remaining[slot].delete(row.id))
    }
  }
  requireValid(exception === output.exceptions.length)
  const approvedByMain = new Map(approved.pairs)
  const retained = inputSets(tables)
  const keep = [format === 'allMain' || format === 'full', format === 'allLookup' || format === 'full']
  let pairs = 0, unpaired = 0
  for (const [position, { main, lookup }] of output.merged.entries()) {
    if (format === 'allMain') requireValid(main && tables[0].rows[position] === main.row)
    if (format === 'allLookup') requireValid(lookup && tables[1].rows[position] === lookup.row)
    for (const [slot, entry] of [main, lookup].entries()) if (entry) {
      requireValid(entry.slot === slot && ledger.get(entry.row.id) === entry && retained[slot].delete(entry.row.id))
    }
    if (!main || !lookup) {
      const single = main ?? lookup
      requireValid(single && keep[single.slot] && single.exception && !single.result.partner)
      if (format === 'full') requireValid(pairs === approved.pairs.length && single === output.exceptions[unpaired++])
      continue
    }
    const id = main.row.id, other = lookup.row.id
    if (format !== 'allLookup') requireValid(approved.pairs[pairs]?.[0] === id)
    pairs++
    requireValid(approvedByMain.get(id) === other && approvedByMain.delete(id) &&
      main.result.partner === other && lookup.result.partner === id &&
      main.result.outcome === (exact.get(id) === other ? 'exact' : 'cleaned') &&
      remaining[0].delete(id) && remaining[1].delete(other))
  }
  requireValid(!approvedByMain.size && remaining.every(set => !set.size) &&
    retained.every((set,i) => !keep[i] || !set.size))
}
