import { assertGroups, type GroupRun, type GroupSnapshot, type RecordResult, type Shared } from '../engine/groups'
import { requireValid } from '../engine/match'
import { cellText, type Cell } from '../engine/model'
import { basename, explain, policyText, presentation, slots, type Presentation, type Sources } from '../labels'
import { keyText, table } from './export'
import { writeSheets, type Grid, type Sheet } from './output'

export const repeatedWarning = 'Shared total · do not add these rows together. Use By ID once per shared ID.'
const partialHeader = 'Partial total (excludes N unreadable rows)'
const unreadable = 'Unreadable rows (N)'
export const heldWarning = 'Total withheld leaves Total blank. The separate partial includes only readable amounts. N counts invalid rows, excluding blanks. No partial is shown without a valid amount or when the sum exceeds supported precision.'
export const amountGuide = 'Stored numbers count. For example, 25% stored as 0.25 adds 0.25. Use one unit, up to six decimal places and 15 digits. Blank amounts are skipped. Invalid amounts withhold the whole total.'
const type = (c:Cell) => c.formula === undefined ? c.kind : 'formula'
const approved = (r: RecordResult) => r.projection.excluded ? '' : keyText(r.projection.key)

function guidance(s: Shared) {
  if (s.invalid && s.held && s.partial === undefined)
    return ['Invalid amount and partial outside supported precision','Check invalid rows and rescale the amounts at source']
  if (s.invalid) return ['Invalid amount in group', 'Inspect Lookup rows and correct unreadable amounts at source']
  if (s.held) return ['Total outside supported precision','Split or rescale the amounts at source']
  if (s.blanks) return [s.blanks + ' blank amounts','Check missing amounts in Lookup rows']
  return ['','']
}

export function describe(r: RecordResult, t: Presentation, preview = false) {
  const lookup = r.row.id[0] === 'R'
  if (r.exception) return [r.bucket === 'collision' ? 'Blocked by collision' : 'Excluded',...explain(r.exception,t.files,preview)]
  const s = r.shared
  if (!s) return [lookup ? 'No matching main row' : 'No matching rows',
    'No eligible ID in ' + t.files[lookup ? 0 : 1], 'Check the ID columns and filters', t.files[lookup ? 0 : 1]]
  if (s.status === 'Counted') return [!lookup && s.group.left.length>1 ?
    'Counted · Shared count · do not add these rows together' : 'Counted','','',t.files[1]]
  const [reason,action] = guidance(s)
  if (lookup) return [r.disposition!, r.amount?.kind === 'invalid' ? r.amount.reason :
    r.disposition === 'Blank amount' ? 'No amount supplied' : r.disposition === 'Added' ? '' : reason,
    r.disposition === 'Added' ? '' : action, t.files[1]]
  return [s.status + (s.group.left.length > 1 ? ' · Shared total · do not add these rows together' : ''),reason,action,t.files[1]]
}

export function groupSheets(run: GroupRun, t: Presentation, snapshot = run.approved) {
  const [main,lookup] = snapshot.rows
  const preview = snapshot !== run.approved
  const idTitle = preview ? 'Proposed ID' : 'Approved ID'
  const groupRef = 'Group · ' + t.files[0] + ' ' + t.units[0]
  const id = (slot: number) => t.files[slot] + ' ' + t.units[slot]
  const source = (r: RecordResult) => cellText(r.projection.original)
  const record = (r: RecordResult, slot: number, i: number) => {
    requireValid(r.row === run.tables[slot].rows[i] && r.row.id === (slot ? 'R:' : 'L:') + r.row.record)
    return r.row.record
  }
  const count = run.column === undefined
  // Omit sum-only fields in both headers and rows before width and budget checks.
  const numeric = <T>(...fields:T[]) => count ? [] : fields
  const mainResult = table('Main result',[id(0),'Original ID',idTitle,groupRef,'Status','Reason','Action',
    'Main copies in group',...numeric('Total'),'Rows matched',...numeric('Rows added',partialHeader,unreadable),...t.headings[0]],
    [22,32,32,22,52,52,52,20,...numeric(24),18,...numeric(18,33,20),...t.headings[0].map(()=>32)], main.length,i => {
      const r = main[i], s = r.shared
      const zero = r.bucket === 'alone' ? 0 : ''
      const [status,why,action,affected] = describe(r,t,preview)
      const reason = r.bucket === 'collision' ? why+' Affected file · '+affected : why
      const row = [record(r,0,i),source(r),approved(r),s?.ref ?? '',status,reason,action,
        s?.group.left.length ?? '',...numeric(s?.total ?? zero),s?.group.right.length ?? zero,...numeric<number|string>(s?.added ?? zero,s?.partial ?? '',s?.invalid ?? zero),...r.row.cells.map(cellText)]
      if (count) requireValid(row[3] === (s?.ref ?? '') && row[8] === (s?.group.right.length ?? zero) &&
        r.row.cells.every((c,j) => row[9+j] === cellText(c)))
      else requireValid(row[3] === (s?.ref ?? '') && row[8] === (s?.total ?? zero) && row[9] === (s?.group.right.length ?? zero) &&
        row[10] === (s?.added ?? zero) && row[11] === (s?.partial ?? '') && row[12] === (s?.invalid ?? zero) &&
        r.row.cells.every((c,j) => row[13+j] === cellText(c)))
      return row
    })
  const byId = table('By ID',[groupRef,idTitle,'Original ID · '+t.files[0],'Original ID · '+t.files[1],
    'Main copies','Rows matched',...numeric('Rows added','Blank amounts','Invalid amounts','Held rows','Total',partialHeader,unreadable),'Status','Action'],
    [22,32,32,32,16,18,...numeric(18,18,18,16,24,33,20),48,56],snapshot.groups.length,i => {
      const s = snapshot.groups[i], g = s.group
      const first = main[s.ref-run.tables[0].header-1]
      const other = lookup[Number(g.right[0].slice(2))-run.tables[1].header-1]
      requireValid(first?.shared === s && other?.shared === s && first.row.id === g.left[0] && other.row.id === g.right[0])
      const [reason,action] = guidance(s)
      return [s.ref,keyText(g.key),source(first),source(other),g.left.length,g.right.length,...numeric<number|string>(s.added,s.blanks,s.invalid,s.held,s.total ?? '',s.partial ?? '',s.invalid),s.status + (reason ? ' · '+reason : ''),action]
    })
  const ledger = table('Lookup rows',[id(1),'Original ID','Original type',idTitle,groupRef,...numeric('Original amount','Amount type','Accepted decimal'),'Disposition','Reason','Action','Affected file'],
    [22,32,18,32,22,...numeric(32,18,24),32,52,56,40],lookup.length,i => {
      const r = lookup[i]
      if (run.column === undefined) return [record(r,1,i),source(r),type(r.projection.original),approved(r),r.shared?.ref ?? '',...describe(r,t,preview)]
      const c = r.row.cells[run.column], a = r.amount!
      const original = c.kind === 'number' && c.formula === undefined ? run.tokens.get(r.row.record) ?? cellText(c) : cellText(c)
      const row = [record(r,1,i),source(r),type(r.projection.original),approved(r),r.shared?.ref ?? '',original,type(c),
        a.kind === 'number' ? a.decimal : '',...describe(r,t,preview)]
      requireValid(!r.shared || row[8] === r.disposition && row[4] === r.shared.ref)
      return row
    })
  if (!count) {
    mainResult.partialColumn = 11
    byId.partialColumn = 11
  }
  return [mainResult,byId,ledger]
}

export function metrics(s: GroupSnapshot) {
  return { shared:s.groups.length, counts:s.counts, dispositions:s.dispositions,
    repeated:s.rows[0].filter(r => r.shared && r.repeated).length,
    withheld:s.groups.filter(g => g.status === 'Total withheld').length,
    partials:s.groups.filter(g=>g.partial !== undefined).length,
    usable:s.groups.filter(g => g.total !== undefined).length }
}

function cover(run: GroupRun, sources: Sources, t: Presentation): Sheet {
  const { tables, approved } = run
  const c = metrics(approved)
  const count = run.column === undefined
  const grid: Grid = [[count ? 'JoinDoctor · Count rows only' : 'JoinDoctor · Add up values per ID',sources.every(x => x.sample) ? 'Sample data' : 'Private data'],
    ['Shared IDs',c.shared],['Repeated main rows',c.repeated],['Use By ID',count ? 'Shared count · do not add these rows together. Use By ID once per shared ID.' : repeatedWarning]]
  if (!count) grid.push(['Withheld groups',c.withheld],['Partial totals',c.partials],['Blank amounts',c.dispositions['Blank amount']])
  const warnings = new Set<number>([4]), losses = new Set<number>()
  if (c.withheld) losses.add(grid.push(['Check totals',heldWarning]))
  grid.push(['Every source row accounted for'])
  const headings = new Set<number>(), sections = new Set<number>()
  const heading = (...row: string[]) => headings.add(grid.push(row))
  heading('Sheet','What it contains')
  grid.push(['Summary','Sources, approved policies and all original headings including omitted fields.'],
    ['Main result','One row per main record. Group refers to the first main source record on By ID.'],
    ['By ID',count ? 'Use Rows matched to count each shared lookup record once.' : 'Each shared ID once, including withheld groups. Use Total for complete amounts. Never add partials to Total.'],
    ['Lookup rows','Every lookup row once. Filter Disposition to inspect each contribution.'],
    ['Zeros and blanks',count ? 'No matching rows means zero. Excluded IDs and collisions stay blank.' : 'No matching rows means zero. Excluded and blocked IDs have blank results. A shared group can have no usable amounts.'],
    ['References','CSV logical records or Excel worksheet rows including headers and preamble.'],
    ['Original fields','Literal text, including formulas and numbers. Dates may appear as stored numbers.'],
    ['Privacy','This workbook contains file names and original data. Save it somewhere private.'])
  if (run.column !== undefined) grid.push(['Amount column',t.headings[1][run.column]],['Sum and count',amountGuide])
  heading('Measure',...t.full)
  grid.push(['Original basename',...sources.map(s=>basename(s.name))],['File label',...t.files],
    ['Sheet or delimiter',...tables.map(t=>t.sheet ?? 'CSV '+JSON.stringify(t.delimiter ?? ','))],
    ['Header record or row',...tables.map(t=>t.header)],['Matching column',...t.selected],
    ['Input rows',...tables.map(t=>t.rows.length)])
  for (const [name,s] of [['Baseline',run.baseline],['Approved',approved]] as const) {
    sections.add(grid.push([name+' result']))
    grid.push([name+' policy',policyText(s.policy)],[name+' shared IDs',s.groups.length])
    const buckets = {excluded:'Excluded IDs',collision:'Blocked by collision',alone:'No eligible counterpart',shared:'Shared rows'}
    for (const key of ['excluded','collision','alone','shared'] as const) grid.push([buckets[key],...s.counts.map(c=>c[key])])
    grid.push(['Accounted rows',...s.counts.map(c=>c.shared+c.alone+c.excluded+c.collision)])
    for (const [label,n] of Object.entries(s.dispositions)) if ((label === 'Counted') === count) grid.push([label,'',n])
  }
  heading('File','Position','Original heading','Field role')
  for (const slot of slots) tables[slot].names.forEach((name,j) => grid.push([t.files[slot],j+1,name,
    run.columns[slot] === j ? 'Matching ID' : !slot ? 'Main field' : run.column === j ? 'Amount' : 'Omitted']))
  return {name:'Summary',widths:[48,60,48,26],length:grid.length,cover:{headings,sections,warnings,losses},row:i=>grid[i]}
}

export function groupWorkbook(run: GroupRun, sources: Sources) {
  assertGroups(run,run.baseline)
  assertGroups(run,run.approved)
  const t = presentation(sources,run.tables,run.columns)
  return writeSheets([cover(run,sources,t),...groupSheets(run,t)])
}
