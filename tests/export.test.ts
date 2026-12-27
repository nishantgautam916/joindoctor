import * as XLSX from 'xlsx'
import { expect, test } from 'vitest'
import { workbook } from '../src/io/export'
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
    expect(book.SheetNames).toEqual(['Summary', 'Matched', 'Left', 'Right', 'Findings'])
    const { Matched, Summary, Left, Right, Findings } = book.Sheets
    expect(Summary.B7.v).toContain('J02')
    expect(Matched.D1.v).toContain('=header')
    expect([Matched.D2.v, Matched.E2.v, Matched.D3.v]).toEqual(['00123', '=1+1', '123456789012345678'])
    expect([Matched.A4.v, Matched.B4.v, Matched.C4.v]).toEqual(['L:4', 'R:4', 'cleaned'])
    expect(Left.I5.v).toBe('excluded')
    expect(Right.J4.v).toBe('L:4')
    expect(Findings.A2.v).toContain('J06')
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
  const { Left, Right, Matched } = XLSX.read(bytes, { type: 'array' }).Sheets
  values.forEach((text, i) => {
    for (const sheet of [Left, Right, Matched]) expect(sheet['D' + (i + 2)]).toMatchObject({ t: 's', v: text })
  })
})
