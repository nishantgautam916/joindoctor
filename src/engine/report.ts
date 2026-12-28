import type { Change, Context, Finding, Impact, Outcome, Policy, RowId, Snapshot } from './model'
import { diagnose, probes } from './detectors'
import { simulate } from './simulate'

export type Counts = Record<Outcome, [number, number]> & { pairs: number }
export type Changes = Record<Change, [number, number]> & { pairCounts: Record<Change,number> }
export type Run = Omit<Context, 'impact'>
export type Evidence = { finding: Finding, proposal?: Policy, totals?: Changes }

export function outcomes(snapshot: Snapshot): Counts {
  const counts: Counts = { pairs: snapshot.pairs.length, exact: [0, 0], cleaned: [0, 0], excluded: [0, 0], ambiguous: [0, 0],
    leftOnly: [0, 0], rightOnly: [0, 0] }
  for (const r of snapshot.rows) counts[r.outcome][r.projection.id[0] === 'L' ? 0 : 1]++
  return counts
}

export function changes(impact: Impact): Changes {
  const totals: Changes = { pairCounts: {kept:0,atRisk:0,recovered:0,unresolved:0}, kept: [0, 0], atRisk: [0, 0], recovered: [0, 0], unresolved: [0, 0] }
  for (const [id, label] of impact.changes) totals[label][id[0] === 'L' ? 0 : 1]++
  for (const [id] of impact.proposed.pairs) {
    const label = impact.changes.get(id)!
    if (label === 'kept' || label === 'recovered') totals.pairCounts[label]++
  }
  totals.pairCounts.atRisk = impact.lostPairs
  return totals
}

export function propose(run: Run, policy: Policy): Impact {
  return simulate(run.tables, run.columns, run.baseline, run.approved, policy)
}

// Consume one simulation at a time. Only summaries and the approved run survive.
export function visitFindings(run: Run, visit: (e: Evidence, impact: Impact) => void, draft?: Impact): void {
  const current = draft ?? propose(run, run.approved.policy)
  const known = new Map<string, Set<RowId>>()
  const record = (finding: Finding) => {
    let ids = known.get(finding.code)
    if (!ids) known.set(finding.code, ids = new Set())
    for (const id of finding.rows) ids.add(id)
  }
  for (const finding of diagnose({ ...run, impact: current })) {
    record(finding)
    visit({ finding, proposal: draft?.proposed.policy, totals: draft && changes(draft) }, current)
  }
  if (draft) return
  for (const proposal of probes(run.approved.policy)) {
    const impact = propose(run, proposal)
    const totals = changes(impact)
    for (const finding of diagnose({ ...run, impact })) {
      const previous = known.get(finding.code)
      if (previous && finding.rows.every(id => previous.has(id))) continue
      record(finding)
      visit({ finding, proposal, totals }, impact)
    }
  }
}
