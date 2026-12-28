import { type GroupRun, type GroupImpact, type RecordResult } from './engine/groups'
import { describe, groupSheets, metrics } from './io/groupExport'
import { keyText } from './io/export'
import { cellText, type Change } from './engine/model'
import { reference, ruleName, type Presentation } from './labels'
import { InputError } from './io/types'

export type GroupFilter = 'all' | 'groups' | 'amounts' | 'repeated' | 'outside' | 'switches' | Change
export type GroupPage = { groupFilter: GroupFilter, count:number, offset:number, headers:string[], rows:string[][] }
export type GroupReport = ReturnType<typeof groupReport>

export function groupPage(run: GroupRun,t: Presentation,draft: GroupImpact | undefined,filter: GroupFilter,offset:number): GroupPage {
  const snapshot = draft?.proposed ?? run.approved
  const stale = () => new InputError({code:'stale'})
  if (!Number.isInteger(offset) || offset<0 || offset%50) throw stale()
  if (filter === 'groups' || filter === 'amounts' && run.column !== undefined) {
    const sheet = groupSheets(run,t,snapshot)[filter === 'groups' ? 1 : 2]
    const count = sheet.length-1
    if (offset && offset >= count) throw stale()
    return {groupFilter:filter,count,offset,headers:sheet.row(0).map(String),
      rows:Array.from({length:Math.min(count-offset,50)},(_,i)=>sheet.row(i+offset+1).map(String))}
  }
  if (!['all','repeated','outside'].includes(filter) && !(draft &&
    ['atRisk','recovered','unresolved','kept','switches'].includes(filter))) throw stale()
  const rows: string[][] = []
  let count = 0
  const destination = (r:RecordResult) => {
    const s = r.shared
    if (!s) return '—'
    return reference(s.group.left[0],t) + ' · ' + s.group.left.length + ' main / ' + s.group.right.length +
      ' lookup · ' + s.status + (run.column === undefined ? '' : ' · '+(s.total ?? '—')) + (r.disposition ? ' · ' + r.disposition : '')
  }
  for (const [slot,records] of snapshot.rows.entries()) for (const [i,r] of records.entries()) {
    const id = r.row.id, old = run.approved.rows[slot][i]
    if (!(filter === 'all' || (filter === 'repeated' && r.repeated) || (filter === 'outside' && !r.shared) ||
      (filter === 'switches' && draft?.switches.has(id)) || draft?.changes.get(id) === filter)) continue
    if (count++ < offset || rows.length === 50) continue
    const p = r.projection
    rows.push([reference(id,t),cellText(p.original),destination(old),...(draft ? [destination(r),draft.changes.get(id)!] : []),
      p.excluded ? 'Excluded' : keyText(p.key),describe(r,t).filter(Boolean).join(' · '),
      p.steps.map(s=>ruleName(s.rule)+' '+keyText(s.before)+' → '+keyText(s.after)).join('\n'),
      r.row.cells.map(cellText).join(' · ')])
  }
  if (offset && offset >= count) throw stale()
  return {groupFilter:filter,count,offset,rows,headers:['Source','Original ID','Approved group',...(draft ? ['Proposed group','Change'] : []),
    'Comparison ID','Outcome and reason','Comparison steps','Original fields']}
}

export function groupReport(run:GroupRun,text:Presentation,canUndo:boolean,draft?:GroupImpact,preview?:number) {
  const snapshot = draft?.proposed ?? run.approved
  const sheet = groupSheets(run,text,snapshot)[0]
  const changes = draft && { counts:draft.counts, lost:draft.lost, switches:draft.switches.size,
    gainedRows:draft.gainedRows,lostRows:draft.lostRows }
  const filter = changes?.counts.atRisk.some(Boolean) ? 'atRisk' : changes?.counts.recovered.some(Boolean) ? 'recovered' :
    changes?.counts.unresolved.some(Boolean) ? 'unresolved' : 'kept'
  return {text,canUndo,columns:run.columns,column:run.column,approved:run.approved.policy,draft:draft?.proposed.policy,preview,
    baseline:metrics(run.baseline),current:metrics(run.approved),shown:metrics(snapshot),changes,
    initial:draft && groupPage(run,text,draft,filter,0), headers:sheet.row(0).map(String),
    rows:Array.from({length:Math.min(5,sheet.length-1)},(_,i)=>sheet.row(i+1).map(String))}
}
