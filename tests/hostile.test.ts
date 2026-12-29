import * as XLSX from 'xlsx'
import { expect, test } from 'vitest'
import { inspect, readTable } from '../src/io/read'
import { workbook, ledgers } from './fixtures/workbooks'
import { baseline } from '../src/engine/match'
import { suggest } from '../src/engine/suggest'
import { tables } from './fixtures/tables'

const bytes = (text: string) => new TextEncoder().encode(text).buffer
const csv = (text: string) => inspect(bytes(text), 'csv', 'L', { header: 1, delimiter: ',' })

test('T08 · empty, header alone, mixed terminators, broken width, invalid UTF-8 and unsupported formats', async () => {
  for (const [text, code] of [['', 'size'], ['ID\n', 'empty'], ['ID\r\nA\nB', 'newline'],
    ['ID,Note\nA', 'width'], ['ID\nA\0', 'utf8'], ['ID\n"bad', 'quotes']]) {
    expect(await csv(text)).toMatchObject({ ok: false, error: { code } })
  }
  expect(await inspect(new Uint8Array([0xc3, 0x28]).buffer, 'csv', 'L')).toMatchObject({ error: { code: 'utf8' } })
  expect(await inspect(bytes('ID\n1'), 'xlsx', 'L')).toMatchObject({ ok: false })
  expect(await inspect(bytes('ID\n1'), 'xls' as 'xlsx', 'L')).toMatchObject({ error: { code: 'format' } })
})

test('T08 · 50 repeated headings retain column positions and one-column Unicode IDs retain spelling', async () => {
  const fields = Array.from({ length: 50 }, (_, i) => 'C' + i)
  const result = await csv('ID,'.repeat(49) + 'ID\n' + fields.join(','))
  if (!result.ok) throw new Error(result.error.code)
  expect(result.data.columns).toEqual(Array(50).fill('ID'))
  expect(result.data.warnings).toHaveLength(1)
  expect(result.data.sample[0].cells.map(c => c.value)).toEqual(fields)
  const ids = ['é', 'e\u0301', 'हिन्दी', '👩‍🔬', '組合', 'A\u2060Z', 'A\u200cZ', 'A\u200dZ']
  const one = await csv('\uFEFFID\n' + ids.join('\n'))
  if (!one.ok) throw new Error(one.error.code)
  expect(one.data.columns).toEqual(['ID'])
  expect(one.data.sample.map(r => r.cells[0].value)).toEqual(ids.slice(0, 4))
  const b = baseline(tables(ids, [...ids].reverse()), [0, 0])
  expect(b.pairs).toEqual(ids.map((_, i) => ['L:' + (i + 2), 'R:' + (9 - i)]))
})

test('T08 · byte, column, cell and record boundaries include the header', async () => {
  const line = (width: number) => 'x,'.repeat(width - 1) + 'x\n'
  for (const [width, count] of [[128, 2], [100, 4000], [1, 50001]]) {
    expect(await csv(line(width).repeat(count))).toMatchObject({ ok: true, data: { count: count - 1 } })
  }
  for (const [width, count] of [[129, 2], [100, 4001], [1, 50002]]) {
    expect(await csv(line(width).repeat(count))).toMatchObject({ error: { code: 'grid' } })
  }
  const max = 12 * 1024 * 1024
  const text = 'ID\n' + 'x'.repeat(max - 3)
  expect(await csv(text)).toMatchObject({ ok: true, data: { count: 1 } })
  expect(await csv(text + 'x')).toMatchObject({ error: { code: 'size' } })
}, 15000)

function audit(values: string[]) {
  const columns = [0, 0] as const
  const data = tables(values.map(v => ['A' + v, v]), values.map(v => ['A' + v, v]))
  const b = baseline(data, columns)
  return workbook({ tables: data, columns, ranking: suggest(data), baseline: b, approved: b })
}

test('T08 · formula-like prefixes and links stay literal in every exported source and pair', () => {
  const values = ['=1+1', '+123', '-42', '@SUM(A1)', 'https://example.invalid', '<script>0</script>']
  const { Sheets } = XLSX.read(audit(values), { type: 'array' })
  const { Matched } = Sheets
  const { main: Left, lookup: Right } = ledgers(Sheets)
  for (const [i, value] of values.entries()) {
    for (const cell of [Left['P' + (i + 2)], Right['P' + (i + 2)], Matched['E' + (i + 2)], Matched['G' + (i + 2)]]) {
      expect(cell).toMatchObject({ t: 's', v: value })
      expect(cell.f || cell.l).toBeUndefined()
    }
  }
})

test('T08 · preserve 32767 characters and refuse the next character or excessive escaped length', () => {
  const value = 'x'.repeat(32767)
  const data = tables([['A', value]], [['A', 'ok']])
  const columns = [0, 0] as const
  const b = baseline(data, columns)
  const book = XLSX.read(workbook({ tables: data, columns, ranking: suggest(data), baseline: b, approved: b }))
  expect(ledgers(book.Sheets).main.P2.v).toBe(value)
  expect(() => audit([value + 'x'])).toThrow('output')
  expect(() => audit(['_x0041_' + 'x'.repeat(32754)])).toThrow('output')
})

test('T08 · numeric boundaries, exponent display and cached and uncached formulas from XLSX', async () => {
  const book = XLSX.utils.book_new()
  const sheet = XLSX.utils.aoa_to_sheet([['ID'], [999999999999999], [1000000000000000],
    ['123456789012345678'], [120], [42], [42], [1.5]])
  sheet.A5.z = '0.00E+00'
  sheet.A6.f = '40+2'
  sheet.A7 = { t: 'n', f: '40+2' }
  XLSX.utils.book_append_sheet(book, sheet, 'Data')
  const raw = XLSX.write(book, { type: 'array', compression: true })
  const read = await readTable(raw, 'xlsx', 'L', { header: 1 })
  if (!read.ok) throw new Error(read.error.code)
  expect(read.data.rows[3].cells[0]).toMatchObject({ display: '1.20E+02', value: 120 })
  const data = tables([], [999999999999999, 1000000000000000, '123456789012345678', 120, 42, 1.5])
  const b = baseline([read.data, data[1]], [0, 0])
  expect(b.pairs).toEqual([['L:2', 'R:2'], ['L:4', 'R:4'], ['L:5', 'R:5']])
  expect(b.rows.slice(0, 7).map(r => r.outcome)).toEqual(['exact', 'excluded', 'exact', 'exact', 'excluded', 'excluded', 'excluded'])
})
