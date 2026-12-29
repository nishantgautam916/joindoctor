export type Side = 'L' | 'R'
export type RowId = `${Side}:${number}`
export type Cell = {
  kind: 'text' | 'number' | 'blank' | 'date' | 'error' | 'boolean' | 'unsupported'
  value: string | number | boolean | null
  display?: string
  format?: string
  formula?: string
}
export function cellText(cell: Cell): string {
  if (cell.formula !== undefined) return '=' + cell.formula
  if (cell.kind === 'error' && cell.display) return cell.display
  return String(cell.value ?? '')
}

export type Row = { id: RowId, record: number, cells: readonly Cell[] }
export type Table = { side: Side, delimiter?: ',' | ';' | '\t', sheet?: string, header: number, names: readonly string[], rows: readonly Row[] }
export type Tables = readonly [Table, Table]
export type Columns = readonly [number, number]
export type Pair = readonly [RowId, RowId]
export type Key = readonly ['text', string] | readonly ['number', number]
export const rules = Object.freeze(['J03', 'J12', 'J11', 'J02', 'J09', 'J07'] as const)
export type Rule = typeof rules[number]
export type Code = Rule | 'J04' | 'J05' | 'J06' | 'J08' | 'J10' | 'J13' | 'J16' | 'J17'
export type Policy = { formatted?: boolean, enabled: readonly Rule[], placeholders: readonly string[] }
export const defaults: Policy = Object.freeze({
  enabled: Object.freeze([]), placeholders: Object.freeze(['missing', 'n/a', '-', '0', 'null', '#n/a'])
})

export type Step = { rule: Rule, before: Key, after: Key }
export type Projection = {
  id: RowId, original: Cell, key?: Key, excluded?: string, steps: readonly Step[]
}
export type Group = { key: Key, left: readonly RowId[], right: readonly RowId[], collision: boolean }
export type Outcome = 'excluded' | 'ambiguous' | 'exact' | 'cleaned' | 'leftOnly' | 'rightOnly'
export type Direction = 'main' | 'lookup' | 'both'
export type ResultRow = {
  projection: Projection, outcome: Outcome, partner?: RowId,
  sharedWith?: readonly RowId[], shared?: 'main' | 'lookup'
}
export type Snapshot = {
  direction: Direction, policy: Policy, rows: readonly ResultRow[], groups: readonly Group[], pairs: readonly Pair[]
}
export type Change = 'kept' | 'atRisk' | 'recovered' | 'unresolved'
export type Impact = {
  proposed: Snapshot, lostPairs: number, changes: ReadonlyMap<RowId, Change>, switches: readonly RowId[]
}
export type Score = {
  columns: Columns, singletons: readonly [number, number], shared: number, unique: number, hits: readonly [number, number], repeated: number,
  repeatedRows?: number[], sizes?: number[][],
  probe?: Rule, samples: readonly Pair[], tiedCount: number
}
export type Ranking = { candidates?: readonly Score[], exact: readonly Score[], tentative: readonly Score[] }

export type Fact = string | Score | {
  counts: [number, number], fresh: [boolean, boolean], agreement: [string, string], collapsed: (0 | 1)[]
}
export type Finding = {
  code: Code, rows: readonly RowId[], reason: string, action: string, probe?: Policy,
  notes: ReadonlyMap<RowId, Fact>, affected: readonly [number, number],
  distinct: readonly [number, number], avoided?: number
}
export type Context = { tables: Tables, columns: Columns, ranking: Ranking, baseline: Snapshot,
  approved: Snapshot, impact: Impact }
