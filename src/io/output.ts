import * as XLSX from 'xlsx'
import { InputError } from './types'

export type Field = string | number
export type Grid = Field[][]
export type Sheet = {
  name: string, widths: number[], length: number, row: (index: number) => Field[],
  cover?: { headings: Set<number>, sections: Set<number> }
}

function check(ok: unknown): asserts ok {
  if (!ok) throw new InputError({ code: 'output' })
}

function once(xml: string, token: string, replacement: string) {
  check(xml.includes(token) && xml.indexOf(token) === xml.lastIndexOf(token))
  return xml.replace(token, () => replacement)
}

// These are the fixed parts produced by the pinned CE writer for string and number grids.
export function stylePart(xml: string) {
  const font = (size: number, color: string, bold = true) => '<font>' + (bold ? '<b/>' : '') +
    '<sz val="' + size + '"/><color rgb="FF' + color + '"/><name val="Calibri"/></font>'
  const fill = (color: string) => '<fill><patternFill patternType="solid"><fgColor rgb="FF' + color +
    '"/><bgColor indexed="64"/></patternFill></fill>'
  const xf = (font: number, fill: number) => '<xf numFmtId="0" fontId="' + font + '" fillId="' + fill +
    '" borderId="0" xfId="0" applyFont="1" applyFill="1" applyAlignment="1">' +
    '<alignment horizontal="left" vertical="top" wrapText="1"/></xf>'
  const extend = (tag: string, count: number, extra: string[]) => {
    const start = '<' + tag + ' count="'
    const end = '</' + tag + '>'
    xml = once(xml, start + count + '">', start + (count + extra.length) + '">')
    xml = once(xml, end, extra.join('') + end)
  }
  check(xml.startsWith('<?xml') && xml.endsWith('</styleSheet>') && xml.includes('<cellStyleXfs count="1">'))
  check((xml.match(/<font>/g) ?? []).length === 1 && (xml.match(/<fill>/g) ?? []).length === 2 &&
    (xml.match(/<xf /g) ?? []).length === 2 && xml.includes('<cellXfs count="1"><xf numFmtId="0" fontId="0" fillId="0"'))
  extend('fonts', 1, [font(11, '173832', false), font(11, 'FFFFFF'), font(16, 'FFFFFF'), font(11, '173832')])
  extend('fills', 2, [fill('086356'), fill('DDF4EE'), fill('FFFFFF')])
  extend('cellXfs', 1, [xf(1, 4), xf(2, 2), xf(3, 2), xf(4, 3)])
  return xml
}

const range = (s: Sheet) => 'A1:' + XLSX.utils.encode_col(s.widths.length - 1) + s.length
const filtered = (s: Sheet) => !s.cover && s.length > 1

function styleSheet(xml: string, sheet: Sheet) {
  check(xml.includes('<dimension ref="' + range(sheet) + '"/>') && xml.endsWith('</worksheet>'))
  const filters = xml.match(/<autoFilter[^>]*>/g) ?? []
  check(filtered(sheet) ? filters.length === 1 && filters[0] === '<autoFilter ref="' + range(sheet) + '"/>' : !filters.length)
  const view = '<sheetView workbookViewId="0"/>'
  if (!sheet.cover) xml = once(xml, view, '<sheetView workbookViewId="0">' +
    '<pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView>')
  let rows = 0
  const columns = sheet.widths.map((_, i) => XLSX.utils.encode_col(i))
  xml = xml.replace(/<row r="(\d+)">([^]*?)<\/row>/g, (row, n) => {
    check(++rows === Number(n))
    const cover = sheet.cover
    const style = cover ? rows === 1 ? 3 : cover.headings.has(rows) ? 2 : cover.sections.has(rows) ? 4 : 1
      : rows === 1 ? 2 : 1
    let cells = 0
    const styled = row.replace(/<c [^>]+>/g, (cell: string) => {
      const ref = '<c r="' + columns[cells++] + n + '"'
      check(cell === ref + '>' || cell === ref + ' t="s">')
      return '<c s="' + style + '" ' + cell.slice(3)
    })
    check(cover ? cells > 0 && cells <= columns.length : cells === columns.length)
    return styled
  })
  check(rows === sheet.length)
  return xml
}

// Only accepts fresh SheetJS output from writeSheets. Never open a source package here.
function repack(bytes: Uint8Array, sheets: Sheet[]) {
  const zip = XLSX.CFB.read(bytes, { type: 'buffer' })
  const decoder = new TextDecoder('utf-8', { fatal: true }), encoder = new TextEncoder()
  const part = (name: string) => {
    const path = 'Root Entry/xl/' + name + '.xml'
    const index = zip.FullPaths.indexOf(path)
    check(index >= 0 && index === zip.FullPaths.lastIndexOf(path))
    return zip.FileIndex[index]
  }
  const update = (name: string, change: (xml: string) => string) => {
    const file = part(name)
    const content = encoder.encode(change(decoder.decode(file.content as Uint8Array)))
    file.content = content
    file.size = content.length
  }
  const book = decoder.decode(part('workbook').content as Uint8Array)
  const names = book.match(/<definedName\b[^>]*>[^<]*<\/definedName>/g) ?? []
  let count = 0
  for (const [i, sheet] of sheets.entries()) {
    if (filtered(sheet)) {
      const tab = sheet.name.includes(' ') ? '&apos;' + sheet.name + '&apos;' : sheet.name
      const absolute = range(sheet).replace(/([A-Z]+)(\d+)/g, '$$$1$$$2')
      check(names[count++] === '<definedName name="_xlnm._FilterDatabase" localSheetId="' + i + '">' +
        tab + '!' + absolute + '</definedName>')
    }
    update('worksheets/sheet' + (i + 1), xml => styleSheet(xml, sheet))
  }
  check(count === names.length && count === (book.match(/<definedName\b/g) ?? []).length)
  update('styles', stylePart)
  return new Uint8Array(XLSX.CFB.write(zip, { type: 'buffer', fileType: 'zip', compression: true }))
}

export function preflight(sheets: Pick<Sheet, 'length' | 'widths' | 'name'>[]) {
  let fields = 0
  const names = new Set<string>()
  for (const { name, widths, length } of sheets) {
    check(name.length && name.length <= 31 && !/[\\/:?*[\]]|^'|'$|_x[\da-f]{4}_/i.test(name) && !names.has(name.toLowerCase()))
    names.add(name.toLowerCase())
    fields += length * widths.length
    check(length >= 1 && length <= 1048576 && widths.length && widths.length <= 16384 && fields <= 2400000)
  }
}

function serialize(sheets: Sheet[]) {
  preflight(sheets)
  let characters = 0
  const book = XLSX.utils.book_new()
  for (const spec of sheets) {
    const grid: Grid = []
    for (let i = 0; i < spec.length; i++) {
      const row = spec.row(i)
      check(spec.cover ? row.length <= spec.widths.length : row.length === spec.widths.length)
      grid.push(row.map(field => {
        if (typeof field === 'number') return field
        check(field.length <= 32767)
        const encoded = field.replace(/_(?=x[\da-f]{4}_)/gi, '_x005F_')
        characters += encoded.length
        check(encoded.length <= 32767 && characters <= 32000000)
        return encoded
      }))
    }
    const sheet = XLSX.utils.aoa_to_sheet(grid, { dense: true })
    grid.length = 0
    sheet['!cols'] = spec.widths.map(wch => ({ wch }))
    if (filtered(spec)) sheet['!autofilter'] = { ref: range(spec) }
    XLSX.utils.book_append_sheet(book, sheet, spec.name)
  }
  return new Uint8Array(XLSX.write(book, { bookType: 'xlsx', type: 'array', compression: true, bookSST: true }))
}

export function writeSheets(sheets: Sheet[]): Uint8Array {
  return repack(serialize(sheets), sheets)
}
