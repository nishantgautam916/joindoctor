import { expect, test } from 'vitest'
import * as XLSX from 'xlsx'
import { preflight, stylePart, writeSheets, type Sheet } from '../src/io/output'

test('repack retains shared strings and local filter names, with valid formats and frozen data headings', () => {
  const spec = (name: string, length: number): Sheet => ({
    name, widths: [22, 48], length, row: i => [i, i ? '_x0041_\r\n=1' : 'Title']
  })
  const bytes = writeSheets([{ ...spec('Summary', 3), cover: { headings: new Set([2]), sections: new Set([3]) } },
    spec('Matched', 2), spec('Not merged', 1), spec('Main · 藍.xlsx', 3)])
  const zip = XLSX.CFB.read(bytes, { type:'buffer' })
  const xml = (path: string) => Buffer.from(XLSX.CFB.find(zip, '/xl/' + path + '.xml')!.content).toString('utf8')
  const style = xml('styles')
  expect(style).toContain('<cellXfs count="11">')
  for (const color of ['006858','142D3E','E0F4EF','AB2538','945000']) expect(style).toContain('FF'+color)
  expect(style).toContain('formatCode="0.0#####"')
  expect(style).toContain('<sz val="16"/>')
  expect(style.match(/wrapText="1"/g)).toHaveLength(10)
  const sheet = (n: number) => xml('worksheets/sheet' + n)
  expect(sheet(1)).not.toMatch(/pane|autoFilter/)
  expect(sheet(1)).toContain('s="4" r="A3"')
  expect(sheet(2)).toContain('<autoFilter ref="A1:B2"/>')
  expect(sheet(2)).toContain('s="2" r="A1"')
  expect(sheet(2)).toContain('s="1" r="B2"')
  expect(sheet(3)).not.toContain('autoFilter')
  for (const n of [2,3,4]) {
    expect(sheet(n)).toContain('topLeftCell="A2" activePane="bottomLeft" state="frozen"')
    expect(sheet(n)).toContain('customWidth="1"')
  }
  expect(xml('workbook').match(/_xlnm\._FilterDatabase/g)).toHaveLength(2)
  expect(xml('sharedStrings')).toContain('_x005F_x0041__x000d_\n=1')
  expect(XLSX.read(bytes).Sheets.Matched.B2.v).toBe('_x0041_\n=1')
  for (const bad of ['', style, style + style]) expect(() => stylePart(bad)).toThrow('output')
})

test.fails('a control escape cannot complete an escape-shaped source ID', () => {
  const value = '_x0041\r'
  const bytes = writeSheets([{name:'Data',widths:[32,32],length:2,row:i=>[i,value]}])
  expect(XLSX.read(bytes).Sheets.Data.B2.v).toBe(value)
})

test.fails('reject text that would exceed the field budget after control escaping', () => {
  const field = '\u0001'.repeat(4681)
  const write = (value: string) => writeSheets([{
    name:'Data', widths:[32,32], length:2, row:i=>[i,value]
  }])
  expect(XLSX.read(write(field)).Sheets.Data.B2.v).toBe(field)
  expect(() => write(field + 'a')).toThrow('output')
})

test.fails('reject unpaired UTF-16 instead of changing a literal field during ZIP encoding', () => {
  const write = (value: string) => writeSheets([{
    name:'Data', widths:[32,32], length:2, row:i=>[i,value]
  }])
  expect(XLSX.read(write('😀')).Sheets.Data.B2.v).toBe('😀')
  expect(() => write('\ud800')).toThrow('output')
  expect(() => write('\udc00')).toThrow('output')
})

test('refuse excessive total text across sheets before creating a package', () => {
  const field = 'z'.repeat(32000)
  const large = { name: 'Data', widths:[32], length:1000, row:() => [field] }
  const extra = { name: 'Extra', widths:[32], length:1, row:() => ['x'] }
  expect(() => writeSheets([large, extra])).toThrow('output')
})

test('output preflight counts empty positions and rejects invalid tab names and aggregate overflow', () => {
  const sheet = { name: 'Data', widths: Array(48).fill(22), length: 50000 }
  preflight([sheet])
  expect(() => preflight([{ ...sheet, length: 50001 }])).toThrow('output')
  expect(() => preflight([sheet, { ...sheet, name:'B', length:1 }])).toThrow('output')
  for (const name of ['[a]', 'a/b', 'a:b', 'A'.repeat(32), '_x000a_']) {
    expect(() => preflight([{ ...sheet, name }])).toThrow('output')
  }
})
