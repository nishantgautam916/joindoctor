import * as XLSX from 'xlsx'
import { cellText, type Cell, type Row, type Side, type Table } from '../engine/model'
import { checkArchive } from './archive'
import { csv } from './csv'
import { checkSize, InputError, maxBytes } from './types'
import type { Format, Preview, ReadResult, TableSelection } from './types'

export type Input = { table: Table, preview: Preview }

function convert(raw?: XLSX.CellObject): Cell {
  if (!raw) return { kind: 'blank', value: null }
  // For errors the XML token is in w. The library's internal v code can be
  // absent for newer errors, or indistinguishable from a legitimate number.
  if (raw.t === 'e' && !raw.w && raw.f === undefined && !raw.F) throw new InputError({ code: 'fidelity' })
  const value = raw.t === 'e' ? raw.w ?? null : raw.v instanceof Date ? raw.v.toISOString() : raw.v ?? null
  const format = raw.z === undefined ? undefined : String(raw.z)
  const kind = raw.t === 'n' ? (format && XLSX.SSF.is_date(format) ? 'date' : 'number')
    : raw.t === 's' ? 'text' : raw.t === 'b' ? 'boolean' : raw.t === 'e' ? 'error'
    : raw.t === 'd' ? 'date' : raw.t === 'z' ? 'blank' : 'unsupported'
  return { kind, value, display: raw.w, format, formula: raw.f ?? raw.F }
}

function rectangle(ws: XLSX.WorkSheet, side: Side, sheet: string, header: number, warnings: string[]): Table {
  let last = 0, width = 0
  for (const key of Object.keys(ws)) {
    if (key.startsWith('!')) continue
    const raw = ws[key]
    if (raw.t !== 'e' && raw.f === undefined && !raw.F && (raw.t === 'z' || raw.v == null)) continue
    const { r, c } = XLSX.utils.decode_cell(key)
    last = Math.max(last, r + 1)
    if (r + 1 >= header) width = Math.max(width, c + 1)
  }
  if (header >= last || !width) throw new InputError({ code: 'empty' })
  checkSize(last - header + 1, width)
  const cells = (record: number) => Array.from({ length: width }, (_, c) =>
    convert(ws[XLSX.utils.encode_cell({ r: record - 1, c })]))
  const names = cells(header).map(cellText)
  const rows: Row[] = []
  let hidden = 0, blanks = 0, characters = 0
  for (let record = header + 1; record <= last; record++) {
    const fields = cells(record)
    for (const field of fields) {
      characters += String(field.value ?? '').length + (field.formula?.length ?? 0) + (field.display?.length ?? 0)
      if (characters > 24000000) throw new InputError({ code: 'expansion' })
    }
    if (ws['!rows']?.[record - 1]?.hidden) hidden++
    if (fields.every(c => c.kind === 'blank' && c.formula === undefined)) blanks++
    rows.push({ record, id: (side + ':' + record) as Row['id'], cells: fields })
  }
  if (hidden || blanks) warnings.push('Included ' + hidden + ' hidden and ' + blanks + ' empty data rows.')
  if (ws['!rows']?.[header - 1]?.hidden) warnings.push('The selected header is hidden.')
  return { side, sheet, header, names, rows }
}

export async function openTable(bytes: ArrayBuffer, format: Format, side: Side,
  selection: TableSelection = { header: 1 }): Promise<ReadResult<Input>> {
  const warnings: string[] = []
  let sheets: string[] = []
  try {
    if (!bytes.byteLength || bytes.byteLength > maxBytes) throw new InputError({ code: 'size' })
    if (!Number.isInteger(selection.header) || selection.header < 1) throw new InputError({ code: 'header' })
    let table: Table
    if (format === 'csv') table = csv(bytes, side, selection)
    else if (format === 'xlsx') {
      const highestStyle = await checkArchive(bytes)
      const info = XLSX.read(bytes, { type: 'array', bookSheets: true })
      sheets = info.SheetNames
      const sheet = selection.sheet ?? sheets[0]
      if (!sheets.includes(sheet)) throw new InputError({ code: 'sheet' })
      const book = XLSX.read(bytes, { type: 'array', sheets: [sheet], cellStyles: true, cellNF: true,
        cellFormula: true, cellHTML: false, sheetStubs: true, nodim: true, xlfn: true, dense: false })
      // Check the actual parsed format list, regardless of ZIP part order.
      const styles = (book as { Styles?: { CellXf?: unknown[] } }).Styles
      if (highestStyle >= (styles?.CellXf?.length || 1)) throw new InputError({ code: 'fidelity' })
      if (!book.Sheets[sheet]) throw new InputError({ code: 'sheet' })
      table = rectangle(book.Sheets[sheet], side, sheet, selection.header, warnings)
    } else throw new InputError({ code: 'format' })
    const { header, delimiter, sheet, names, rows } = table
    if (names.some(n => !n.trim()) || new Set(names).size < names.length) {
      warnings.push('Blank or repeated headings. Check the column positions.')
    }
    const preview = { sheets, selection: { header, sheet, delimiter }, columns: names,
      sample: rows.slice(0, 4), count: rows.length, warnings }
    return { ok: true, data: { table, preview } }
  } catch (error) {
    const detail = error instanceof InputError ? error.detail : { code: 'invalid' }
    return { ok: false, error: { ...detail, sheets } }
  }
}

export async function inspect(bytes: ArrayBuffer, format: Format, side: Side,
  selection?: TableSelection): Promise<ReadResult<Preview>> {
  const result = await openTable(bytes, format, side, selection)
  return result.ok ? { ok: true, data: result.data.preview } : result
}

export async function readTable(bytes: ArrayBuffer, format: Format, side: Side,
  selection: TableSelection): Promise<ReadResult<Table>> {
  const result = await openTable(bytes, format, side, selection)
  return result.ok ? { ok: true, data: result.data.table } : result
}
