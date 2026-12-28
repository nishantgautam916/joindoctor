import * as XLSX from 'xlsx'
import { expect, test } from 'vitest'
import { baseline } from '../src/engine/match'
import { suggest } from '../src/engine/suggest'
import { defaults, type Tables } from '../src/engine/model'
import { workbook } from '../src/io/export'
import { factText, presentation } from '../src/labels'
import { rowsOf, measure, sources } from './fixtures/workbooks'
import { tables } from './fixtures/tables'

function exact(data: Tables) {
  const columns = [0, 0] as const
  const b = baseline(data, columns)
  return { tables: data, columns, baseline: b, approved: b, ranking: suggest(data) }
}

test('a wide, uneven exception list refuses a merge before allocating more than 2.4 million cells', () => {
  const wide = Array.from({length:128}, (_, i) => 'wide-' + i)
  const run = exact(tables([wide], Array(18000).fill('unused')))
  for (const format of ['matched','allMain'] as const) {
    expect(() => workbook(run, sources, { book:'merged', format })).toThrow('output')
  }
  expect(run.approved.policy).toBe(defaults)
  expect(run.approved.pairs).toEqual([])
})

test('continuations split numeric references at 2000 and leave totals empty', () => {
  const run = exact(tables(Array(1999).fill('-'), ['-', '-']))
  const { Findings } = XLSX.read(workbook(run, sources, { book:'audit' })).Sheets
  const rows = rowsOf(Findings).filter(r => r[14] === 'J06')
  expect(rows).toHaveLength(2)
  expect(rows[0].slice(4, 9)).toEqual([1999, 2, 1, 1, 3998])
  expect(rows[0][12]).toBe(Array.from({length:1999}, (_, i) => i + 2).join(', '))
  expect(rows[0][13]).toBe('2')
  expect(rows[1][0]).toContain('continued')
  expect(rows[1].slice(2, 13)).toEqual(Array(11).fill(''))
  expect(rows[1][13]).toBe('3')
}, 15000)

test('hostile identical basenames, repeated headers and alias mappings stay literal in both books', () => {
  const name = "O'Brien*[x]<_x003D_>\u202e" + 'z'.repeat(30) + '.xlsx'
  const files = [{ name }, { name }] as const
  const input = tables([['A','J04','Left'], ['B', 'Right', '=1']], [['A','x','y']])
  const run = exact([{ ...input[0], names:['ID','ID','  '] }, { ...input[1], names:['Status','ID','ID'] }])
  const audit = XLSX.read(workbook(run, files, { book:'audit' }))
  const merge = XLSX.read(workbook(run, files, { book:'merged', format:'allMain' }))
  const tabs = audit.SheetNames.slice(2, 4)
  expect(tabs[0]).toMatch(/^Main · [\p{L}\d._-]+…z+\.xlsx$/u)
  expect(tabs[1]).toMatch(/^Lookup · [\p{L}\d._-]+…z+\.xlsx$/u)
  expect(measure(audit.Sheets.Summary, 'Source tab').slice(0,2)).toEqual(tabs)
  expect(measure(merge.Sheets.Summary, 'Original basename').slice(0,2)).toEqual([name,name])
  const rows = rowsOf(merge.Sheets.Merged)
  expect(new Set(rows[0]).size).toBe(rows[0].length)
  expect(rows[0][5]).toContain('(main file) · 3 · (blank)')
  expect(rows[1].slice(3)).toEqual(['A','J04','Left','A','x','y'])
  expect(rows[2].slice(3)).toEqual(['B','Right','=1','','',''])
  expect(merge.Sheets['Not merged'].A2.v).toContain('[U+202E]')
  expect(merge.Sheets['Not merged'].A2.v).toContain('z'.repeat(30))
  expect(merge.Sheets.Merged.F3.f).toBeUndefined()
  expect(measure(audit.Sheets.Summary,'Accounted rows').slice(0,2)).toEqual([2,1])
})

test('the J08 alternative has named positioned columns and checked example records', () => {
  const run = exact(tables([['bad','A']], [['unknown','A']]))
  const text = presentation(sources, run.tables, run.columns)
  const evidence = factText(run.ranking.exact[0], text)
  expect(evidence).toContain('main.csv (main file) · 2 · Field 1 and lookup.csv (lookup file) · 2 · Field 1')
  expect(evidence).toContain('main.csv (main file) · record 2 ↔ lookup.csv (lookup file) · record 2')
  const report = XLSX.read(workbook(run, sources, { book:'audit' }))
  expect(report.Sheets['Main · main.csv'].N2.v).toContain(evidence)
})
