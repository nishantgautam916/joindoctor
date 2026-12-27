import { readFileSync, existsSync } from 'node:fs'
import * as XLSX from 'xlsx'
import { expect, test } from 'vitest'
import { diagnose } from '../src/engine/detectors'
import { baseline } from '../src/engine/match'
import { defaults } from '../src/engine/model'
import type { Rule, Side, Tables } from '../src/engine/model'
import { simulate } from '../src/engine/simulate'
import { suggest } from '../src/engine/suggest'
import { workbook } from '../src/io/export'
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

  if (reverse) return
  const book = XLSX.read(workbook(run), { type: 'array' })
  expect(book.SheetNames).toEqual(['Summary', 'Matched', 'Left', 'Right', 'Findings'])
  const { Summary, Matched, Left, Right, Findings } = book.Sheets
  expect(Summary.B7.v).toBe('Rules ' + (enabled.join(', ') || 'none') +
    ' · placeholders ["missing","n/a","-","0","null","#n/a"]')
  expect(Summary.B9.v).toBe(pairs.length)
  expect(Summary.D17.v).toBe(item.left.length)
  expect(Summary.E17.v).toBe(item.right.length)
  const data = (sheet: XLSX.WorkSheet) => XLSX.utils.sheet_to_json<string[]>(sheet, { header: 1, defval: '' }).slice(1)
  expect(data(Matched).map(row => row.slice(0, 2))).toEqual(pairs)
  expect([...data(Left), ...data(Right)].map(row => [row[0], row[8], row[9]])).toEqual(rows)
  expect(data(Findings).filter(row => row[1] === 'Approved settings').map(row => row[0].slice(0, 3)))
    .toEqual(findings.map(f => f.code))
  for (const sheet of Object.values(book.Sheets)) {
    for (const [ref, cell] of Object.entries(sheet)) {
      if (!ref.startsWith('!')) expect(cell.f || cell.l).toBeUndefined()
    }
  }
  if (name === 'orders') {
    expect(tables[0].rows[0].cells[1].value).toBe('ready;\r\n"hold"')
    expect(Left.N2).toMatchObject({ t: 's', v: 'ready;\n"hold"' })
    expect(Left.N4).toMatchObject({ t: 's', v: '=1+1' })
    expect(Left.H2.v.split('\n').map((s: string) => s.slice(0, 3))).toEqual(['J11', 'J02'])
    expect(Right.H3.v).toBe('J09 text "AB7" → text "ab7"')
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
