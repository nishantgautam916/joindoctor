import { readFileSync, existsSync } from 'node:fs'
import * as XLSX from 'xlsx'
import { expect, test } from 'vitest'
import { diagnose } from '../src/engine/detectors'
import { baseline } from '../src/engine/match'
import { defaults } from '../src/engine/model'
import type { Rule, Side, Tables } from '../src/engine/model'
import { simulate } from '../src/engine/simulate'
import { suggest } from '../src/engine/suggest'
import { files, reason } from './fixtures/reasons'
import Papa from 'papaparse'
import { workbook, rowsOf, measure, ledgers } from './fixtures/workbooks'
import { readTable } from '../src/io/read'
import expected from './fixtures/golden/expected.json'

const folder = 'tests/fixtures/golden/'
const columns = [0, 0] as const
const outcomes: Record<string, string> = {
  X: 'exact', C: 'cleaned', E: 'excluded', A: 'ambiguous'
}

async function load(name: string, side: Side) {
  const path = folder + name + '-' + side
  const format = existsSync(path + '.xlsx') ? 'xlsx' : 'csv'
  const bytes = new Uint8Array(readFileSync(path + '.' + format)).buffer
  const delimiter = name === 'orders' ? (side === 'L' ? ';' : '\t') : ','
  const result = await readTable(bytes, format, side, { header: 1, sheet: 'Data', delimiter })
  if (!result.ok) throw new Error(result.error.code)
  // Read the original field blocks independently of the app's cell projection.
  const grid = format === 'csv'
    ? Papa.parse<string[]>(new TextDecoder().decode(bytes), { delimiter }).data
    : rowsOf(XLSX.read(bytes).Sheets.Data)
  if (format === 'csv' && grid.at(-1)?.length === 1 && grid.at(-1)?.[0] === '') grid.pop()
  const originals = grid.map(row => grid[0].map((_, i) => String(row[i] ?? '').replaceAll('\r\n', '\n')))
  return { table: result.data, originals }
}

function check(name: string, tables: Tables, reverse: boolean, originals: string[][][]) {
  const original = expected[name as keyof typeof expected]
  const share = (name === 'J10' && !reverse) || (name === 'J04' && reverse)
  const inventory = name === 'inventory' && !reverse
  const item = {...original,...(share ? {left:reverse?'X':'XX',right:reverse?'XX':'X',exceptions:':',
    pairs:reverse?'2:2 2:3':'2:2 3:2'} : inventory ? {left:'CXCXX',right:'CCXXR',exceptions:':m',pairs:'2:3 3:4 4:2 5:5 6:5'} : {})}
  const base = baseline(tables, columns)
  const ranking = suggest(tables)
  const enabled = item.enabled as Rule[]
  const impact = simulate(tables, columns, base, base, { ...defaults, enabled })
  const approved = impact.proposed
  const pairs = item.pairs.split(' ').filter(Boolean).map(pair => {
    const [l, r] = pair.split(':')
    return reverse ? ['L:' + r, 'R:' + l] : ['L:' + l, 'R:' + r]
  })
  expect([...approved.pairs].sort()).toEqual(pairs.sort())
  const codes = reverse ? [item.right, item.left] : [item.left, item.right]
  const rows = codes.flatMap((code, i) => [...code].map((letter, j) => {
    const id = (i ? 'R:' : 'L:') + (j + 2)
    const links = pairs.filter(pair => pair[i] === id)
    const partner = links.length > 1 ? 'Used by 2 rows · see Matched in the audit' : links[0]?.[1-i]
    return [id, outcomes[letter] ?? (i ? 'rightOnly' : 'leftOnly'), partner ?? '']
  }))
  expect(approved.rows.map(r => [r.projection.id, r.outcome, r.sharedWith ? 'Used by '+r.sharedWith.length+' rows · see Matched in the audit' : r.partner ?? ''])).toEqual(rows)

  const run = { tables, columns, ranking, baseline: base, approved }
  const findings = diagnose({ ...run, approved: base, impact })
  if ('ids' in item) {
    const code = reverse ? ({ J04: 'J10', J10: 'J04' } as Record<string, string>)[name] ?? name : name
    const finding = findings.find(f => f.code === code)!
    const groups = item.ids.split(':')
    if (reverse) groups.reverse()
    const ids = groups.flatMap((group, i) => group.split(',').filter(Boolean).map(n => (i ? 'R:' : 'L:') + n))
    expect(finding.rows).toEqual(ids)
    expect(finding.affected).toEqual(groups.map(group => group.split(',').filter(Boolean).length))
    expect(finding.distinct).toEqual(reverse ? [...item.distinct].reverse() : item.distinct)
    expect(finding.reason).toBeTruthy()
    expect(finding.action).toBeTruthy()
    if (enabled.includes(code as Rule)) {
      const changed = approved.rows.flatMap(r => r.projection.steps)
      expect(changed.map(step => step.rule)).toEqual([code])
      const result: Record<string, string> = { J02: 'A7', J03: '42', J07: '123', J09: 'ä7', J11: 'A 7', J12: 'A7' }
      expect(changed[0].after).toEqual(['text', result[code]])
    }
  }

  const book = XLSX.read(workbook(run), { type: 'array' })
  expect(book.SheetNames).toEqual(['Summary', 'Matched', 'Main · main.csv', 'Lookup · lookup.csv', 'Findings'])
  const { Summary, Matched, Findings } = book.Sheets
  const { main: Left, lookup: Right } = ledgers(book.Sheets)
  const policy = String(measure(Summary, 'Approved policy')[0])
  expect(policy.match(/J\d\d/g) ?? []).toEqual(enabled)
  expect(policy).toContain('["missing","n/a","-","0","null","#n/a"]')
  expect(measure(Summary, 'Approved pairs')[0]).toBe(pairs.length)
  expect(measure(Summary, 'Accounted rows').slice(0, 2)).toEqual(codes.map(c => c.length))
  const data = (sheet: XLSX.WorkSheet) => rowsOf(sheet).slice(1)
  const labels: Record<string, string> = { exact: 'Exact match', cleaned: 'Matched after approved changes',
    excluded: 'Excluded', ambiguous: 'Needs review', leftOnly: 'No match in lookup.csv (lookup file)',
    rightOnly: 'No match in main.csv (main file)' }
  const statusOf = (id:string, status:string) => labels[status] + (share || inventory && ['L:5','L:6','R:5'].includes(id) ? ' · Shared lookup row' : '')
  const expectedPairs = rows.filter(r => r[0].startsWith('L:') && r[2]).map(r => [Number(r[0].slice(2)), Number(r[2].slice(2))])
  expect(data(Matched).map(row => row.slice(0, 2))).toEqual(expectedPairs)
  expect([...data(Left), ...data(Right)].map(row => [row[0], row[8], row[9]])).toEqual(rows.map(([id, status, partner]) =>
    [Number(id.slice(2)), statusOf(id,status), partner.startsWith('Used') ? partner : partner ? Number(partner.slice(2)) : '']))
  expect(data(Findings).filter(row => row[1] === 'Found in the approved result').map(row => row[14]))
    .toEqual(findings.map(f => f.code))
  const headings = originals.map((grid, i) => grid[0].map((h, j) => files[i] + ' · ' + (j + 1) + ' · ' + h))
  const fields = (i: number, record?: number) => record ? originals[i][record - 1] : headings[i].map(() => '')
  const tags = item.exceptions.split(':')
  if (reverse) tags.reverse()
  const exceptions = rows.filter(r => !r[2]).map(([id]) => {
    const i = Number(id.startsWith('R:')), n = Number(id.slice(2))
    const code = tags[i][0]
    tags[i] = tags[i].slice(1)
    const why = reason(code, i, reverse)
    expect(data(i ? Right : Left)[n - 2].slice(10, 13)).toEqual(why)
    return [files[i], n, headings[i][0], fields(i, n)[0], ...why,
      ...fields(0, i ? 0 : n), ...fields(1, i ? n : 0)]
  })
  expect(tags).toEqual(['', ''])
  const all = rows.filter(r => r[0].startsWith('L:')).map(([id, status, partner]) => {
    const n = Number(id.slice(2)), other = Number(partner.slice(2))
    const why = exceptions.find(e => e[0] === files[0] && e[1] === n)
    return [n, other || '', other ? statusOf(id,status) : why![4], ...fields(0, n), ...fields(1, other)]
  })
  const matched = all.filter(r => r[1] !== '')
  const headers = files.map((f, i) => f + (tables[i].sheet ? ' row' : ' record'))
  const pairHeader = [...headers, 'Match type', ...headings.flat()]
  expect(rowsOf(Matched)).toEqual([pairHeader, ...matched])
  for (const format of ['matched', 'allMain'] as const) {
    const merged = XLSX.read(workbook(run, { book: 'merged', format }))
    expect(merged.SheetNames).toEqual(['Summary', 'Merged', 'Not merged'])
    const keep = format === 'allMain'
    expect(rowsOf(merged.Sheets.Merged)).toEqual([
      keep ? [...headers, 'Status', ...headings.flat()] : pairHeader, ...(keep ? all : matched)
    ])
    expect(rowsOf(merged.Sheets['Not merged'])).toEqual([[
      'Source file', 'Source record or row', 'Matching column', 'Original ID', 'Why it was not merged',
      'What to do next', 'Affected file', ...headings.flat()
    ], ...exceptions])
    expect(measure(merged.Sheets.Summary, 'Merged rows')[0]).toBe(keep ? all.length : matched.length)
    expect(measure(merged.Sheets.Summary, 'Not merged rows')[0]).toBe(exceptions.length)
  }
  for (const sheet of Object.values(book.Sheets)) {
    for (const [ref, cell] of Object.entries(sheet)) {
      if (!ref.startsWith('!')) expect(cell.f || cell.l).toBeUndefined()
    }
  }
  if (name === 'orders' && !reverse) {
    expect(tables[0].rows[0].cells[1].value).toBe('ready;\r\n"hold"')
    expect(Left.P2).toMatchObject({ t: 's', v: 'ready;\n"hold"' })
    expect(Left.P4).toMatchObject({ t: 's', v: '=1+1' })
    expect(Left.H2.v.split('\n').map((s: string) => s.match(/J\d\d/)![0])).toEqual(['J11', 'J02'])
    expect(Right.H3.v).toBe('Lowercase text (J09) text "AB7" → text "ab7"')
    // SheetJS normalizes CRLF on read. Verify the actual shared string as well.
    const archive = XLSX.CFB.read(workbook(run), { type: 'buffer' })
    const strings = XLSX.CFB.find(archive, '/xl/sharedStrings.xml')
    expect(Buffer.from(strings!.content).toString('utf8')).toContain('ready;_x000d_\n&quot;hold&quot;')
  }
}

test.each(Object.keys(expected))('%s · file pair, reverse inputs and five-sheet audit', async name => {
  const a = await load(name, 'L'), b = await load(name, 'R')
  const left = a.table, right = b.table
  check(name, [left, right], false, [a.originals, b.originals])
  check(name, [
    { ...right, side: 'L', rows: right.rows.map(r => ({ ...r, id: `L:${r.record}` as const })) },
    { ...left, side: 'R', rows: left.rows.map(r => ({ ...r, id: `R:${r.record}` as const })) }
  ], true, [b.originals, a.originals])
})
