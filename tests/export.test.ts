import * as XLSX from 'xlsx'
import { expect, test } from 'vitest'
import { workbook, measure, ledgers } from './fixtures/workbooks'
import { readTable } from '../src/io/read'
import { defaults } from '../src/engine/model'
import type { Side, Tables } from '../src/engine/model'
import { baseline, evaluate } from '../src/engine/match'
import { suggest } from '../src/engine/suggest'
import { tables } from './fixtures/tables'

function audit(data: Tables) {
  const columns = [0, 0] as const
  const b = baseline(data, columns)
  return { tables: data, columns, ranking: suggest(data), baseline: b,
    approved: evaluate(data, columns, b, { ...defaults, enabled: ['J02'] }) }
}

async function input(side: Side, format: 'csv' | 'xlsx') {
  const rows = [['=header', 'Note'], ['00123', '=1+1'], ['123456789012345678', 'https://example.invalid'],
    [side === 'L' ? ' ab' : 'ab', '<script>'], ['missing', 'hold']]
  const book = XLSX.utils.book_new()
  XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet(rows), 'Orders')
  const raw = format === 'xlsx' ? XLSX.write(book, { type: 'array', bookType: 'xlsx' })
    : new TextEncoder().encode(rows.map(r => r.join('\t')).join('\n')).buffer
  const result = await readTable(raw, format, side, { header: 1 })
  if (!result.ok) throw new Error(result.error.code)
  return result.data
}

test.each([['csv', 'csv'], ['csv', 'xlsx'], ['xlsx', 'csv'], ['xlsx', 'xlsx']] as const)(
  'approved %s and %s read back as five literal, reconciled sheets', async (l, r) => {
    const bytes = workbook(audit([await input('L', l), await input('R', r)]))
    const book = XLSX.read(bytes, { type: 'array' })
    expect(book.SheetNames).toEqual(['Summary', 'Matched', 'Main · main.csv', 'Lookup · lookup.csv', 'Findings'])
    const { Matched, Summary, Findings } = book.Sheets
    const { main: Left, lookup: Right } = ledgers(book.Sheets)
    expect(measure(Summary, 'Approved policy')[0]).toContain('J02')
    expect(Matched.D1.v).toContain('=header')
    expect([Matched.D2.v, Matched.E2.v, Matched.D3.v]).toEqual(['00123', '=1+1', '123456789012345678'])
    expect([Matched.A4.v, Matched.B4.v, Matched.C4.v]).toEqual([4, 4, 'Matched after approved changes'])
    expect(Left.I5.v).toBe('Excluded')
    expect(Right.J4.v).toBe(4)
    expect(Findings.O2.v).toContain('J06')
    for (const sheet of Object.values(book.Sheets)) for (const [key, cell] of Object.entries(sheet)) {
      if (!key.startsWith('!')) expect(cell.f || cell.l).toBeUndefined()
    }
  })

test('refuse overlong fields and inconsistent partners before export', () => {
  const data = audit(tables([['A', 'x'.repeat(32768)]], ['A']))
  expect(() => workbook(data)).toThrow('output')
  expect(() => workbook({ ...data, approved: { ...data.approved, pairs: [] } })).toThrow('accounting')
})

test('XML-like literal strings survive Excel escape syntax and entity decoding', () => {
  const values = ['_x0041_', 'a &amp; b', '_x005F_', 'x&#42;', '_x000d_']
  const bytes = workbook(audit(tables(values, values)))
  const { Sheets } = XLSX.read(bytes, { type: 'array' })
  const { Matched } = Sheets
  const { main: Left, lookup: Right } = ledgers(Sheets)
  values.forEach((text, i) => {
    for (const sheet of [Left, Right, Matched]) expect(sheet['D' + (i + 2)]).toMatchObject({ t: 's', v: text })
  })
})

test('all audit columns keep formula-shaped input literal, including metadata and traces', () => {
  const values = ['=1+1', '+cmd', '-3', '@test', '\t=2', '\r+2', '\n-2', ' =3', '_x003D_5', 'https://example.invalid']
  const inputs = tables(values.map(v => [v + ' ', v]), values.map(v => [v, v]))
  const source = (i: 0 | 1) => ({ ...inputs[i], sheet: '=Source', names: ['+ID', '@Note'],
    rows: inputs[i].rows.map(r => ({ ...r, cells: [{ ...r.cells[0], format: '@fmt', display: '=shown' }, r.cells[1]] })) })
  const run = audit([source(0), source(1)])
  const bytes = workbook(run)
  const book = XLSX.read(bytes)
  const { Summary, Matched, Findings } = book.Sheets
  const { main: Left, lookup: Right } = ledgers(book.Sheets)
  expect(book.SheetNames).toEqual(['Summary', 'Matched', 'Main · main.csv', 'Lookup · lookup.csv', 'Findings'])
  expect(measure(Summary, 'Sheet or delimiter')[0]).toBe('=Source')
  expect(Left.E2.v).toBe('=shown')
  expect(Right.F2.v).toBe('@fmt')
  expect(Findings.O2.v).toContain('J02')
  for (const [index, value] of values.entries()) {
    const n = index + 2
    expect(Matched['E' + n].v).toBe(value)
    expect(Matched['F' + n].v).toBe(value)
    expect(Right['C' + n].v).toBe(value)
    expect(Left['H' + n].v).toContain(JSON.stringify(value + ' '))
  }
  for (const sheet of Object.values(book.Sheets)) for (const [ref, cell] of Object.entries(sheet)) {
    if (ref.startsWith('!')) continue
    expect(cell.f ?? cell.F ?? cell.l).toBeUndefined()
    expect(['s', 'n']).toContain(cell.t)
  }
  const zip = XLSX.CFB.read(bytes, { type: 'buffer' })
  for (const part of zip.FileIndex) if (part.name.endsWith('.xml') || part.name.endsWith('.rels')) {
    expect(/<(?:f|hyperlink)[\s/>]|TargetMode="External"/.test(Buffer.from(part.content).toString())).toBe(false)
  }
})
