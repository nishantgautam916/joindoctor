import { basename, presentation, type SourceInfo, type Sources } from './labels'
import { AccountingError, assertAccounted, baseline, evaluate, requireValid } from './engine/match'
import type { Impact, Policy, Ranking, Side, Tables } from './engine/model'
import { rules } from './engine/model'
import { assertImpact } from './engine/simulate'
import { changes, propose } from './engine/report'
import type { Run } from './engine/report'
import { suggest } from './engine/suggest'
import { page, report } from './details'
import { workbook } from './io/export'
import { openTable } from './io/read'
import type { Input } from './io/read'
import { InputError } from './io/types'
import type { Format, TableSelection } from './io/types'
import type { Action, Choice, Page, Reply, Report, RequestData } from './protocol'

type Source = { info: SourceInfo, bytes: ArrayBuffer, format: Format, input?: Input }

export class Session {
  private sources: Partial<Record<Side, Source>> = {}
  private revision = 0
  private failedCheck = false
  private ranking?: Ranking
  private run?: Run
  private draft?: Impact
  private preview?: number
  private history: Policy[] = []
  private last?: Report

  private clear() {
    this.run = this.draft = this.preview = this.last = undefined
    this.history = []
  }

  private previews(): Page['previews'] {
    return { L: this.sources.L?.input?.preview, R: this.sources.R?.input?.preview }
  }

  private async load(side: Side, selection?: TableSelection): Promise<Page> {
    const source = this.sources[side]!
    source.input = undefined
    const result = await openTable(source.bytes, source.format, side, selection)
    if (result.ok) source.input = result.data
    return { view: 'input', previews: this.previews(), error: result.ok ? undefined : { ...result.error, side } }
  }

  private tables(): Tables {
    return [this.sources.L!.input!.table, this.sources.R!.input!.table]
  }

  private choices(): Choice[] {
    const tables = this.tables()
    this.ranking = suggest(tables)
    const inputs = tables.map(t => new Map(t.rows.map(r => [r.id, r])))
    return [...this.ranking.exact, ...this.ranking.tentative].map(score => ({
      score, examples: score.samples.map(([l, r]) => [inputs[0].get(l)!, inputs[1].get(r)!])
    }))
  }

  private names(): Sources {
    return [this.sources.L!.info, this.sources.R!.info]
  }

  private show(): Page {
    this.last = report(this.run!, presentation(this.names(), this.run!.tables, this.run!.columns), !!this.history.length, this.draft, this.preview)
    return { view: this.draft ? 'preview' : 'report', previews: this.previews(), report: this.last }
  }

  private promote(preview: number, acknowledgeLoss: boolean) {
    const run = this.run!, draft = this.draft
    if (!draft || preview !== this.preview) throw new InputError({ code: 'stale' })
    assertAccounted(run.tables, run.approved)
    assertAccounted(run.tables, draft.proposed)
    assertImpact(run.approved, draft)
    if (draft.switches.length) throw new InputError({ code: 'switch' })
    if (changes(draft).atRisk[0] && !acknowledgeLoss) throw new InputError({ code: 'loss' })
    this.history.push(run.approved.policy)
    run.approved = draft.proposed
  }

  private async execute(action: Action): Promise<Reply['data']> {
    if (action.kind === 'open' || action.kind === 'select' || action.kind === 'input' || action.kind === 'reject') {
      this.clear()
      this.ranking = undefined
      if (action.kind === 'reject') {
        delete this.sources[action.side]
        return { view: 'input', previews: this.previews(), error: { code: action.code, side: action.side } }
      }
      if (action.kind === 'input') return { view: 'input', previews: this.previews() }
      if (action.kind === 'open') this.sources[action.side] = {
        bytes: action.bytes, format: action.format, info: { ...action.source, name: basename(action.source.name) }
      }
      return this.load(action.side, action.kind === 'select' ? action.selection : undefined)
    }
    if (action.kind === 'rank') {
      this.clear()
      return { view: 'keys', previews: this.previews(), choices: this.choices() }
    }
    if (action.kind === 'confirm') {
      this.clear()
      const tables = this.tables(), columns = action.columns
      requireValid(this.ranking && columns.every((c, i) => Number.isInteger(c) && c >= 0 && c < tables[i].names.length))
      const b = baseline(tables, columns)
      this.run = { tables, columns, ranking: this.ranking, baseline: b, approved: b }
      return this.show()
    }
    const run = this.run
    requireValid(run)
    if (action.kind === 'page') return page(run, this.last!.text, this.draft, this.last!.summaries, action.filter, action.offset)
    if (action.kind === 'export') {
      if (this.draft || this.preview) throw new InputError({ code: 'stale' })
      if (action.book !== 'audit' && (action.book !== 'merged' || !['matched', 'allMain'].includes(action.format))) {
        throw new InputError({ code: 'output' })
      }
      return workbook(run, this.names(), action)
    }
    if (action.kind === 'simulate') {
      this.draft = undefined
      this.preview = this.revision
      const enabled = rules.filter(r => action.policy.enabled.includes(r))
      this.draft = propose(run, { enabled, placeholders: action.policy.placeholders })
      return this.show()
    }
    if (action.kind === 'apply') this.promote(action.preview, action.acknowledgeLoss)
    else if (action.kind === 'undo') {
      requireValid(!this.draft && !this.preview && this.history.length)
      const previous = this.history[this.history.length - 1]
      run.approved = evaluate(run.tables, run.columns, run.baseline, previous)
      this.history.pop()
    } else requireValid(action.kind === 'discard')
    this.draft = this.preview = undefined
    return this.show()
  }

  async handle({ revision, action }: RequestData): Promise<Reply> {
    if (revision !== this.revision + 1) return { revision, data: { failure: { code: 'stale' } } }
    this.revision = revision
    if (this.failedCheck) return { revision, data: { failure: { code: 'check' } } }
    try {
      return { revision, data: await this.execute(action) }
    } catch (error) {
      if (error instanceof AccountingError) this.failedCheck = true
      const failure = error instanceof InputError ? error.detail :
        { code: action.kind === 'export' && !this.failedCheck ? 'output' : 'check' }
      return { revision, data: { failure } }
    }
  }
}
