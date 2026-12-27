import Papa from 'papaparse'
import type { RowId, Side, Table } from '../engine/model'
import { checkSize, InputError, maxCells, maxColumns, maxRecords } from './types'
import type { Delimiter, TableSelection } from './types'

// Papa accepts some stray quotes as text. Validate the dialect and distinguish
// empty records from a single quoted empty field before parsing the values.
function scan(text: string, delimiter: Delimiter, header: number) {
  let quoted = false, closed = false, start = 0, field = 0, column = 1, record = 1
  let width = 0, newline: '\r' | '\n' | '\r\n' | undefined, cells = 0
  const empty = new Set<number>()
  const fail = (code: string) => { throw new InputError({ code, record, column }) }
  for (let i = 0; i <= text.length; ++i) {
    const c = text[i]
    if (quoted) {
      if (c === '"') {
        if (text[i + 1] === '"') ++i
        else { quoted = false; closed = true }
      }
      if (c === undefined) fail('quotes')
      continue
    }
    if (c === delimiter) {
      closed = false
      field = i + 1
      if (++column > maxColumns) fail('grid')
    } else if (c === '\r' || c === '\n' || c === undefined) {
      if (c === undefined && i === start) break
      if (i === start) empty.add(record)
      if (record === header) width = column
      if (record > header && column !== width && i !== start) fail('width')
      cells += record >= header ? width : column
      if (record > maxRecords || cells > maxCells) fail('grid')
      if (c) {
        const end = c === '\r' && text[i + 1] === '\n' ? '\r\n' : c
        if (newline && newline !== end) fail('newline')
        newline = end
        i += end.length - 1
      }
      start = field = i + 1
      record++
      column = 1
      closed = false
    } else if (closed) fail('quotes')
    else if (c === '"') {
      if (i !== field) fail('quotes')
      quoted = true
    }
  }
  if (record <= header + 1) fail('empty')
  checkSize(record - header, width)
  return { empty, width, count: record - 1, newline: newline ?? '\n' }
}

function parse(text: string, side: Side, header: number, delimiter: Delimiter): Table {
  const { empty, width, count, newline } = scan(text, delimiter, header)
  // Prefix a disposable record so a second, meaningful U+FEFF survives Papa's BOM handling.
  const result = Papa.parse<string[]>('x' + newline + text, {
    delimiter, newline, header: false, dynamicTyping: false, skipEmptyLines: false
  })
  if (result.errors.length) throw new InputError({ code: 'quotes', record: result.errors[0].row })
  const data = result.data.slice(1)
  if (text.endsWith(newline)) data.pop()
  if (data.length !== count) throw new InputError({ code: 'width' })
  const names = data[header - 1]
  const rows = data.slice(header).map((values, i) => {
    const record = i + header + 1
    const fields: string[] = empty.has(record) ? Array(width).fill('') : values
    if (fields.length !== width) throw new InputError({ code: 'width', record, column: fields.length })
    return { record, id: (side + ':' + record) as RowId, cells: fields.map(value => ({ kind: 'text' as const, value })) }
  })
  return { side, header, names, rows, delimiter }
}

export function csv(bytes: ArrayBuffer, side: Side, selection: TableSelection): Table {
  let text: string
  try { text = new TextDecoder('utf-8', { fatal: true }).decode(bytes) }
  catch { throw new InputError({ code: 'utf8' }) }
  if (text.includes('\0')) throw new InputError({ code: 'utf8' })
  const delimiter = selection.delimiter ?? Papa.parse<string[]>(text, {
    delimitersToGuess: [',', ';', '\t'], preview: 10
  }).meta.delimiter as Delimiter
  return parse(text, side, selection.header, delimiter)
}
