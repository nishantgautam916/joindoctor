import type { GroupReport, GroupPage, GroupFilter } from './groupDetails'
import type { Selection, lookupCounts } from './engine/lookup'
import type { Goal } from './goals'
import type { Change, Columns, Finding, Outcome, Policy, ResultRow, Row, Score, Side } from './engine/model'
import type { Changes, Counts } from './engine/report'
import type { Format, Preview, ReadError, TableSelection } from './io/types'

import type { MergeFormat, Exception } from './engine/merge'
import type { Presentation, SourceInfo } from './labels'

export type Download = { book: 'audit' } | { book: 'merged', format: MergeFormat }
export type Filter = 'all' | Change | Outcome | 'switches' | number
export type Action =
  | { kind: 'goal', goal: Goal, restart?: boolean } | { kind: 'dirty' }
  | { kind: 'reject', side: Side, code: 'size' | 'format' | 'invalid' }
  | { kind: 'open', side: Side, format: Format, bytes: ArrayBuffer, source: SourceInfo }
  | { kind: 'select', side: Side, selection: TableSelection }
  | { kind: 'rank' } | { kind: 'input' } | { kind: 'undo' } | { kind: 'discard' } | ({ kind: 'export' } & (Download | { book: 'lookup' | 'totals' | 'counts' }))
  | { kind: 'confirm', columns: Columns, selection?: Selection, amount?: number, countOnly?: boolean, restart?: boolean }
  | { kind:'profile', column:number }
  | { kind:'groupPage', filter:GroupFilter, offset:number }
  | { kind: 'simulate', policy: Policy }
  | { kind: 'apply', preview: number, acknowledgeLoss: boolean }
  | { kind: 'page', filter: Filter, offset: number }
export type RequestData = { revision: number, state: number, action: Action }
export type Detail = {
  row: Row, current: ResultRow, proposed?: ResultRow, change?: Change, note?: string,
  exception?: Exception, group?: string, newExclusion?: boolean
}
export type Summary = Omit<Finding, 'rows' | 'notes' | 'probe'> & {
  proposal?: Policy, totals?: Changes, examples: Detail[]
}
export type Choice = { score: Score, examples: [Row, Row][] }
export type Slice = { filter: Filter, offset: number, count: number, rows: Detail[] }
export type Sample = { lookup?: Selection & ReturnType<typeof lookupCounts>, title: string, headers: string[], rows: string[][], count: number }
export type Report = {
  goal: Exclude<Goal,'totals'>, sample: Sample, findingRows: number,
  text: Presentation, columns: Columns, approved: Policy, draft?: Policy, canUndo: boolean, preview?: number,
  baseline: Counts, current: Counts, proposed?: Counts, changes?: Changes, switches: number,
  summaries: Summary[], risks?: { newExclusions: number, newRepeats: number, collisions: number },
  initial?: Slice
}
export type Page = {
  group?: GroupReport, previousAmount?: number, countOnly?: boolean, active?: boolean,
  goal?: Goal, previous?: Columns, selection?: Selection,
  view: 'input' | 'keys' | 'report' | 'preview', previews: Partial<Record<Side, Preview>>,
  choices?: Choice[], report?: Report, error?: ReadError & { side?: Side }
}
export type Reply = { revision: number, state: number, data: Page | GroupPage | {profile: {number:number,blank:number,invalid:number}} | Slice | Uint8Array | { failure: ReadError } | { dirty: true } }
