import { directionFor, orient } from './engine/merge'
import { goals, type Goal } from './goals'
import { basename, presentation, type SourceInfo, type Sources } from './labels'
import { AccountingError, assertAccounted, baseline, evaluate, requireValid } from './engine/match'
import type { Impact, Policy, Ranking, Side, Tables } from './engine/model'
import { assertGroups, calculateGroups, compareGroups, type GroupImpact, type GroupRun } from './engine/groups'
import { groupPage, groupReport } from './groupDetails'
import { amountColumn } from './io/amounts'
import { groupWorkbook } from './io/groupExport'
import { rules, defaults } from './engine/model'
import { assertImpact } from './engine/simulate'
import { changes, propose } from './engine/report'
import type { Run } from './engine/report'
import { suggest, suggestGroups } from './engine/suggest'
import { page, report } from './details'
import { selection, type Selection } from './engine/lookup'
import { workbook, lookupWorkbook } from './io/export'
import { openTable } from './io/read'
import type { Input } from './io/read'
import { InputError } from './io/types'
import type { Format, TableSelection } from './io/types'
import type { Action, Choice, Page, Reply, Report, RequestData } from './protocol'

type Source = { info: SourceInfo, bytes: ArrayBuffer, format: Format, input?: Input }

export class Session {
  private sources: Partial<Record<Side, Source>> = {}
  private revision = 0
  private version = 0
  get state() { return this.version }
  private goal?: Goal
  private selection?: Selection
  private selecting = false
  private dirty = false
  private failedCheck = false
  private ranking?: Ranking
  private run?: Run
  private grouped?: GroupRun
  private impact?: GroupImpact
  private amount?: Awaited<ReturnType<typeof amountColumn>>
  private draft?: Impact
  private preview?: number
  private history: Policy[] = []
  private last?: Report

  private clear() {
    this.grouped = this.impact = this.amount = undefined
    this.selection = undefined
    this.selecting = this.dirty = false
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
    this.ranking = this.goal === 'totals' ? suggestGroups(tables) : suggest(tables)
    const inputs = tables.map(t => new Map(t.rows.map(r => [r.id, r])))
    return [...this.ranking.exact, ...this.ranking.tentative].map(score => ({
      score, examples: score.samples.map(([l, r]) => [inputs[0].get(l)!, inputs[1].get(r)!])
    }))
  }

  private names(): Sources {
    return [this.sources.L!.info, this.sources.R!.info]
  }

  private show(): Page {
    if (this.grouped) {
      const run = this.grouped
      const group = groupReport(run,presentation(this.names(),run.tables,run.columns),!!this.history.length,this.impact,this.preview)
      return {view:this.impact ? 'preview' : 'report',previews:this.previews(),group}
    }
    requireValid(this.goal !== 'totals')
    this.last = report(this.run!, presentation(this.names(), this.run!.tables, this.run!.columns), !!this.history.length, this.goal!, this.draft, this.preview, this.selection)
    return { view: this.draft ? 'preview' : 'report', previews: this.previews(), report: this.last }
  }

  private promote(preview: number, acknowledgeLoss: boolean) {
    const run = this.run!, draft = this.draft
    if (!draft || preview !== this.preview) throw new InputError({ code: 'stale' })
    assertAccounted(run.tables, run.approved)
    assertAccounted(run.tables, draft.proposed)
    assertImpact(run.approved, draft)
    if (draft.switches.length) throw new InputError({ code: 'switch' })
    if (changes(draft).pairCounts.atRisk && !acknowledgeLoss) throw new InputError({ code: 'loss' })
    this.history.push(run.approved.policy)
    run.approved = draft.proposed
  }

  private async execute(action: Action): Promise<Reply['data']> {
    const stale = () => new InputError({ code: 'stale' })
    if (!action || typeof action !== 'object' || typeof action.kind !== 'string') throw stale()
    if (action.kind === 'apply' && typeof action.acknowledgeLoss !== 'boolean') throw stale()
    if (action.kind === 'export') {
      const keys = action.book === 'merged' ? ['kind','book','format'] : ['kind','book']
      if (Object.keys(action).some(k => !keys.includes(k))) throw stale()
    }
    if ((this.preview || this.dirty) && !['simulate','apply','discard','page','groupPage','dirty'].includes(action.kind)) throw stale()
    if (this.dirty && (action.kind === 'apply' || action.kind === 'groupPage' || action.kind === 'page')) throw stale()
    if (action.kind === 'goal') {
      if (typeof action.goal !== 'string' || !Object.hasOwn(goals, action.goal)) throw stale()
      const previous = this.run?.columns ?? this.grouped?.columns
      const crossing = (this.goal === 'totals') !== (action.goal === 'totals')
      if (crossing && previous && action.restart !== true) throw stale()
      this.goal = action.goal
      if (this.run && !crossing) this.run = orient(this.run,action.goal)
      if (crossing) {
        this.clear()
        if (this.ranking) {
          this.selecting = true
          return {view:'keys',previews:this.previews(),previous,choices:this.choices()}
        }
      }
      if (this.grouped) { this.selecting = false; return this.show() }
      if (this.goal !== 'lookup') this.selection = undefined
      if (this.ranking && this.goal === 'lookup') {
        this.selecting = true
        return { view:'keys', previews:this.previews(), previous:this.run?.columns, active:!!this.run, choices:this.choices(), selection:this.selection }
      }
      if (this.run) {
        this.selecting = false
        return this.show()
      }
      return this.ranking ? { view: 'keys', previews: this.previews(), choices: this.choices() }
        : { view: 'input', previews: this.previews() }
    }
    if (!this.goal) throw stale()
    if (action.kind === 'open' || action.kind === 'select' || action.kind === 'input' || action.kind === 'reject') {
      if (action.kind !== 'input' && action.side !== 'L' && action.side !== 'R') throw stale()
      if (action.kind === 'select') {
        if (!this.sources[action.side] || !action.selection) throw stale()
        const { delimiter } = action.selection
        if (delimiter !== undefined && ![',',';','\t'].includes(delimiter)) throw stale()
      }
      this.clear()
      this.ranking = undefined
      if (action.kind === 'reject') {
        delete this.sources[action.side]
        return { view: 'input', previews: this.previews(), error: { code: action.code, side: action.side } }
      }
      if (action.kind === 'input') return { view: 'input', previews: this.previews() }
      if (action.kind === 'open') {
        delete this.sources[action.side]
        if (!(action.bytes instanceof ArrayBuffer) || !action.source || typeof action.source.name !== 'string') {
          return { view:'input',previews:this.previews(),error:{code:'invalid',side:action.side} }
        }
        this.sources[action.side] = { bytes: action.bytes, format: action.format,
          info: { sample:action.source.sample === true, name: basename(action.source.name) } }
      }
      return this.load(action.side, action.kind === 'select' ? action.selection : undefined)
    }
    if (action.kind === 'rank') {
      if (!this.sources.L?.input || !this.sources.R?.input) throw stale()
      this.selecting = true
      return { view: 'keys', previews: this.previews(), previous: this.run?.columns ?? this.grouped?.columns, active:!!(this.run || this.grouped), previousAmount:this.grouped?.column, countOnly:!!this.grouped && this.grouped.column === undefined, selection: this.selection, choices: this.choices() }
    }
    if (action.kind === 'profile') {
      const c = action.column
      if (!this.selecting || this.goal !== 'totals' || !Number.isInteger(c) || c<0 || c>=this.tables()[1].names.length) throw stale()
      this.amount = undefined
      this.amount = await amountColumn(this.tables()[1],this.sources.R!.bytes,c)
      return {profile:this.amount.profile}
    }
    if (action.kind === 'confirm') {
      const tables = this.tables(), columns = action.columns
      requireValid(this.ranking && Array.isArray(columns) && columns.length === 2 && Array.from(columns).every((c, i) => Number.isInteger(c) && c >= 0 && c < tables[i].names.length))
      if (!this.selecting) throw stale()
      if (this.goal === 'totals') {
        const column = action.amount, checked = this.amount
        if (action.countOnly !== undefined && typeof action.countOnly !== 'boolean') throw stale()
        if (action.selection !== undefined || (action.countOnly ? column !== undefined :
          !checked || column !== checked.column || column === columns[1])) throw stale()
        if (this.grouped && this.grouped.column === column && columns.every((c,i) => c === this.grouped!.columns[i])) {
          this.selecting = false
          return this.show()
        }
        if (this.grouped && action.restart !== true) throw stale()
        this.clear()
        this.amount = action.countOnly ? undefined : checked
        const input = {tables,columns,column,tokens:this.amount?.tokens ?? new Map<number,string>()}
        const b = calculateGroups(input,defaults)
        this.grouped = {...input,baseline:b,approved:b}
        return this.show()
      }
      if (action.amount !== undefined || action.countOnly !== undefined) throw stale()
      const chosen = selection(action.selection,tables[1].names.length)
      if (this.goal === 'lookup' ? !chosen : action.selection !== undefined) throw stale()
      if (this.run && columns.every((c,i) => c === this.run!.columns[i])) {
        this.selecting = false
        this.selection = chosen
        return this.show()
      }
      if (this.run && action.restart !== true) throw stale()
      this.clear()
      this.selection = chosen
      const b = baseline(tables, columns, directionFor(this.goal))
      this.run = { tables, columns, ranking: this.ranking, baseline: b, approved: b }
      return this.show()
    }
    const run = this.run
    const group = this.grouped
    if (this.selecting || !(run || group)) throw stale()
    if (action.kind === 'dirty') {
      this.dirty = true
      return { dirty: true }
    }
    if (action.kind === 'simulate') {
      if (!Array.isArray(action.policy?.enabled) || Array.from(action.policy.enabled).some(r => !rules.includes(r)) ||
        new Set(action.policy.enabled).size !== action.policy.enabled.length ||
        !Array.isArray(action.policy.placeholders) || Array.from(action.policy.placeholders).some(v => typeof v !== 'string' || /[\r\n]/.test(v))) throw stale()
      const formatted = action.policy.formatted
      if (formatted !== undefined && (typeof formatted !== 'boolean' || group?.column === undefined)) throw stale()
      this.dirty = false
      this.preview = this.revision
      const policy = { ...(formatted ? {formatted} : {}), enabled:rules.filter(r => action.policy.enabled.includes(r)), placeholders:[...action.policy.placeholders] }
      if (group) this.impact = compareGroups(group.approved,calculateGroups(group,policy))
      else this.draft = propose(run!,policy)
      return this.show()
    }
    if (group) {
      if (action.kind === 'groupPage') {
        return groupPage(group,presentation(this.names(),group.tables,group.columns),this.impact,action.filter,action.offset)
      }
      if (action.kind === 'export' && action.book === (group.column === undefined ? 'counts' : 'totals') && !this.preview) return groupWorkbook(group,this.names())
      if (action.kind === 'apply') {
        if (!this.impact || action.preview !== this.preview) throw stale()
        const next = this.impact.proposed
        assertGroups(group,group.approved)
        assertGroups(group,next)
        const check = compareGroups(group.approved,next)
        if (check.switches.size) throw new InputError({code:'switch'})
        if (check.lost && action.acknowledgeLoss !== true) throw new InputError({code:'loss'})
        this.history.push(group.approved.policy)
        group.approved = next
      } else if (action.kind === 'undo' && this.history.length && !this.preview) {
        group.approved = calculateGroups(group,this.history.pop()!)
      } else if (action.kind !== 'discard') throw stale()
      this.dirty = false
      this.impact = this.preview = undefined
      return this.show()
    }
    if (!run || this.goal === 'totals') throw stale()
    if (action.kind === 'page') {
      const { filter, offset } = action
      if (!Number.isInteger(offset) || offset < 0 || offset % 50 ||
        !(typeof filter === 'number' ? Number.isInteger(filter) && this.last!.summaries[filter] :
          ['all','exact','cleaned','excluded','ambiguous','leftOnly','rightOnly'].includes(filter) ||
          this.draft && ['switches','kept','atRisk','recovered','unresolved'].includes(filter))) throw stale()
      const slice = page(run, this.last!.text, this.draft, this.last!.summaries, filter, offset)
      if (offset && offset >= slice.count) throw stale()
      return slice
    }
    if (action.kind === 'export') {
      if (this.draft || this.preview) throw new InputError({ code: 'stale' })
      if (action.book === 'lookup') {
        if (this.goal !== 'lookup' || !this.selection) throw stale()
        return lookupWorkbook(run,this.names(),this.selection)
      }
      if (action.book !== 'audit' && (action.book !== 'merged' || this.goal === 'audit' || this.goal === 'lookup' || action.format !== this.goal)) {
        throw new InputError({ code: 'output' })
      }
      if (action.book === 'audit' || action.book === 'merged') return workbook(run, this.names(), action, this.goal)
      throw stale()
    }
    if (action.kind === 'groupPage') throw stale()
    if (action.kind === 'apply') this.promote(action.preview, action.acknowledgeLoss === true)
    else if (action.kind === 'undo') {
      requireValid(!this.draft && !this.preview && this.history.length)
      const previous = this.history[this.history.length - 1]
      run.approved = evaluate(run.tables, run.columns, run.baseline, previous)
      this.history.pop()
    } else requireValid(action.kind === 'discard')
    this.dirty = false
    this.draft = this.preview = undefined
    return this.show()
  }

  async handle({ revision, action, state }: RequestData): Promise<Reply> {
    const reply = (data: Reply['data']) => ({ revision, state: this.version, data })
    if (revision !== this.revision + 1) return reply({ failure: { code: 'stale' } })
    this.revision = revision
    if (this.failedCheck) return reply({ failure: { code: 'check' } })
    if (state !== this.version) return reply({ failure: { code: 'stale' } })
    try {
      const data = await this.execute(action)
      if ('view' in data) data.goal = this.goal
      if ('view' in data || 'dirty' in data || 'profile' in data) this.version = revision
      return reply(data)
    } catch (error) {
      if (error instanceof AccountingError) this.failedCheck = true
      const failure = error instanceof InputError ? error.detail :
        { code: action?.kind === 'export' && !this.failedCheck ? 'output' : 'check' }
      return reply({ failure })
    }
  }
}
