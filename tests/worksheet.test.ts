import * as XLSX from 'xlsx'
import { expect, test } from 'vitest'
import { baseline } from '../src/engine/match'
import { openTable } from '../src/io/read'
import { table } from './fixtures/tables'

// Replace the data row directly. A round trip through the writer would
// normalize the exact XML spelling or type we want to submit to the reader.
function worksheet(cells: string): ArrayBuffer {
  const book = XLSX.utils.book_new()
  XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet([['ID'], [1], ['retain']]), 'Data')
  const zip = XLSX.CFB.read(XLSX.write(book, { type: 'buffer' }), { type: 'buffer' })
  const part = XLSX.CFB.find(zip, '/xl/worksheets/sheet1.xml')
  const xml = Buffer.from(part.content).toString().replace(/<row r="2">.*?<\/row>/, '<row r="2">' + cells + '</row>')
  part.content = Buffer.from(xml)
  part.size = part.content.length
  return Uint8Array.from(XLSX.CFB.write(zip, { type: 'buffer', fileType: 'zip' })).buffer
}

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
