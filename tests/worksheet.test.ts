import * as XLSX from 'xlsx'
import { expect, test, vi } from 'vitest'
import { amountColumn } from '../src/io/amounts'
import { baseline } from '../src/engine/match'
import { suggest } from '../src/engine/suggest'
import { workbook, measure, ledgers } from './fixtures/workbooks'
import { openTable } from '../src/io/read'
import { raw } from '../src/view/html'
import { table } from './fixtures/tables'

// Replace the data row directly. A round trip through the writer would
// normalize the exact XML spelling or type we want to submit to the reader.
function worksheet(cells: string, finalCell?: string, bookSST = false): ArrayBuffer {
  const book = XLSX.utils.book_new()
  XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet([['ID'], [1], ['retain']]), 'Data')
  const zip = XLSX.CFB.read(XLSX.write(book, { type: 'buffer', bookSST }), { type: 'buffer' })
  const part = XLSX.CFB.find(zip, '/xl/worksheets/sheet1.xml')
  let xml = Buffer.from(part.content).toString().replace(/<row r="2">.*?<\/row>/, '<row r="2">' + cells + '</row>')
  if (finalCell) xml = xml.replace(/<row r="3">.*?<\/row>/, '<row r="3">' + finalCell + '</row>')
  part.content = Buffer.from(xml)
  part.size = part.content.length
  return Uint8Array.from(XLSX.CFB.write(zip, { type: 'buffer', fileType: 'zip' })).buffer
}

function relocateSheet(bytes: ArrayBuffer): ArrayBuffer {
  const zip = XLSX.CFB.read(Buffer.from(bytes), { type: 'buffer' })
  const part = XLSX.CFB.find(zip, '/xl/worksheets/sheet1.xml')
  zip.FullPaths[zip.FileIndex.indexOf(part)] = 'Root Entry/xl/records.xml'
  part.name = 'records.xml'
  for (const path of ['/xl/_rels/workbook.xml.rels', '/[Content_Types].xml']) {
    const meta = XLSX.CFB.find(zip, path)
    meta.content = Buffer.from(Buffer.from(meta.content).toString().replaceAll('worksheets/sheet1.xml', 'records.xml'))
    meta.size = meta.content.length
  }
  return Uint8Array.from(XLSX.CFB.write(zip, { type: 'buffer', fileType: 'zip' })).buffer
}

test.each([['1.5', false], ['1.5', true], ['2', false]] as const)('reject invalid shared-string reference %s (relocated %s)', async (index, moved) => {
  const source = worksheet('<c r="A2" t="s"><v>' + index + '</v></c>', '<c r="A3"><v>42</v></c>', true)
  const result = await openTable(moved ? relocateSheet(source) : source, 'xlsx', 'L')
  expect(result).toMatchObject({ ok: false, error: { code: 'fidelity' } })
})

test('worksheet checks follow the contents even when the workbook points to another XML path', async () => {
  const input = (n: string) => openTable(relocateSheet(worksheet('<c r="A2"><v>' + n + '</v></c>')), 'xlsx', 'L')
  expect(await input('42')).toMatchObject({ ok: true, data: { preview: { count: 2 } } })
  expect(await input('42x')).toMatchObject({ ok: false, error: { code: 'fidelity' } })
})

test.each(['#SPILL!', '#CALC!', '#N/A'])('include a trailing %s error in preview and audit using its original text', async error => {
  const result = await openTable(worksheet('<c r="A2"><v>42</v></c>', '<c r="A3" t="e"><v>' + error + '</v></c>'), 'xlsx', 'L')
  if (!result.ok) throw new Error(result.error.code)
  const { preview, table: left } = result.data
  expect(preview.count).toBe(2)
  expect(raw(preview.sample[1].cells[0])).toBe(error)
  const tables = [left, table('R', [42, error])] as const
  const columns = [0, 0] as const
  const b = baseline(tables, columns)
  expect(b.pairs).toEqual([['L:2', 'R:2']])
  expect(b.rows[1]).toMatchObject({ outcome: 'excluded', projection: { id: 'L:3', original: { kind: 'error' } } })
  const sheets = XLSX.read(workbook({ tables, columns, baseline: b, approved: b, ranking: suggest(tables) })).Sheets
  const { main: Left } = ledgers(sheets)
  expect(measure(sheets.Summary, 'Accounted rows')[0]).toBe(2)
  expect([Left.A3.v, Left.C3.v, Left.D3.v, Left.I3.v, Left.O3.v]).toEqual([3, error, error, 'Excluded', error])
})

test.each([
  ['native date', '<c r="A2" t="d"><v>2024-01-01T00:00:00Z</v></c>', 45292],
  ['data table cache', '<c r="A2"><f t="dataTable" ref="A2" r1="B1"/><v>42</v></c>', 42],
  ['rounded fraction', '<c r="A2"><v>999999999999999.01</v></c>', 999999999999999],
  ['invalid numeric suffix', '<c r="A2"><v>42x</v></c>', 42]
] as const)('%s cannot pass for an ordinary integer ID', async (_, cells, id) => {
  const result = await openTable(worksheet(cells), 'xlsx', 'L')
  if (!result.ok) {
    expect(result.error.code).toBe('fidelity')
    return
  }
  const snapshot = baseline([result.data.table, table('R', [id, 'retain'])], [0, 0])
  expect(snapshot.pairs).toEqual([['L:3', 'R:3']])
  expect(snapshot.rows[0].outcome).toBe('excluded')
})

test('decimal shifts that genuinely represent integers still match', async () => {
  const result = await openTable(worksheet('<c r="A2"><v>4200.00E-2</v></c>'), 'xlsx', 'L')
  expect(result).toMatchObject({ ok: true, data: { table: { rows: [
    { cells: [{ kind: 'number', value: 42 }] }, { id: 'L:3' }
  ] } } })
})

test.each([
  ['str', '<v>&amp;lt;</v>', '&lt;', '<'],
  ['str', '<v>_x005F_x0041_</v>', '_x0041_', 'A'],
  ['inlineStr', '<is><t>&#128512;</t></is>', '😀', '\uf600'],
  ['inlineStr', '<is><r><t>_x00</t></r><r><t>41_</t></r></is>', '_x0041_', 'A']
])('%s preserves the literal ID in %s or refuses the workbook', async (type, field, original, other) => {
  const result = await openTable(worksheet('<c r="A2" t="' + type + '">' + field + '</c>'), 'xlsx', 'L')
  if (!result.ok) {
    expect(result.error.code).toBe('fidelity')
    return
  }
  expect(result.data.table.rows[0].cells[0].value).toBe(original)
  expect(baseline([result.data.table, table('R', [other])], [0, 0]).pairs).toEqual([])
})

test('plain UTF-8, rich text and single-pass shared string escapes stay usable', async () => {
  const rich = '<is><r><t>R&amp;D</t></r><r><t>😀</t></r></is>'
  const input = await openTable(worksheet('<c r="A2" t="inlineStr">' + rich + '</c>'), 'xlsx', 'L')
  if (!input.ok) throw new Error(input.error.code)
  expect(input.data.table.rows[0].cells[0].value).toBe('R&D😀')
  const book = XLSX.utils.book_new()
  XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet([['ID'], ['_x005F_x0041_'], ['&lt;']]), 'Data')
  const shared = await openTable(XLSX.write(book, { type: 'array', bookSST: true }), 'xlsx', 'R')
  if (!shared.ok) throw new Error(shared.error.code)
  expect(shared.data.table.rows.map(row => row.cells[0].value)).toEqual(['_x0041_', '&lt;'])
})

test.each([
  ['duplicate address', '<c r="A2"><v>81</v></c><c r="A2"><v>42</v></c>'],
  ['wrong parent row', '<c r="A4"><v>42</v></c>'],
  ['skipped ID after line break', '<c\n r="A2" t="str"><v>retain</v></c>'],
  ['duplicate row', '<c r="A2"><v>81</v></c></row><row r="2"><c r="B2"><v>42</v></c>']
])('stop before ranking when SheetJS could lose a source coordinate (%s)', async (_, cells) => {
  const result = await openTable(worksheet(cells), 'xlsx', 'L')
  expect(result).toMatchObject({ ok: false, error: { code: 'archive' } })
})

function withDescriptor(mismatch: boolean): ArrayBuffer {
  const bytes = Buffer.from(worksheet('<c r="A2"><v>42</v></c>'))
  const end = bytes.length - 22
  const directory = bytes.readUInt32LE(end + 16)
  const last = bytes.lastIndexOf(Buffer.from('PK\x01\x02'))
  const local = bytes.readUInt32LE(last + 42)
  bytes[local + 6] |= 8
  bytes[last + 8] |= 8
  const descriptor = Buffer.concat([Buffer.from('PK\x07\x08'), bytes.subarray(last + 16, last + 28)])
  if (mismatch) descriptor[8] ^= 1
  bytes.writeUInt32LE(directory + descriptor.length, end + 16)
  return Uint8Array.from(Buffer.concat([bytes.subarray(0, directory), descriptor, bytes.subarray(directory)])).buffer
}

test('reject inconsistent ZIP data descriptors without logging file-derived sizes', async () => {
  const log = vi.spyOn(console, 'error').mockImplementation(() => {})
  try {
    const result = await openTable(withDescriptor(true), 'xlsx', 'L')
    expect(log.mock.calls.length).toBe(0)
    expect(result).toMatchObject({ ok: false, error: { code: 'archive' } })
    expect((await openTable(withDescriptor(false), 'xlsx', 'L')).ok).toBe(true)
  } finally { log.mockRestore() }
})

test.each([
  ['comment splits an integer ID', '<v>4<!-- note -->2</v>'],
  ['second stored value', '<v>4</v><v>2</v>'],
  ['commented-out cell', '<v>42</v>']
])('reject ambiguous worksheet XML before it can introduce a false pair · %s', async (label, value) => {
  const cell = '<c r="A2">' + value + '</c>'
  const bytes = worksheet(label === 'commented-out cell' ? '<!--' + cell + '-->' : cell)
  const result = await openTable(bytes, 'xlsx', 'R')
  if (result.ok) {
    const snapshot = baseline([table('L', [4, 42]), result.data.table], [0, 0])
    expect(snapshot.pairs).toEqual([])
  } else expect(result.error.code).toBe('fidelity')
})

test('a spaced end tag must not turn a payment into a skipped blank', async () => {
  const bytes = worksheet('<c r="A2"><v>42</v ></c>', '<c r="A3"><v>20</v></c>')
  const result = await openTable(bytes, 'xlsx', 'R')
  if (!result.ok) return expect(result.error.code).toBe('fidelity')
  const { profile } = await amountColumn(result.data.table, bytes, 0)
  expect(profile).toEqual({ number: 2, blank: 0, invalid: 0 })
})

function styledDate(path: string, from: string, to: string) {
  const book = XLSX.utils.book_new()
  const sheet = XLSX.utils.aoa_to_sheet([['ID'], [42]])
  sheet.A2.z = 'm/d/yy'
  XLSX.utils.book_append_sheet(book, sheet, 'Data')
  const zip = XLSX.CFB.read(XLSX.write(book, { type: 'buffer' }), { type: 'buffer' })
  const part = XLSX.CFB.find(zip, '/xl/' + path + '.xml')
  const xml = Buffer.from(part.content).toString()
  expect(xml).toContain(from)
  part.content = Buffer.from(xml.replace(from, to))
  part.size = part.content.length
  return Uint8Array.from(XLSX.CFB.write(zip, { type: 'buffer', fileType: 'zip' })).buffer
}

test('an ordinary built-in date style stays readable and ineligible', async () => {
  const bytes = styledDate('worksheets/sheet1', 's="1"', 's="1"')
  const result = await openTable(bytes, 'xlsx', 'R')
  expect(result).toMatchObject({ ok: true, data: { table: { rows: [{ cells: [{ kind: 'date' }] }] } } })
})

test.fails.each([
  ['worksheets/sheet1', 's="1"', 's="01"'],
  ['worksheets/sheet1', 's="1"', 's=\n"1"'],
  ['worksheets/sheet1', 's="1"', 's="99"'],
  ['styles', 'numFmtId="14"', 'numFmtId=\n"14"'],
  ['styles', '<xf numFmtId="14"', '<xf\tnumFmtId="14"']
])('a lost date style cannot create a pair or payment · %s %s to %j', async (path, from, to) => {
  const bytes = styledDate(path, from, to)
  const result = await openTable(bytes, 'xlsx', 'R')
  if (!result.ok) return expect(result.error.code).toBe('fidelity')
  const { pairs } = baseline([table('L', [42]), result.data.table], [0, 0])
  const { profile } = await amountColumn(result.data.table, bytes, 0)
  expect({ pairs, profile }).toEqual({ pairs: [], profile: { number: 0, blank: 0, invalid: 1 } })
})

test('numeric evidence follows the relocated relationship and rejects a fraction rounded during parsing', async () => {
  const bytes = relocateSheet(worksheet('<c r="A2"><v>2.5E-1</v></c>', '<c r="A3"><v>0.100000000000000001</v></c>'))
  const input = await openTable(bytes,'xlsx','R')
  if (!input.ok) throw new Error('fixture')
  const result = await amountColumn(input.data.table,bytes,0)
  expect([...result.tokens]).toEqual([[2,'2.5E-1'],[3,'0.100000000000000001']])
  expect(result.profile).toEqual({number:1,invalid:1,blank:0})
})
