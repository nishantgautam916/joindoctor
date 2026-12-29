import { lookupCounts, lookupStatus, lookupValues, selection, type Selection } from '../engine/lookup'
import { requireValid } from '../engine/match'
import { orient, projectMerge, type Entry, type Projection, type Slot } from '../engine/merge'
import { cellText, type Key, type RowId } from '../engine/model'
import { outcomes, visitFindings, type Run } from '../engine/report'
import { basename, explain, factText, findingName, findingReason, observed, matchStatus, usage, policyText,
  possible, presentation, ruleName, sideOf, slots, tabName, type Presentation, type Sources } from '../labels'
import { goals, matchingRules, type Goal } from '../goals'
import type { Download, Sample } from '../protocol'
import { writeSheets, type Field, type Grid, type Sheet } from './output'

const why = ['Why it was not merged', 'What to do next', 'Affected file']
const reference = (text: Presentation, i: Slot) => text.files[i] + ' ' + text.units[i]
const width = (fields: string[]) => fields.map(() => 32)
export const keyText = (key?: Key) => key ? key[0] + ' ' + JSON.stringify(key[1]) : ''

function summary(run: Run, sources: Sources, text: Presentation, output: Projection, download: Download,
  tabs: string[], goal: Exclude<Goal,'totals'>, options?: Selection): Sheet {
  const { tables, columns, baseline, approved } = run
  const audit = download.book === 'audit', all = !audit && download.format !== 'matched'
  const headings = new Set<number>(), sections = new Set<number>()
  const warnings = new Set<number>()
  const grid: Grid = []
  const section = (s: string) => sections.add(grid.push([s]))
  const heading = (...titles: string[]) => headings.add(grid.push(titles))
  grid.push([options ? 'JoinDoctor · Lookup workbook' : audit ? 'JoinDoctor · Audit report' : 'JoinDoctor · Merged workbook',
    sources.every(s => s.sample) ? 'Sample data' : 'Private data'])
  grid.push(['Goal', goals[goal].title])
  grid.push(['Approved pairs', approved.pairs.length])
  for (const i of slots) grid.push(['Outside the merge · ' + text.full[i], output.ledgers[i].filter(e=>e.exception).length])
  grid.push(['Every source row accounted for'])
  grid.push(['Matching rule', matchingRules[approved.direction]])
  for (const i of slots) {
    const entries = output.ledgers[i]
    grid.push(['Distinct rows used · ' + text.full[i], entries.filter(e=>!e.exception).length],
      ['Rows used more than once · ' + text.full[i], entries.filter(e=>e.result.sharedWith).length])
  }
  heading('Sheet', 'What it contains')
  grid.push(['Summary', 'Source files, settings, row counts and original column names.'])
  if (audit) {
    grid.push(['Matched', 'Confirmed pairs in main file order.'])
    for (const i of slots) grid.push([tabs[i], 'Filter Outcome for unmatched rows. Every row from ' + text.full[i] + ' with its comparison and outcome.'])
    grid.push(['Findings', 'Observed problems and possible changes. See Reference code for each finding.'])
  } else if (options) {
    const c = lookupCounts(output,options)
    grid.push(['Lookup result','Every main row in source order, plus selected fields from confirmed partners.'],
      ['Not merged','Every unpaired row with reasons. Only selected lookup fields are shown.'],
      ['Lookup result rows',output.merged.length],['Not merged rows',output.exceptions.length],
      ['Selected lookup positions',options.fields.map(c => c+1).join(', ')],
      ['Text when no ID is found',options.missing],['Missing text scope','Only eligible singletons with no eligible partner. Never replaces a blank returned field.'],
      ['Missing with text',c.withText],['Missing without text',c.withoutText],['Blocked main rows',c.blocked],
      ['Column map scope','Includes original headings for omitted fields.'])
  } else {
    grid.push(['Merged', all ? goals[download.format].role + ' Missing partner fields are blank. Status explains why.'
      : 'Matched rows only. Each filled main row appears once, including rows sharing a lookup.'],
    ['Not merged', 'Every unpaired record from either file, with a reason and a next action.' +
      (all ? ' Retained unpaired records also appear on Merged.' : '')],
    ['Merged rows', output.merged.length], ['Not merged rows', output.exceptions.length])
  }
  grid.push(['Reading the results', 'Shared rows appear in several pairs. Count distinct source records separately. Changes affect comparisons only. Original fields stay intact.'],
    ['Record numbers', 'CSV numbers count logical records. Excel numbers count worksheet rows. Both include the header and any skipped records.'],
    ['Values', 'Source numbers are text. Dates can appear as stored numbers. Formula text is literal.'],
    ['Privacy', 'This workbook contains file names and original data. Save it somewhere private.'])
  warnings.add(grid.length)
  if (audit) grid.push([observed, 'The approved comparison shows this issue. It may still need a decision.'],
    [possible, 'A proposal is a suggestion. Gains and losses cover all rows under that policy.'],
    ['Counting findings', 'Rows and policies can overlap. Do not add finding counts or possible gains.'])
  section('Source files')
  heading('Measure', ...text.full)
  grid.push(['Original basename', ...sources.map(s => basename(s.name))], ['File label', ...text.files])
  if (audit) grid.push(['Source tab', ...tabs])
  grid.push(['Sheet or delimiter', ...tables.map(t => t.sheet ?? ('CSV ' + JSON.stringify(t.delimiter ?? ',')))],
    ['Header record or row', ...tables.map(t => t.header)], ['Matching column', ...text.selected],
    ['Input rows', ...tables.map(t => t.rows.length)])
  for (const [title, snapshot] of [['Baseline', baseline], ['Approved', approved]] as const) {
    section(title + ' result')
    grid.push([title + ' policy', policyText(snapshot.policy)])
    if (title === 'Baseline') grid.push(['Baseline pairs', snapshot.pairs.length])
    heading('Measure', ...text.files)
    const c = outcomes(snapshot)
    const only = [c.leftOnly[0], c.rightOnly[1]]
    const outside = slots.map(i => c.excluded[i] + c.ambiguous[i] + only[i])
    const accounted = slots.map(i => c.exact[i] + c.cleaned[i] + outside[i])
    requireValid(slots.every(i => accounted[i] === tables[i].rows.length))
    grid.push(['Exact rows', ...c.exact], ['Rows matched after changes', ...c.cleaned],
      ['Excluded rows', ...c.excluded], ['Ambiguous rows', ...c.ambiguous], ['No eligible partner', ...only],
      ['Total outside merge', ...outside], ['Accounted rows', ...accounted])
  }
  section('Column map')
  heading('File', 'Position', 'Original heading', 'Matching column?')
  for (const i of slots) tables[i].names.forEach((name, j) =>
    grid.push([text.files[i], j + 1, name, j === columns[i] ? 'Yes' : 'No']))
  return { name: 'Summary', widths: [48, 60, 48, 22], cover: { headings, sections, warnings }, length: grid.length, row: i => grid[i] }
}

export function table(name: string, headers: string[], widths: number[], count: number, make: (i: number) => Field[]): Sheet {
  requireValid(headers.length === widths.length)
  return { name, widths, length: count + 1, row: i => i === 0 ? headers : make(i - 1) }
}

// Check emitted literal blocks against the matching source row, including every empty position.
function checkFields(row: Field[], offset: number, size: number, entry?: Entry) {
  requireValid(!entry || entry.row.cells.length === size)
  for (let i = 0; i < size; i++) requireValid(row[offset + i] === (entry ? cellText(entry.row.cells[i]) : ''))
}

function paired(output: Projection, text: Presentation, download: Download) {
  const all = download.book === 'merged' && download.format !== 'matched'
  const fields = text.headings.flat()
  const [l, r] = text.headings.map(h => h.length)
  const originals = (slot: Slot, e?: Entry) => e ? e.row.cells.map(cellText) : text.headings[slot].map(() => '')
  return table(download.book === 'audit' ? 'Matched' : 'Merged',
    [reference(text, 0), reference(text, 1), all ? 'Status' : 'Match type', ...fields],
    [22, 22, all ? 52 : 32, ...width(fields)], output.merged.length, i => {
      const { main, lookup } = output.merged[i]
      const status = main && lookup ? matchStatus(main.result, text.files) : explain((main ?? lookup)!.exception!, text.files)[0]
      const row = [main?.row.record ?? '', lookup?.row.record ?? '', status, ...originals(0, main), ...originals(1, lookup)]
      requireValid((main ? 'L:' + row[0] === main.row.id && (main.result.sharedWith ? !!lookup : main.result.partner === lookup?.row.id) : all && row[0] === '') &&
        (lookup ? 'R:' + row[1] === lookup.row.id && (lookup.result.sharedWith ? !!main : lookup.result.partner === main?.row.id) : all && row[1] === ''))
      checkFields(row, 3, l, main)
      checkFields(row, 3 + l, r, lookup)
      return row
    })
}

function lookupSheet(output: Projection, text: Presentation, options: Selection) {
  const headers = [...text.headings[0], ...options.fields.map(c => text.headings[1][c])]
  return table('Lookup result',[reference(text,0),reference(text,1),'Status','Missing text used',...headers],
    [22,22,52,22,...width(headers)],output.merged.length,i => {
      const item = output.merged[i], main = item.main!, lookup = item.lookup
      const used = lookupStatus(item,options) === 'withText'
      const status = lookup ? matchStatus(main.result,text.files) : explain(main.exception!,text.files)[0]
      const row = [main.row.record,lookup?.row.record ?? '',status,used ? 'Yes' : 'No',
        ...main.row.cells.map(cellText),...lookupValues(options,lookup,used)]
      requireValid(row[0] === output.ledgers[0][i].row.record && (lookup ? 'R:'+row[1] === main.result.partner : row[1] === ''))
      checkFields(row,4,text.headings[0].length,main)
      options.fields.forEach((c,j) => requireValid(row[4+text.headings[0].length+j] ===
        (lookup ? cellText(lookup.row.cells[c]) : main.exception?.reason === 'miss' ? options.missing : '')))
      return row
    })
}

function exceptions(output: Projection, text: Presentation, options?: Selection) {
  const fields = options ? [...text.headings[0], ...options.fields.map(c => text.headings[1][c])] : text.headings.flat()
  return table('Not merged', ['Source file', 'Source record or row', 'Matching column', 'Original ID', ...why, ...fields],
    [40, 22, 40, 32, 52, 56, 40, ...width(fields)], output.exceptions.length, i => {
      const e = output.exceptions[i], slot = e.slot
      const row = [text.full[slot], e.row.record, text.selected[slot], cellText(e.result.projection.original),
        ...explain(e.exception!, text.files), ...slots.flatMap(j =>
          j && options ? lookupValues(options,slot ? e : undefined) : j === slot ? e.row.cells.map(cellText) : text.headings[j].map(() => ''))]
      requireValid(row[0] === text.full[slot] && row[1] === e.row.record && !e.result.partner)
      checkFields(row, 7, text.headings[0].length, slot === 0 ? e : undefined)
      if (options) options.fields.forEach((c,j) => requireValid(row[7+text.headings[0].length+j] === (slot ? cellText(e.row.cells[c]) : '')))
      else checkFields(row, 7 + text.headings[0].length, text.headings[1].length, slot === 1 ? e : undefined)
      return row
    })
}

function ledger(entries: Entry[], slot: Slot, name: string, text: Presentation, notes: Map<RowId, string>) {
  const headings = text.headings[slot]
  return table(name, [reference(text, slot), 'Original type', 'Original ID', 'Stored value', 'Displayed value', 'Format',
    'Approved comparison ID', 'Changes made', 'Outcome', 'Partner in ' + text.files[1 - slot], ...why, 'Evidence', ...headings],
  [22, 18, 32, 32, 32, 26, 36, 54, 36, 26, 52, 56, 40, 60, ...width(headings)], entries.length, i => {
    const e = entries[i], { projection: p, partner } = e.result
    const c = p.original
    const trace = p.steps.map(s => ruleName(s.rule) + ' ' + keyText(s.before) + ' → ' + keyText(s.after)).join('\n')
    const row = [e.row.record, c.formula === undefined ? c.kind : 'formula', cellText(c), String(c.value ?? ''),
      c.display ?? '', c.format ?? '', p.excluded ? '' : keyText(p.key), trace, matchStatus(e.result, text.files),
      partner ? Number(partner.slice(2)) : usage(e.result), ...(e.exception ? explain(e.exception, text.files) : ['', '', '']),
      notes.get(e.row.id) ?? '', ...e.row.cells.map(cellText)]
    requireValid(row[0] === e.row.record && (partner ? (slot ? 'L:' : 'R:') + row[9] === partner : row[9] === usage(e.result)))
    checkFields(row, 14, headings.length, e)
    return row
  })
}

function findings(run: Run, text: Presentation, notes: Map<RowId, string>) {
  const grid: Grid = []
  visitFindings(run, ({ finding, proposal, totals }) => {
    const { code, rows, reason, action, affected, distinct, avoided } = finding
    const title = findingName(code, text.files)
    if (!proposal) for (const [id, fact] of finding.notes) {
      if (fact) notes.set(id, [notes.get(id), title + ' (' + code + ') · ' + factText(fact, text)].filter(Boolean).join('\n'))
    }
    const status = proposal ? possible : observed
    for (let i = 0; i < rows.length; i += 2000) {
      // At most 2,000 references of at most seven digits plus separators.
      const refs: string[][] = [[], []]
      for (const id of rows.slice(i, i + 2000)) refs[sideOf(id)].push(id.slice(2))
      const first = [title, status, findingReason(reason, text), action, ...affected, ...distinct,
        avoided ?? '', policyText(proposal ?? run.approved.policy), totals?.pairCounts.recovered ?? '', totals?.pairCounts.atRisk ?? '']
      grid.push([...(i ? [title + ' (continued)', status, ...Array(10).fill('')] : first),
        ...refs.map(ids => ids.join(', ')), code])
    }
  })
  return table('Findings', ['Finding', 'Status', 'Why it matters', 'What to do next',
    ...text.files.map(f => f + ' rows'), ...text.files.map(f => f + ' distinct original IDs'),
    'Avoided exact pairs', 'Rules and placeholders', 'Recovered pairs across all rows', 'At-risk pairs across all rows',
    ...slots.map(i => reference(text, i) + 's'), 'Reference code'],
  [40, 36, 60, 54, 18, 18, 20, 20, 16, 60, 18, 18, 40, 40, 16], grid.length, i => grid[i])
}

export function sample(run: Run, text: Presentation, goal: Exclude<Goal,'totals'>, options?: Selection): Sample {
  const output = projectMerge(run, goal === 'lookup' ? 'allMain' : goal)
  const sheet = goal === 'lookup' ? lookupSheet(output,text,options!) : goal === 'audit' ? exceptions(output, text) : paired(output, text, { book: 'merged', format: goal })
  return { lookup: options && { ...options, ...lookupCounts(output,options) }, title: goal === 'audit' ? 'Rows without a partner' : sheet.name, count: sheet.length - 1,
    headers: sheet.row(0).map(String), rows: Array.from({length: Math.min(5, sheet.length - 1)}, (_,i) => sheet.row(i+1).map(String)) }
}

export function lookupWorkbook(run: Run, sources: Sources, value: Selection) {
  const options = selection(value, run.tables[1].names.length)
  requireValid(options)
  run = orient(run,'allMain')
  const output = projectMerge(run,'allMain')
  const text = presentation(sources,run.tables,run.columns)
  return writeSheets([summary(run,sources,text,output,{book:'merged',format:'allMain'},[],'lookup',options),
    lookupSheet(output,text,options),exceptions(output,text,options)])
}

export function workbook(run: Run, sources: Sources, download: Download,
  goal: Exclude<Goal,'totals'> = download.book === 'audit' ? 'audit' : download.format): Uint8Array {
  if (download.book === 'merged') run = orient(run,download.format)
  const output = projectMerge(run,download.book === 'audit' ? 'audit' : download.format)
  const text = presentation(sources, run.tables, run.columns)
  const tabs = slots.map(i => tabName(sources[i], i))
  const sheets = [summary(run, sources, text, output, download, tabs, goal), paired(output, text, download)]
  if (download.book === 'merged') sheets.push(exceptions(output, text))
  else {
    const notes = new Map<RowId, string>()
    const evidence = findings(run, text, notes)
    sheets.push(...slots.map(i => ledger(output.ledgers[i], i, tabs[i], text, notes)), evidence)
  }
  return writeSheets(sheets)
}
