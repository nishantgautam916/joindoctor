import { readFileSync, existsSync } from 'node:fs'
import * as XLSX from 'xlsx'
import { expect, test } from 'vitest'
import { diagnose } from '../src/engine/detectors'
import { baseline } from '../src/engine/match'
import { defaults } from '../src/engine/model'
import type { Rule, Side, Tables } from '../src/engine/model'
import { simulate } from '../src/engine/simulate'
import { suggest } from '../src/engine/suggest'
import { cellText } from '../src/engine/model'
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
  return result.data
}

function check(name: string, tables: Tables, reverse: boolean) {
  const item = expected[name as keyof typeof expected]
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
    const partner = pairs.find(pair => pair[i] === id)?.[1 - i]
    return [id, outcomes[letter] ?? (i ? 'rightOnly' : 'leftOnly'), partner ?? '']
  }))
  expect(approved.rows.map(r => [r.projection.id, r.outcome, r.partner ?? ''])).toEqual(rows)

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
  const expectedPairs = rows.filter(r => r[0].startsWith('L:') && r[2]).map(r => [Number(r[0].slice(2)), Number(r[2].slice(2))])
  expect(data(Matched).map(row => row.slice(0, 2))).toEqual(expectedPairs)
  expect([...data(Left), ...data(Right)].map(row => [row[0], row[8], row[9]])).toEqual(rows.map(([id, status, partner]) =>
    [Number(id.slice(2)), labels[status], partner ? Number(partner.slice(2)) : '']))
  expect(data(Findings).filter(row => row[1] === 'Found in the approved result').map(row => row[14]))
    .toEqual(findings.map(f => f.code))
  const fields = (slot: number, record?: number) => record ? tables[slot].rows[record - 2].cells.map(c =>
    cellText(c).replaceAll('\r\n', '\n')) : tables[slot].names.map(() => '')
  for (const format of ['matched', 'allMain'] as const) {
    const merged = XLSX.read(workbook(run, { book: 'merged', format }))
    expect(merged.SheetNames).toEqual(['Summary','Merged','Not merged'])
    const entries = data(merged.Sheets.Merged)
    expect(entries.filter(r => r[1] !== '')).toEqual(data(Matched))
    expect(entries.map(r => r[0])).toEqual(format === 'matched' ? expectedPairs.map(p => p[0]) : tables[0].rows.map(r => r.record))
    for (const r of entries) {
      expect(r.slice(3)).toEqual([...fields(0, Number(r[0])), ...fields(1, Number(r[1]))])
      if (!r[1]) expect(r[2]).toEqual(data(Left)[Number(r[0]) - 2][10])
    }
    const exceptions = data(merged.Sheets['Not merged'])
    expect(exceptions.map(r => r.slice(0, 2))).toEqual(rows.filter(r => !r[2]).map(([id]) =>
      [id.startsWith('L:') ? 'main.csv (main file)' : 'lookup.csv (lookup file)', Number(id.slice(2))]))
    for (const r of exceptions) {
      const slot = String(r[0]).startsWith('main') ? 0 : 1
      const n = Number(r[1])
      expect(r.slice(4, 7)).toEqual(data(slot ? Right : Left)[n - 2].slice(10, 13))
      expect(r.slice(7)).toEqual([...fields(0, slot ? 0 : n), ...fields(1, slot ? n : 0)])
    }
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
  const left = await load(name, 'L'), right = await load(name, 'R')
  check(name, [left, right], false)
  check(name, [
    { ...right, side: 'L', rows: right.rows.map(r => ({ ...r, id: `L:${r.record}` as const })) },
    { ...left, side: 'R', rows: left.rows.map(r => ({ ...r, id: `R:${r.record}` as const })) }
  ], true)
})
