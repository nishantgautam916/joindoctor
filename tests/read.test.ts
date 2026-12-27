import * as XLSX from 'xlsx'
import { expect, test } from 'vitest'
import { inspect, openTable, readTable } from '../src/io/read'
import { defaults } from '../src/engine/model'
import { project } from '../src/engine/keys'

const bytes = (s: string) => new TextEncoder().encode(s).buffer

test('BOM, header selection, quoted lines, blank records and a final terminator', async () => {
  const raw = bytes('\ufeffintro\r\nID;ID\r\n00123;"a;\r\nb"\r\n\r\n\ufeffA;"x""y"\r\n')
  const result = await openTable(raw, 'csv', 'L', { header: 2, delimiter: ';' })
  if (!result.ok) throw new Error(result.error.code)
  const { table, preview } = result.data
  expect(preview.warnings.length).toBe(1)
  expect(table.rows.map(r => [r.id, ...r.cells.map(c => c.value)])).toEqual([
    ['L:3', '00123', 'a;\r\nb'], ['L:4', '', ''], ['L:5', '\ufeffA', 'x"y']
  ])
})

test.each([
  ['id,t\n"a', 'quotes'], ['id,t\na"b,c', 'quotes'], ['a,b\n""', 'width'], ['a,b\na,b,c', 'width'],
  ['id', 'empty'], ['a,b\nx,y\r\nz,z', 'newline']
])('reject malformed CSV with a fixed error (%s)', async (raw, code) => {
  expect(await inspect(bytes(raw), 'csv', 'R', { header: 1, delimiter: ',' })).toMatchObject({ ok: false, error: { code } })
})

test('reject invalid UTF-8, legacy or damaged workbooks and oversized input', async () => {
  expect((await inspect(new Uint8Array([0xff]).buffer, 'csv', 'L')).ok).toBe(false)
  expect((await inspect(bytes('not xlsx'), 'xlsx', 'L')).ok).toBe(false)
  expect((await inspect(new ArrayBuffer(13 * 1024 * 1024), 'csv', 'L')).ok).toBe(false)
})

test.each([true, false])('select sheet, preserve stored types and display, exclude unsafe cells · compression %s', async compression => {
  const book = XLSX.utils.book_new()
  XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet([['ID'], ['other']]), 'First')
  const sheet = XLSX.utils.aoa_to_sheet([['ID'], [42], [], [true], [123], [4], [5], ['00123']])
  sheet.A2.z = '00000'
  sheet.A5.z = 'yyyy-mm-dd'
  sheet.A6.f = '2+2'
  sheet.A7 = { t: 'e', v: 42 }
  sheet['!rows'] = [{}, { hidden: true }]
  sheet['!ref'] = 'A1:Z100'
  XLSX.utils.book_append_sheet(book, sheet, 'Data')
  const raw = XLSX.write(book, { type: 'array', bookType: 'xlsx', compression })
  const selection = { header: 1, sheet: 'Data' }
  const result = await readTable(raw, 'xlsx', 'R', selection)
  if (!result.ok) throw new Error(result.error.code)
  const cells = result.data.rows.map(row => row.cells[0])
  expect(cells.map(c => c.kind)).toEqual(['number', 'blank', 'boolean', 'date', 'number', 'error', 'text'])
  expect(cells[0]).toMatchObject({ value: 42, display: '00042', format: '00000' })
  expect(cells[4].formula).toBe('2+2')
  expect(cells.map(c => !!project('R:2', c, defaults).excluded)).toEqual([false, true, true, true, true, true, false])
  expect(await inspect(raw, 'xlsx', 'R', selection)).toMatchObject({ ok: true,
    data: { sheets: ['First', 'Data'], count: 7, warnings: ['Included 1 hidden and 1 empty data rows.'] } })
})

test('escaped CRLF and LF must never become the same XLSX ID', async () => {
  const book = XLSX.utils.book_new()
  XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet([['ID'], ['A\r\nB'], ['A\nB']]), 'Data')
  for (const bookSST of [true, false]) {
    const raw = XLSX.write(book, { type: 'array', bookType: 'xlsx', bookSST })
    const result = await readTable(raw, 'xlsx', 'L', { header: 1 })
    expect(result).toMatchObject({ ok: false, error: { code: 'linebreak' } })
  }
})
