import { allowed, baseline, evaluate, members, partners, requireValid, assertAccounted, samePartners } from './match'
import type { Direction, Group, ResultRow, Row, RowId, Snapshot, Tables } from './model'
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
    if (allowed(g,snapshot.direction)) continue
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
    requireValid(!!exception === !partners(result).length)
    return exception
  }
}

type Approved = Pick<Run, 'tables' | 'columns' | 'baseline' | 'approved'>
export function directionFor(goal: string): Direction {
  return goal === 'allLookup' ? 'lookup' : goal === 'full' ? 'both' : 'main'
}

// Rebuild both snapshots from the same confirmed columns and approved settings on a change of direction.
export function orient<T extends Approved>(run: T, goal: string): T {
  const direction = directionFor(goal)
  requireValid(run.baseline.direction === run.approved.direction)
  if (run.approved.direction === direction) return run
  assertAccounted(run.tables,run.approved)
  const base = baseline(run.tables,run.columns,direction)
  return {...run,baseline:base,approved:evaluate(run.tables,run.columns,base,run.approved.policy)}
}

export function projectMerge(source: Approved, format: MergeFormat | 'audit'): Projection {
  const run = format === 'audit' ? source : orient(source,format)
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
  const entries = new Map(ledgers.flat().map(e => [e.row.id,e]))
  if (format === 'allLookup') {
    for (const lookup of ledgers[1]) merged.push({ main: lookup.result.partner && entries.get(lookup.result.partner), lookup })
  } else if (format === 'allMain') {
    for (const main of ledgers[0]) merged.push({ main, lookup: main.result.partner && entries.get(main.result.partner) })
  } else {
    for (const [l,r] of approved.pairs) merged.push({main:entries.get(l),lookup:entries.get(r)})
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
export function assertProjection(source: Approved, format: MergeFormat | 'audit', output: Projection): void {
  requireValid(['matched','allMain','allLookup','full','audit'].includes(format))
  const run = format === 'audit' ? source : orient(source,format)
  const { tables, columns, approved, baseline } = run
  const exact = new Map(baseline.rows.map(r => [r.projection.id,r]))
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
      const result = index.get(row.id)!
      requireValid(e && e.slot === slot && e.row === row &&
        (run === source ? e.result === result : e.result.outcome === result.outcome &&
          e.result.shared === result.shared && samePartners(e.result,result)) &&
        (!partners(result).length || result.outcome === (samePartners(result,exact.get(row.id)!) ? 'exact' : 'cleaned')) &&
        e.result.projection.id === row.id && e.result.projection.original === row.cells[columns[slot]] &&
        e.exception?.reason === expected?.reason && e.exception?.affected.join() === expected?.affected.join())
      ledger.set(row.id, e)
      if (expected) requireValid(output.exceptions[exception++] === e && remaining[slot].delete(row.id))
    }
  }
  requireValid(exception === output.exceptions.length)
  // Each edge is consumed once. Each distinct endpoint belongs to used OR exceptions.
  const used = [new Set<RowId>(), new Set<RowId>()]
  const byLookup = new Map(format === 'allLookup' ? approved.pairs.map(([l,r])=>[r,l]) : [])
  let pairs = 0, unpaired = 0
  for (const [position, { main, lookup }] of output.merged.entries()) {
    if (format === 'allMain') requireValid(main && tables[0].rows[position] === main.row)
    if (format === 'allLookup') requireValid(lookup && tables[1].rows[position] === lookup.row)
    for (const [slot, entry] of [main, lookup].entries()) if (entry) {
      requireValid(entry.slot === slot && ledger.get(entry.row.id) === entry)
    }
    if (!main || !lookup) {
      const single = main ?? lookup
      requireValid(single?.exception && format !== 'matched' && format !== 'audit')
      if (format === 'full') requireValid(pairs === approved.pairs.length && single === output.exceptions[unpaired++])
      continue
    }
    const l = main.row.id, r = lookup.row.id
    requireValid(remaining[0].has(l) && remaining[1].has(r))
    if (format === 'allLookup') requireValid(byLookup.get(r) === l && byLookup.delete(r))
    else requireValid(approved.pairs[pairs]?.[0] === l && approved.pairs[pairs][1] === r)
    pairs++
    used[0].add(l)
    used[1].add(r)
  }
  requireValid(pairs === approved.pairs.length && remaining.every((set,i)=>set.size === used[i].size))
  if (format === 'full') requireValid(unpaired === output.exceptions.length)
  if (format === 'allMain' || format === 'allLookup')
    requireValid(output.merged.length === tables[format === 'allMain' ? 0 : 1].rows.length)
}
