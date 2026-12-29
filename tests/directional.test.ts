import { expect, test } from 'vitest'
import * as XLSX from 'xlsx'
import { goals } from '../src/goals'
import { defaults } from '../src/engine/model'
import { Session } from '../src/session'
import type { Action, Page } from '../src/protocol'
import { reason } from './fixtures/reasons'
import { rowsOf, measure } from './fixtures/workbooks'

// Record numbers include the header. A shares a lookup, B shares a main,
// C repeats on both sides, and trimming D collapses two distinct originals.
const ids = [
  ['A', 'B', 'C', 'D', 'A', 'E ', 'C', 'D ', '0', '', 'M', 'F', 'G', 'G'],
  ['B', 'F', 'C', 'A', 'D', 'C', 'B', 'E', '0', '', 'Z']
]
const headers = ['ID', 'Value', 'Hidden', 'Value']
const missing = '=1+2'
const inputs = ids.map((side, slot) => side.map((id, i) => [
  id, slot && id === 'A' ? '=2+3' : 'v' + i, 'omit-' + slot + '-' + i,
  slot && id === 'A' ? '' : slot && id === 'F' ? missing : 'w' + i
]))
const blank = headers.map(() => '')
const formats = ['matched', 'allMain', 'allLookup', 'full'] as const
const types = ['csv', 'xlsx'] as const

function file(grid: string[][], format: typeof types[number]) {
  if (format === 'csv') return new TextEncoder().encode(grid.map(r => r.join(',')).join('\n')).buffer
  const book = XLSX.utils.book_new()
  XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet(grid), 'Data')
  return XLSX.write(book, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer
}

for (const left of types) for (const right of types) {
  test('directional golden rows, reasons and selected fields · ' + left + '/' + right, async () => {
    const session = new Session()
    let revision = 0
    const send = async (action: Action) => (await session.handle({state:session.state, revision:++revision, action})).data
    const names = ['main.' + left + ' (main file)', 'lookup.' + right + ' (lookup file)']
    const headings = names.map(name => headers.map((h, i) => name + ' · ' + (i + 1) + ' · ' + h))
    const fields = (slot: number, n: number) => inputs[slot][n - 2] ?? blank
    const records = ids.map(side => side.map((_, i) => i + 2))
    const why = (slot: number, n: number) => {
      const tag = slot ? ['r','','d','l','c','d','r','','p','b','m'][n-2]
        : ['l','r','d','c','l','','d','c','p','b','m','','l','l'][n-2]
      return reason(tag,slot,false).map(s => s.replace('main.csv','main.'+left).replace('lookup.csv','lookup.'+right))
    }
    await send({kind:'goal',goal:'lookup'})
    for (const side of ['L','R'] as const) {
      const slot = side === 'L' ? 0 : 1
      const format = slot ? right : left
      await send({kind:'open',side,format,source:{name:(slot ? 'lookup.' : 'main.') + format},
        bytes:file([headers,...inputs[slot]],format)})
    }
    await send({kind:'rank'})
    const initial = (await send({kind:'confirm',columns:[0,0],selection:{fields:[3,1],missing}}) as Page).report!
    expect(initial.current.pairs).toBe(4)
    const save = async (action: Action) => {
      const bytes = await send(action)
      expect(bytes).toBeInstanceOf(Uint8Array)
      const sheets = XLSX.read(bytes).Sheets
      for (const sheet of Object.values(sheets)) {
        expect(Object.values(sheet).some(cell => cell?.f)).toBe(false)
      }
      return sheets
    }
    const before = await save({kind:'export',book:'lookup'})
    expect(rowsOf(before['Lookup result']).slice(1).map(r=>r[1])).toEqual([5,'','',6,5,'','','','','','',3,'',''])
    const draft = (await send({kind:'simulate',policy:{...defaults,enabled:['J02']}}) as Page).report!
    expect(draft.changes).toMatchObject({atRisk:[1,1],recovered:[1,1]})
    await send({kind:'apply',preview:draft.preview!,acknowledgeLoss:true})
    const mainPairs = [[2,5],[6,5],[7,9],[13,3]]
    const lookupPairs = [[3,2],[3,8],[7,9],[13,3]]
    const fullPairs = [[2,5],[3,2],[3,8],[6,5],[7,9],[13,3]]
    const unused = (pairs: number[][]) => records.map((side,slot) => side.filter(n => !pairs.some(p => p[slot] === n)))
    const exceptions = (pairs: number[][], selected = false) => unused(pairs).flatMap((side,slot) =>
      side.map(n => [names[slot],n,headings[slot][0],fields(slot,n)[0],...why(slot,n),
        ...fields(0,slot ? 0 : n),...fields(1,slot ? n : 0).filter((_,i)=>!selected || i===1 || i===3)]))
    const status = (l: number, r: number) => !l || !r ? why(l ? 0 : 1,l || r)[0] :
      l === 7 ? 'Matched after approved changes' : 'Exact match' +
        (r === 5 ? ' · Shared lookup row' : l === 3 ? ' · Shared main row' : '')
    const lookup = await save({kind:'export',book:'lookup'})
    expect(measure((await save({kind:'export',book:'audit'})).Summary,'Goal')[0]).toBe(goals.lookup.title)
    const result = rowsOf(lookup['Lookup result'])
    expect(result[0].slice(4)).toEqual([...headings[0],headings[1][1],headings[1][3]])
    expect(result.slice(1)).toEqual(records[0].map(l => {
      const r = mainPairs.find(p=>p[0]===l)?.[1] ?? 0
      const values = fields(1,r)
      return [l,r || '',status(l,r),l === 12 ? 'Yes' : 'No',...fields(0,l),
        ...(l === 12 ? [missing,missing] : [values[1],values[3]])]
    }))
    expect(rowsOf(lookup['Not merged']).slice(1)).toEqual(exceptions(mainPairs,true))
    for (const format of formats) {
      const page = (await send({kind:'goal',goal:format}) as Page).report!
      const pairs = format === 'full' ? fullPairs : format === 'allLookup' ? lookupPairs : mainPairs
      const [main,other] = unused(pairs)
      const order = format === 'allMain' ? records[0].map(l=>[l,pairs.find(p=>p[0]===l)?.[1] ?? 0])
        : format === 'allLookup' ? records[1].map(r=>[pairs.find(p=>p[1]===r)?.[0] ?? 0,r])
        : format === 'full' ? [...pairs,...main.map(l=>[l,0]),...other.map(r=>[0,r])] : pairs
      const expected = order.map(([l,r]) => [l || '',r || '',status(l,r),...fields(0,l),...fields(1,r)])
      const book = await save({kind:'export',book:'merged',format})
      expect(rowsOf(book.Merged).slice(1)).toEqual(expected)
      expect(rowsOf(book['Not merged']).slice(1)).toEqual(exceptions(pairs))
      expect(page.sample.rows).toEqual(expected.slice(0,5).map(row=>row.map(String)))
      expect(page.sample.count).toBe(expected.length)
      expect(page.current.pairs).toBe(pairs.length)
      expect(measure(book.Summary,'Approved pairs')[0]).toBe(pairs.length)
      expect(measure(book.Summary,'Not merged rows')[0]).toBe(main.length+other.length)
      expect(page.summaries.map(f=>f.code)).toEqual(expect.arrayContaining(['J10','J04','J13']))
      const audit = await save({kind:'export',book:'audit'})
      expect(measure(audit.Summary,'Goal')[0]).toBe(goals[format].title)
      expect(measure(audit.Summary,'Matching rule')[0]).not.toContain('Keep lookup order')
      expect(rowsOf(audit.Matched).slice(1)).toEqual(expected.filter(r=>r[0] && r[1]).sort((a,b)=>Number(a[0])-Number(b[0])))
    }
  })
}
