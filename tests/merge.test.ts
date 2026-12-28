import { expect, test } from 'vitest'
import { defaults, rules, type Policy, type Tables } from '../src/engine/model'
import { baseline, evaluate } from '../src/engine/match'
import { assertProjection, projectMerge, type Projection } from '../src/engine/merge'
import { suggest } from '../src/engine/suggest'
import { explain, fileLabel, tabName, columnName } from '../src/labels'
import { tables } from './fixtures/tables'
import { reason, files } from './fixtures/reasons'
import { workbook, rowsOf, ledgers } from './fixtures/workbooks'
import * as XLSX from 'xlsx'

function run(data: Tables, policy: Policy = defaults) {
  const columns = [0, 0] as const
  const base = baseline(data, columns)
  return { tables: data, columns, baseline: base, approved: evaluate(data, columns, base, policy) }
}

test('all four projections independently partition IDs for all 64 rule combinations and two lists', () => {
  const data = tables([42, 'z\u200b', 'a\u00a0b', ' c', 'D', '007', '0', 'X', 'N', 'N', 'M', 'M', null],
    ['X', '0', '7', 'd', 'c', 'a b', 'z', '42', 'N', 'M', 'M', 'extra'])
  for (let mask = 0; mask < 64; mask++) for (const placeholders of [defaults.placeholders, []]) {
    const enabled = rules.filter((_, i) => mask & (1 << i))
    const job = run(data, { enabled, placeholders })
    const expected = [2, 3, 4, 5, 6, 7, 8, 9].filter((n, i) =>
      n === 9 || (n === 8 ? !placeholders.length : mask & (1 << i)))
    for (const format of ['matched', 'allMain', 'allLookup', 'full'] as const) {
      const { merged, exceptions } = projectMerge(job, format)
      const main = data[0].rows.map(r => r.record), lookup = data[1].rows.map(r => r.record)
      const pairs = expected.map(n => [n, 11-n])
      if (format !== 'allLookup') pairs.push([10,10],[11,10])
      const order = format === 'matched' ? pairs :
        format === 'allMain' ? main.map(n => [n, pairs.find(p=>p[0]===n)?.[1]]) :
        format === 'allLookup' ? lookup.map(n => [expected.includes(11-n) ? 11-n : undefined, n]) :
        [...pairs, ...main.filter(n => !pairs.some(p=>p[0]===n)).map(n => [n,undefined]),
          ...lookup.filter(n => !pairs.some(p=>p[1]===n)).map(n => [undefined,n])]
      expect(merged.map(r => [r.main?.row.record,r.lookup?.row.record])).toEqual(order)
      expect(exceptions.map(e => e.row.id)).toEqual(data.flatMap((t, i) =>
        t.rows.filter(r => !pairs.some(p=>p[i]===r.record)).map(r => r.id)))
    }
  }
})

test('same-count loss replaces endpoints, and collision attribution follows the collapsing file', () => {
  const main = ['07', '7', '003', 'X'], lookup = ['7', '3', 'X']
  for (const reverse of [false, true]) {
    const job = run(reverse ? tables(lookup, main) : tables(main, lookup), { ...defaults, enabled: ['J07'] })
    const output = projectMerge(job, 'allMain')
    expect(job.baseline.pairs).toEqual(reverse ? [['L:2','R:3'],['L:4','R:5']] : [['L:3','R:2'],['L:5','R:4']])
    expect(output.merged.map(r => r.lookup?.row.record)).toEqual(reverse ? [undefined, 4, 5] : [undefined, undefined, 3, 4])
    expect(output.exceptions.map(e => e.exception)).toEqual(Array(3).fill({ reason: 'collision', affected: [Number(reverse)] }))
  }
})

test('unknown exclusions, forged sources, repeated, missing, reordered and switched endpoints fail closed', () => {
  const job = run(tables(['A','B','-','C'], ['B','A','Z']))
  for (const format of ['matched', 'allMain', 'allLookup', 'full'] as const) {
    const broken = (edit: (p: Projection) => void) => {
      const p = projectMerge(job, format)
      edit(p)
      expect(() => assertProjection(job, format, p)).toThrow('accounting')
    }
    broken(p => { p.merged.pop() })
    broken(p => { p.merged[0] = p.merged[1] })
    broken(p => { p.merged.reverse() })
    broken(p => { p.merged[0].main = { ...p.merged[0].main!, row: tables(['A'], []).at(0)!.rows[0] } })
    broken(p => { [p.merged[0].lookup, p.merged[1].lookup] = [p.merged[1].lookup, p.merged[0].lookup] })
    broken(p => { p.exceptions[0] = p.exceptions[1] })
    broken(p => { p.exceptions[0].exception = { reason: 'boolean', affected: [0] } })
    broken(p => { p.ledgers[1].reverse() })
    if (format === 'allMain') broken(p => { p.merged[2].lookup = p.ledgers[1][2] })
  }
  job.approved.rows[2].projection.excluded = 'unknown'
  expect(() => projectMerge(job, 'matched')).toThrow('accounting')
})

test('first exclusion, collision, repeat and singleton precedence with reasons and actions', () => {
  const job = run(tables([{ kind:'error', value:42, formula:'A2' }, { kind:'error', value:42 }, '#N/A',
    { kind:'date', value:1 }, { kind:'boolean', value:true }, 1e15, { kind:'unsupported', value:null },
    '\u200b', '1e2', '00', 'A','A','B','B','07','7','C ','Z', { kind:'number', value:123, display:'1.23E2' }],
  ['B','B','7','7','C','Z','Z',123]), { ...defaults, enabled:['J07'] })
  const p = projectMerge(job, 'allMain')
  const expected = ['formula','error','placeholder','date','boolean','unsafe','unsupported','blank','exponent',
    'placeholder','repeat','repeat','both','both','collision','collision','miss','repeat']
  expect(p.ledgers[0].map(e => e.exception?.reason)).toEqual([...expected, undefined])
  const names = ['a.csv (main file)', 'b.csv (lookup file)']
  for (const e of p.exceptions) {
    const [why, action, files] = explain(e.exception!, names)
    expect(why.endsWith('.') && action.endsWith('.') && files.includes('file)')).toBe(true)
  }
  expect(explain(p.ledgers[0][17].exception!, names)[0]).toBe('This ID occurs more than once in b.csv (lookup file).')
})

test('closed exception copy and affected file for each original record in both directions', () => {
  const left = [
    { kind: 'error', value: '#N/A', formula: 'NA()' }, { kind: 'number', value: null, formula: '1+1' },
    { kind: 'error', value: '#N/A' }, { kind: 'date', value: 45000 }, { kind: 'boolean', value: false },
    1e15, { kind: 'unsupported', value: null }, '\u200b', '#N/A', '1e2', '00',
    'A', 'A', 'B', 'B', '07', '7', 'C ', 'Z', '08', '8', { kind: 'number', value: 123, display: '1.23E2' }
  ] as const
  const right = ['B', 'B', '7', '7', 'C', 'Z', 'Z', '008', '8', 123]
  for (const reverse of [false, true]) {
    const job = run(reverse ? tables(right, [...left]) : tables([...left], right), { ...defaults, enabled: ['J07'] })
    const expected = ['ffxtvnubpepllddccmrCC', 'ddccmrrCC']
    if (reverse) expected.reverse()
    const audit = XLSX.read(workbook({ ...job, ranking: suggest(job.tables) })).Sheets
    const ledger = ledgers(audit)
    const original = expected.flatMap((codes, slot) => {
      const rows = rowsOf(slot ? ledger.lookup : ledger.main).slice(1)
      expect(rows.at(-1)!.slice(8, 13)).toEqual(['Exact match', expected[1 - slot].length + 2, '', '', ''])
      return [...codes].map((code, i) => {
        const copy = reason(code, slot, reverse)
        if (reverse && code === 'r') expect(rows[i][8]).toContain('Shared lookup row')
        else expect(rows[i].slice(10, 13)).toEqual(copy)
        return [files[slot], i + 2, ...copy]
      })
    })
    for (const format of ['matched', 'allMain', 'allLookup', 'full'] as const) {
      const shared = format === 'full' || (format === 'allLookup') !== reverse
      const exceptions = original.filter(r=>!shared || (r[0] === files[Number(reverse)] ? r[1] !== 20 : ![7,8].includes(Number(r[1]))))
      const book = XLSX.read(workbook({ ...job, ranking: suggest(job.tables) }, { book: 'merged', format }))
      expect(rowsOf(book.Sheets['Not merged']).slice(1).map(r => [...r.slice(0, 2), ...r.slice(4, 7)]))
        .toEqual(exceptions)
      if (format === 'allLookup' || format === 'full') {
        const rows = rowsOf(book.Sheets.Merged).slice(1)
        expect(rows.filter(r => !(r[0] && r[1])).map(r => [r[0] ? files[0] : files[1],r[0] || r[1],r[2]]))
          .toEqual(exceptions.filter(r => format === 'full' || r[0] === files[1]).map(r => r.slice(0,3)))
        for (const row of rows) {
          if (!row[0]) expect(row.slice(3,3+job.tables[0].names.length).every(v => v === '')).toBe(true)
          if (!row[1]) expect(row.slice(3+job.tables[0].names.length).every(v => v === '')).toBe(true)
        }
      }
      if (format === 'allMain') {
        expect(rowsOf(book.Sheets.Merged).slice(1).filter(r=>!r[1]).map(r => r[2]))
          .toEqual(exceptions.filter(r => r[0] === files[0]).map(r => r[2]))
      }
    }
  }
})

test('display and tab labels keep roles, safe boundaries, extension and column position', () => {
  const source = { name: 'C:\\folder\\' + 'x'.repeat(19) + '😀' + 'a'.repeat(32) + '.xlsx' }
  expect(fileLabel(source, 0)).toBe('x'.repeat(19) + '…' + 'a'.repeat(14) + '.xlsx (main file)')
  expect(fileLabel({ name:'x\u202e\n.csv' }, 1)).toBe('x[U+202E][U+000A].csv (lookup file)')
  for (const slot of [0,1] as const) {
    const name = tabName(source, slot)
    expect(name.length).toBeLessThanOrEqual(31)
    expect(name.endsWith('.xlsx')).toBe(true)
    expect(tabName({ name:"'A[]:*?_x0041_.csv" }, slot)).not.toMatch(/['[:*?\]]|_x0041_/)
  }
  expect(columnName('  ', 1)).toBe('2 · (blank)')
})

test('singleton counts include unshared IDs and follow the exact or tentative index', () => {
  expect(suggest(tables(['a','a','b','c','-'], ['b','d','e','f','f'])).exact[0].singletons).toEqual([2,3])
  expect(suggest(tables([' a',' c',' c','-'], ['a','d'])).tentative[0].singletons).toEqual([1,2])
})
