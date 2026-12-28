import { diagnose, newRepeat } from './engine/detectors'
import { classifier } from './engine/merge'
import { factText, findingReason, type Presentation } from './labels'
import { members } from './engine/match'
import type { Finding, Impact, ResultRow, RowId, Snapshot } from './engine/model'
import { changes, outcomes, propose, visitFindings } from './engine/report'
import type { Run } from './engine/report'
import type { Detail, Filter, Report, Slice, Summary } from './protocol'

function byId(snapshot: Snapshot): Map<RowId, ResultRow> {
  return new Map(snapshot.rows.map(r => [r.projection.id, r]))
}

function reader(run: Run, text: Presentation) {
  const inputs = new Map(run.tables.flatMap(t => t.rows.map(r => [r.id, r] as const)))
  const current = byId(run.approved)
  const old = members(run.approved.groups)
  return (impact?: Impact, finding?: Finding) => {
    const classify = classifier(impact?.proposed ?? run.approved)
    const next = impact ? byId(impact.proposed) : current
    const index = impact ? members(impact.proposed.groups) : old
    return (id: RowId): Detail => {
      const row = inputs.get(id)!, a = current.get(id)!, p = next.get(id)!
      const g = index.get(id)
      const group = g && (g.left.length > 1 || g.right.length > 1) && !finding?.notes.get(id)
        ? factText({ counts: [g.left.length, g.right.length], fresh: [newRepeat(g.left, old), newRepeat(g.right, old)],
          agreement: ['', ''], collapsed: [] }, text) : undefined
      return { row, current: a, proposed: impact && p, change: impact?.changes.get(id),
        exception: classify(id), note: factText(finding?.notes.get(id), text), group, newExclusion: !!p.projection.excluded && !a.projection.excluded }
    }
  }
}

export function page(run: Run, text: Presentation, draft: Impact | undefined, summaries: Summary[], filter: Filter, offset: number): Slice {
  let impact = draft, finding: Finding | undefined
  let ids: readonly RowId[]
  if (typeof filter === 'number') {
    const summary = summaries[filter]
    if (!impact && summary.proposal) impact = propose(run, summary.proposal)
    const context = { ...run, impact: impact ?? propose(run, run.approved.policy) }
    finding = diagnose(context).find(f => f.code === summary.code)!
    ids = finding.rows
  } else if (filter === 'switches') ids = draft!.switches
  else if (draft && ['kept', 'atRisk', 'recovered', 'unresolved'].includes(filter)) {
    ids = [...draft.changes].filter(([, value]) => value === filter).map(([id]) => id)
  } else {
    ids = (draft?.proposed ?? run.approved).rows.filter(r => r.outcome === filter).map(r => r.projection.id)
  }
  const get = reader(run, text)(impact, finding)
  return { filter, offset, count: ids.length, rows: ids.slice(offset, offset + 50).map(get) }
}

function risks(run: Run, impact: Impact) {
  const prior = members(run.approved.groups)
  let newExclusions = 0, newRepeats = 0, collisions = 0
  for (const r of impact.proposed.rows) if (r.projection.excluded && prior.has(r.projection.id)) newExclusions++
  for (const g of impact.proposed.groups) {
    if (newRepeat(g.left, prior) || newRepeat(g.right, prior)) newRepeats++
    if (g.collision) collisions++
  }
  return { newExclusions, newRepeats, collisions }
}

export function report(run: Run, text: Presentation, canUndo: boolean, draft?: Impact, preview?: number): Report {
  const summaries: Summary[] = []
  const read = reader(run, text)
  visitFindings(run, ({ finding: f, proposal, totals }, impact) => {
    const examples = f.rows.slice(0, 5).map(read(proposal ? impact : undefined, f))
    summaries.push({ code: f.code, reason: findingReason(f.reason, text), action: f.action, affected: f.affected,
      distinct: f.distinct, avoided: f.avoided, examples, proposal, totals })
  }, draft)
  const result: Report = { text, columns: run.columns, approved: run.approved.policy, canUndo, preview,
    baseline: outcomes(run.baseline), current: outcomes(run.approved), switches: draft?.switches.length ?? 0, summaries }
  if (draft) {
    const totals = changes(draft)
    const filter = totals.atRisk[0] ? 'atRisk' : totals.recovered[0] ? 'recovered'
      : totals.unresolved.some(Boolean) ? 'unresolved' : 'kept'
    return { ...result, draft: draft.proposed.policy, proposed: outcomes(draft.proposed), changes: totals,
      risks: risks(run, draft), initial: page(run, text, draft, summaries, filter, 0) }
  }
  return result
}
