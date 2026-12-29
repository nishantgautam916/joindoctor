import { amount, checkedTotal, type Amount } from './amount'
import { group, projector } from './keys'
import { members, requireValid } from './match'
import { collapsing, exclusions, type Exception, type Slot } from './merge'
import type { Change, Columns, Group, Policy, Projection, Row, RowId, Tables } from './model'

export type GroupInput = { tables: Tables, columns: Columns, column?: number, tokens: ReadonlyMap<number,string> }
export type Bucket = 'excluded' | 'collision' | 'alone' | 'shared'
export type Disposition = 'Counted' | 'Added' | 'Blank amount' | 'Invalid amount' | 'Held with group'
export type Shared = { group: Group, ref: number, total?: number, partial?: number, added: number, blanks: number, invalid: number,
  held: number, status: 'Counted' | 'Total ready' | 'Blank amounts skipped' | 'No amounts to add' | 'Total withheld' }
export type RecordResult = { row: Row, projection: Projection, bucket: Bucket, repeated: boolean, shared?: Shared,
  exception?: Exception, amount?: Amount, disposition?: Disposition }
type Counts = Record<Bucket,number>
export type GroupSnapshot = { policy: Policy, rows: [RecordResult[],RecordResult[]], groups: Shared[],
  counts: [Counts,Counts], dispositions: Record<Disposition,number> }
export type GroupRun = GroupInput & { baseline: GroupSnapshot, approved: GroupSnapshot }

function aggregate(g: Group, amounts: Map<RowId,Amount>): Shared {
  let sum = 0n, invalid = 0, blanks = 0, valid = 0
  for (const id of g.right) {
    const a = amounts.get(id)!
    if (a.kind === 'number') { sum += a.value; valid++ }
    else if (a.kind === 'blank') blanks++
    else invalid++
  }
  const checked = valid ? checkedTotal(sum) : undefined
  const total = invalid ? undefined : checked
  const partial = invalid ? checked : undefined
  const withheld = !!invalid || (!!valid && total === undefined)
  return { group:g, ref:Number(g.left[0].slice(2)), total, partial, blanks, invalid, held: withheld ? valid : 0,
    added: withheld ? 0 : valid, status: withheld ? 'Total withheld' : !valid ? 'No amounts to add' :
      blanks ? 'Blank amounts skipped' : 'Total ready' }
}

export function calculateGroups(input: GroupInput, policy: Policy): GroupSnapshot {
  const { tables, columns, column, tokens } = input
  requireValid(column === undefined || column !== columns[1] && Number.isInteger(column) && column >= 0 && column < tables[1].names.length)
  requireValid(column !== undefined || !policy.formatted)
  const project = projector(policy)
  const projections = new Map<RowId,Projection>()
  for (const [i,t] of tables.entries()) for (const row of t.rows) {
    requireValid(row.id === (i ? 'R:' : 'L:') + row.record && !projections.has(row.id))
    projections.set(row.id, project(row.id,row.cells[columns[i]]))
  }
  const keys = group([...projections.values()]), index = members(keys)
  const amounts = new Map<RowId,Amount>()
  if (column !== undefined) for (const r of tables[1].rows) amounts.set(r.id,amount(r.cells[column],tokens.get(r.record),policy.formatted))
  const shared = new Map<Group,Shared>(), blocked = new Map<Group,Exception>()
  for (const g of keys) {
    const affected = collapsing(g,id => projections.get(id)!.original)
    requireValid(g.collision === !!affected.length)
    if (g.collision) blocked.set(g,{reason:'collision',affected})
    else if (g.left.length && g.right.length) shared.set(g,column === undefined ?
      {group:g,ref:Number(g.left[0].slice(2)),status:'Counted',added:0,blanks:0,held:0,invalid:0} : aggregate(g,amounts))
  }
  const empty = (): Counts => ({excluded:0,collision:0,alone:0,shared:0})
  const counts: GroupSnapshot['counts'] = [empty(),empty()]
  const dispositions = {'Counted':0,'Added':0,'Blank amount':0,'Invalid amount':0,'Held with group':0}
  const ledger = (slot: Slot) => tables[slot].rows.map((row): RecordResult => {
    const projection = projections.get(row.id)!, g = index.get(row.id), a = amounts.get(row.id)
    const result = g && shared.get(g)
    const bucket = !g ? 'excluded' : g.collision ? 'collision' : result ? 'shared' : 'alone'
    counts[slot][bucket]++
    const repeated = !!g && (slot ? g.right : g.left).length > 1
    const base = {row,projection,repeated,amount:a,bucket} as RecordResult
    if (!g) {
      const reason = exclusions.get(projection.excluded!)
      requireValid(reason)
      return {...base,exception:{reason,affected:[slot]}}
    }
    requireValid(!projection.excluded && projection.key?.[1] === g.key[1])
    if (!result) return {...base,exception:blocked.get(g)}
    base.shared = result
    if (slot && column === undefined) {
      base.disposition = 'Counted'
      dispositions.Counted++
    } else if (a) {
      base.disposition = a.kind === 'blank' ? 'Blank amount' : a.kind === 'invalid' ? 'Invalid amount' :
        result.status === 'Total withheld' ? 'Held with group' : 'Added'
      dispositions[base.disposition]++
    }
    return base
  })
  const rows: GroupSnapshot['rows'] = [ledger(0),ledger(1)]
  const groups = [...shared.values()]
  for (const [i,c] of counts.entries()) requireValid(c.excluded+c.collision+c.alone+c.shared === tables[i].rows.length)
  requireValid(groups.reduce((n,g) => n+g.group.left.length,0) === counts[0].shared &&
    groups.reduce((n,g) => n+g.group.right.length,0) === counts[1].shared &&
    groups.reduce((n,g) => n+g.added,0) === dispositions.Added &&
    dispositions.Counted === (column === undefined ? counts[1].shared : 0) &&
    Object.values(dispositions).reduce((a,b) => a+b,0) === counts[1].shared)
  return {policy,counts,dispositions,rows,groups}
}

const same = (a: readonly RowId[], b: readonly RowId[]) => a.length === b.length && a.every((id,i) => id === b[i])
function equalResult(a: Shared,b: Shared) {
  return a.partial === b.partial && a.total === b.total && a.added === b.added && a.held === b.held && a.invalid === b.invalid &&
    a.blanks === b.blanks && a.status === b.status && a.ref === b.ref
}

// Rebuild from the source cells. Never stringify per-row group references:
// a single repeated key can contain both entire tables.
export function assertGroups(input: GroupInput, snapshot: GroupSnapshot) {
  const expected = calculateGroups(input,snapshot.policy)
  requireValid(snapshot.groups.length === expected.groups.length &&
    JSON.stringify(snapshot.counts) === JSON.stringify(expected.counts) &&
    JSON.stringify(snapshot.dispositions) === JSON.stringify(expected.dispositions))
  const checked = new Map<Shared,Shared>()
  for (const [i,b] of expected.groups.entries()) {
    const a = snapshot.groups[i]
    requireValid(a && equalResult(a,b) && same(a.group.left,b.group.left) && same(a.group.right,b.group.right) &&
      a.group.key[0] === b.group.key[0] && a.group.key[1] === b.group.key[1] && !a.group.collision)
    checked.set(b,a)
  }
  for (const [slot,rows] of expected.rows.entries()) {
    requireValid(snapshot.rows[slot].length === rows.length)
    for (const [i,b] of rows.entries()) {
      const a = snapshot.rows[slot][i]
      requireValid(a && a.row === b.row && a.projection.original === b.projection.original &&
        JSON.stringify(a.projection) === JSON.stringify(b.projection) && a.bucket === b.bucket &&
        JSON.stringify(a.exception) === JSON.stringify(b.exception) && a.repeated === b.repeated &&
        a.shared === (b.shared && checked.get(b.shared)) && a.disposition === b.disposition &&
        a.amount?.kind === b.amount?.kind && (b.amount?.kind !== 'number' ||
          (a.amount?.kind === 'number' && a.amount.value === b.amount.value && a.amount.decimal === b.amount.decimal)) &&
        (b.amount?.kind !== 'invalid' || (a.amount?.kind === 'invalid' && a.amount.reason === b.amount.reason)))
    }
  }
}

export type GroupImpact = { proposed: GroupSnapshot, changes: Map<RowId,Change>, switches: Set<RowId>,
  completed: number, lost: number, counts: Record<Change,[number,number]>, gainedRows: number, lostRows: number }

export function compareGroups(before: GroupSnapshot, proposed: GroupSnapshot): GroupImpact {
  const changes = new Map<RowId,Change>(), switches = new Set<RowId>()
  const counts: GroupImpact['counts'] = {kept:[0,0],atRisk:[0,0],recovered:[0,0],unresolved:[0,0]}
  const lost = new Set<Shared>()
  let gainedRows = 0, lostRows = 0, completed = 0
  const formatChanged = !!before.policy.formatted !== !!proposed.policy.formatted
  for (const [slot,rows] of before.rows.entries()) {
    const compared = new Map<Shared,Map<Shared,boolean>>()
    requireValid(rows.length === proposed.rows[slot].length)
    for (const [i,row] of rows.entries()) {
      const next = proposed.rows[slot][i], id = row.row.id
      requireValid(next.row === row.row && !changes.has(id))
      const a = row.shared, b = next.shared
      let change: Change = a ? 'atRisk' : b ? 'recovered' : 'unresolved'
      if (a && b) {
        let cache = compared.get(a)
        if (!cache) compared.set(a,cache = new Map())
        if (!cache.has(b)) {
          const mains = same(a.group.left,b.group.left), lookups = same(a.group.right,b.group.right)
          if (mains && lookups) {
            if (!formatChanged) requireValid(equalResult(a,b))
            if (slot === 0 && a.status === 'Total withheld' && b.total !== undefined) completed++
          }
          cache.set(b,slot ? mains : lookups)
        }
        if (cache.get(b)) change = 'kept'
        else switches.add(id)
      }
      if (change === 'atRisk' && a) lost.add(a)
      const used = (r: RecordResult) => r.disposition === 'Added' || r.disposition === 'Counted'
      if (used(row) && !used(next)) lostRows++
      if (!used(row) && used(next)) gainedRows++
      changes.set(id,change)
      counts[change][slot]++
    }
    requireValid(Object.values(counts).reduce((n,c) => n+c[slot],0) === rows.length)
  }
  return {proposed,changes,switches,counts,completed,lost:lost.size,gainedRows,lostRows}
}
