import * as XLSX from 'xlsx'
import { expect, test } from 'vitest'
import { baseline } from '../src/engine/match'
import { suggest } from '../src/engine/suggest'
import { workbook } from '../src/io/export'
import { readTable } from '../src/io/read'
import { measure, rowsOf, sources } from './fixtures/workbooks'
import { tables } from './fixtures/tables'

function checkPackage(bytes: Uint8Array) {
  const book = XLSX.read(bytes, { cellStyles: true })
  const zip = XLSX.CFB.read(bytes, { type: 'buffer' })
  const xml = (part: string) => Buffer.from(XLSX.CFB.find(zip, '/xl/' + part + '.xml')!.content).toString('utf8')
  expect(zip.FullPaths.some((path: string) => /externalLinks|vbaProject|\.bin$/i.test(path))).toBe(false)
  for (const part of zip.FileIndex) {
    if (part.name.endsWith('.rels')) expect(Buffer.from(part.content).toString()).not.toContain('TargetMode="External"')
  }
  const styles = xml('styles')
  expect(styles).toContain('<cellXfs count="11">')
  expect(styles).toContain('rgb="FFFFFFFF"')
  expect(styles).toContain('rgb="FF006858"')
  expect(styles.match(/wrapText="1"/g)).toHaveLength(10)
  const filters: string[] = []
  for (const [i, name] of book.SheetNames.entries()) {
    const sheet = book.Sheets[name]
    const content = xml('worksheets/sheet' + (i + 1))
    expect(content).not.toMatch(/<f\b|<hyperlink\b/)
    for (const [ref, cell] of Object.entries(sheet)) {
      if (ref.startsWith('!')) continue
      expect(cell.f ?? cell.l).toBeUndefined()
      if (typeof cell.v === 'string') expect(cell.t).toBe('s')
    }
    const { e } = XLSX.utils.decode_range(sheet['!ref']!)
    expect(sheet['!cols']).toHaveLength(e.c + 1)
    expect(sheet['!cols']!.every(col => col.width! > 0)).toBe(true)
    if (i === 0) {
      expect(content).toContain('<c s="3" r="A1" t="s">')
      continue
    }
    expect(content).toContain('<pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/>')
    for (const row of content.matchAll(/<row r="(\d+)">([^]*?)<\/row>/g)) {
      const cells = [...row[2].matchAll(/<c s="(\d+)"/g)]
      expect(cells).toHaveLength(e.c + 1)
      expect(cells.every((c,j) => {
        const cell = sheet[XLSX.utils.encode_col(j)+row[1]]
        return c[1] === (row[1] === '1' ? '2' : cell.t === 'n' ? Number.isInteger(cell.v) ? '7' : '8' : '1')
      })).toBe(true)
    }
    if (!e.r) {
      expect(content).not.toContain('<autoFilter')
      continue
    }
    const end = XLSX.utils.encode_col(e.c) + (e.r + 1)
    expect(content).toContain('<autoFilter ref="A1:' + end + '"/>')
    const tab = name.includes(' ') ? '&apos;' + name + '&apos;' : name
    filters.push('<definedName name="_xlnm._FilterDatabase" localSheetId="' + i + '">' +
      tab + '!$A$1:$' + XLSX.utils.encode_col(e.c) + '$' + (e.r + 1) + '</definedName>')
  }
  expect(xml('workbook').match(/<definedName\b[^]*?<\/definedName>/g)).toEqual(filters)
  return book
}

test('50 columns per file, identical long hostile names and literal headers and data through all three packages', async () => {
  const name = '=A[1]:?*<&>"\u0001\u202e' + 'z'.repeat(190) + '_x0041_.xlsx'
  const labels = ['main', 'lookup'].map(role => name.slice(0, 20).replace('\u0001', '[U+0001]')
    .replace('\u202e', '[U+202E]') + '…' + name.slice(-19) + ' (' + role + ' file)')
  const headings = ['ID', 'ID', '', ' ', '=1+1', '+SUM(A1)', '-42', '@SUM(A1)', 'Status', 'x'.repeat(16000)]
  while (headings.length < 50) headings.push('ID')
  const values = (id: string, side: string) => headings.map((_, i) =>
    i === 49 ? id : ['=1+1', '+123', '-42', '@SUM(A1)', '_x0041_', '<a>&', 'https://example.invalid'][i] ?? side + i)
  const main = [values('X', 'a'), values('=2+2', 'b')]
  const lookup = [values('@A1', 'c'), values('X', 'd')]
  const input = async (side: 'L' | 'R', rows: string[][]) => {
    const book = XLSX.utils.book_new()
    // Encode literal Excel escape sequences in the source, before the app reads it.
    const source = rows.map(row => row.map(v => v === '_x0041_' ? '_x005F_x0041_' : v))
    const sheet = XLSX.utils.aoa_to_sheet([['Preamble'], headings, ...source])
    sheet['!rows'] = [{}, {}, { hidden: true }]
    XLSX.utils.book_append_sheet(book, sheet, 'Projects')
    const bytes = XLSX.write(book, { type: 'array', bookSST: true, cellStyles: true })
    const result = await readTable(bytes, 'xlsx', side, { header: 2 })
    if (!result.ok) throw new Error(result.error.code)
    return result.data
  }
  const data = [await input('L', main), await input('R', lookup)] as const
  const columns = [49, 49] as const
  const base = baseline(data, columns)
  const run = { tables: data, columns, baseline: base, approved: base, ranking: suggest(data) }
  const fields = labels.map(label => headings.map((h, i) => label + ' · ' + (i + 1) + ' · ' + (h.trim() ? h : '(blank)')))
  for (const download of [{ book: 'audit' }, { book: 'merged', format: 'matched' }, { book: 'merged', format: 'allMain' }] as const) {
    const book = checkPackage(workbook(run, [{ name }, { name }], download))
    const { Summary, Matched, Merged } = book.Sheets
    expect(measure(Summary, 'Original basename').slice(0, 2)).toEqual([name, name])
    expect(measure(Summary, 'File label').slice(0, 2)).toEqual(labels)
    expect(measure(Summary, 'Matching column').slice(0, 2)).toEqual(fields.map(f => f[49]))
    expect(rowsOf(Summary).slice(-100)).toEqual(labels.flatMap(label =>
      headings.map((h, i) => [label, i + 1, h, i === 49 ? 'Yes' : 'No'])))
    const pairs = rowsOf(Matched ?? Merged)
    expect(pairs[0].slice(3)).toEqual(fields.flat())
    expect(new Set(pairs[0]).size).toBe(103)
    expect(pairs[1]).toEqual([3, 4, 'Exact match', ...main[0], ...lookup[1]])
    if (Matched) {
      const tabs = book.SheetNames.slice(2, 4)
      expect(measure(Summary, 'Source tab').slice(0, 2)).toEqual(tabs)
      for (const [i, tab] of tabs.entries()) {
        expect(tab.length).toBeLessThanOrEqual(31)
        expect(tab).toMatch(/^(Main|Lookup) · [\w.-]+…[\w.-]+\.xlsx$/)
        expect(rowsOf(book.Sheets[tab]).map(r => r.slice(14))).toEqual([fields[i], ...(i ? lookup : main)])
      }
    } else {
      const exceptions = rowsOf(book.Sheets['Not merged'])
      expect(exceptions[0].slice(7)).toEqual(fields.flat())
      const blank = Array(50).fill('')
      expect(exceptions[1].slice(7)).toEqual([...main[1], ...blank])
      expect(exceptions[2].slice(7)).toEqual([...blank, ...lookup[0]])
      if (pairs.length === 3) expect(pairs[2].slice(3)).toEqual([...main[1], ...blank])
    }
  }
})

test('full field labels enforce the Excel limit including role, position and separators', () => {
  const columns = [0, 0] as const
  const prefix = 'main.csv (main file) · 1 · '
  for (const extra of [0, 1]) {
    const data = tables(['X'], ['X'])
    const header = 'h'.repeat(32767 - prefix.length + extra)
    const base = baseline(data, columns)
    const run = { tables: [{ ...data[0], names: [header] }, data[1]] as const, columns,
      baseline: base, approved: base, ranking: suggest(data) }
    for (const download of [{ book: 'audit' }, { book: 'merged', format: 'matched' }] as const) {
      const write = () => workbook(run, sources, download)
      if (extra) expect(write).toThrow('output')
      else expect(measure(XLSX.read(write()).Sheets.Summary, 'Matching column')[0]).toBe(prefix + header)
    }
  }
})
