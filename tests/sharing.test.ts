import { readFileSync } from 'node:fs'
import * as XLSX from 'xlsx'
import { test, expect } from 'vitest'
import { baseline, evaluate, assertAccounted } from '../src/engine/match'
import { compare } from '../src/engine/simulate'
import { assertProjection, projectMerge } from '../src/engine/merge'
import { defaults, rules } from '../src/engine/model'
import { Session } from '../src/session'
import type { Action, Page } from '../src/protocol'
import { rowsOf, measure } from './fixtures/workbooks'
import { tables } from './fixtures/tables'

const columns = [0,0] as const

test('transactions and master · share only a unique answer, mirror by goal, preview and Undo', async () => {
  const s = new Session()
  let revision = 0
  const send = async (action: Action) => (await s.handle({state:s.state,revision:++revision,action})).data
  await send({kind:'goal',goal:'lookup'})
  for (const side of ['L','R'] as const) {
    const name = 'transactions-'+side+'.csv'
    await send({kind:'open',side,format:'csv',source:{name},
      bytes:new Uint8Array(readFileSync('tests/fixtures/golden/'+name)).buffer})
  }
  await send({kind:'rank'})
  const first = await send({kind:'confirm',columns,selection:{fields:[1],missing:'missing'}}) as Page
  expect(first.report!.current.exact).toEqual([2,1])
  expect(first.report!.summaries.find(f=>f.code==='J10')!.examples[0].note).toContain('appears 2 times')
  const preview = await send({kind:'simulate',policy:{...defaults,enabled:['J02']}}) as Page
  expect(preview.report!.changes!.recovered).toEqual([2,1])
  expect(await send({kind:'export',book:'lookup'})).toHaveProperty('failure')
  await send({kind:'apply',preview:preview.report!.preview!,acknowledgeLoss:false})
  const book = XLSX.read(await send({kind:'export',book:'lookup'})).Sheets
  const result = rowsOf(book['Lookup result']).slice(1)
  expect(result.map(r=>[r[0],r[1],r.at(-1)])).toEqual([[2,3,'20'],[3,'',''],[4,3,'20'],[5,'',''],[6,'',''],[7,7,'40'],[8,7,'40'],[9,'','']])
  expect(result.filter(r=>r[1]).every(r=>String(r[2]).includes('Shared lookup row'))).toBe(true)
  for (const format of ['matched','allMain','allLookup','full'] as const) {
    const page = await send({kind:'goal',goal:format}) as Page
    const data = XLSX.read(await send({kind:'export',book:'merged',format})).Sheets
    const rows = rowsOf(data.Merged).slice(1)
    const pairs = rows.filter(r=>r[0] && r[1])
    const expected = [[2,3],[4,3],[7,7],[8,7]]
    if (format==='full') expected.splice(1,0,[3,2],[3,4])
    expect(pairs.map(r=>r.slice(0,2))).toEqual(format==='allLookup' ? [[3,2],[3,4]] : expected)
    expect(page.report!.sample.count).toBe(rows.length)
    expect(measure(data.Summary,'Approved pairs')[0]).toBe(pairs.length)
    const unused = rowsOf(data['Not merged']).slice(1)
    for (const side of [0,1]) {
      const ids = new Set(pairs.map(r=>r[side]))
      const rest = unused.filter(r=>String(r[0]).includes(side?'lookup file':'main file')).map(r=>r[1])
      expect([...ids,...rest].sort()).toEqual(Array.from({length:8-side},(_,i)=>i+2))
    }
    const audit = XLSX.read(await send({kind:'export',book:'audit'})).Sheets
    expect(rowsOf(audit.Matched).slice(1)).toEqual(pairs)
  }
  expect(await send({kind:'undo'})).toMatchObject({report:{current:{exact:[3,3],cleaned:[0,0]}}})
})

test('a collapsed answering key removes both shared pairs until Undo, even across goals', async () => {
  const s = new Session()
  let revision = 0
  const send = async (action: Action) => (await s.handle({state:s.state,revision:++revision,action})).data
  await send({kind:'goal',goal:'lookup'})
  for (const side of ['L','R'] as const) {
    const csv = side === 'L' ? 'ID\n7\n7' : 'ID,answer\n7,first\n07,other'
    await send({kind:'open',side,format:'csv',source:{name:'test.csv'},bytes:new TextEncoder().encode(csv).buffer})
  }
  await send({kind:'rank'})
  const initial = await send({kind:'confirm',columns,selection:{fields:[1],missing:'missing'}}) as Page
  expect(initial.report!.current.exact).toEqual([2,1])
  const draft = (await send({kind:'simulate',policy:{...defaults,enabled:['J07']}}) as Page).report!
  expect(draft.changes).toMatchObject({atRisk:[2,1],pairCounts:{atRisk:2}})
  const apply = (acknowledgeLoss:boolean) => send({kind:'apply',preview:draft.preview!,acknowledgeLoss})
  expect(await apply(false)).toMatchObject({failure:{code:'loss'}})
  expect(await apply(true)).toMatchObject({report:{current:{pairs:0,ambiguous:[2,2]}}})
  const lookup = XLSX.read(await send({kind:'export',book:'lookup'})).Sheets
  expect(rowsOf(lookup['Lookup result']).slice(1).map(r=>[r[0],r[1],r[3],r.at(-1)])).toEqual([[2,'','No',''],[3,'','No','']])
  for (const goal of ['matched','allMain','allLookup','full'] as const) {
    expect(await send({kind:'goal',goal})).toMatchObject({report:{current:{pairs:0,ambiguous:[2,2]}}})
    const book = XLSX.read(await send({kind:'export',book:'merged',format:goal})).Sheets
    expect(rowsOf(book.Merged).slice(1).filter(r=>r[0] && r[1])).toEqual([])
    expect(rowsOf(book['Not merged']).slice(1).map(r=>r[1])).toEqual([2,3,2,3])
  }
  expect(await send({kind:'undo'})).toMatchObject({report:{current:{exact:[2,1]}}})
  const restored = XLSX.read(await send({kind:'export',book:'audit'})).Sheets
  expect(rowsOf(restored.Matched).slice(1).map(r=>r.slice(0,2))).toEqual([[2,2],[3,2]])
})

test('complete opposite identities block a switch, detect lost shared keys and reject a forged use', () => {
  const data = tables(['ab','ab'],['AB','ab '])
  const base = baseline(data,columns)
  const approved = evaluate(data,columns,base,{...defaults,enabled:['J09']})
  expect(approved.pairs).toEqual([['L:2','R:2'],['L:3','R:2']])
  expect(compare(approved,evaluate(data,columns,base,{...defaults,enabled:['J02']})).switches).toEqual(['L:2','L:3'])
  expect([...compare(approved,base).changes.values()]).toEqual(['atRisk','atRisk','atRisk','unresolved'])
  const run = {tables:data,columns,baseline:base,approved}
  const output = projectMerge(run,'allMain')
  output.merged[1].lookup = output.ledgers[1][1]
  expect(()=>assertProjection(run,'allMain',output)).toThrow('accounting')
  expect(()=>assertAccounted(data,{...approved,pairs:[approved.pairs[0],approved.pairs[0]]})).toThrow('accounting')
})

test('every mask balances unique source rows, shared uses and losses including collisions', () => {
  const data = tables([' A',' A','07','7','7','0',null,'x','x'],['A','7','0',null,'x','x'])
  const base = baseline(data,columns)
  for (let mask=0;mask<64;mask++) {
    const approved = evaluate(data,columns,base,{...defaults,enabled:rules.filter((_,i)=>mask & (1<<i))})
    const expected = [...(mask&8 ? [[2,2],[3,2]] : []),...(mask&32 ? [] : [[5,3],[6,3]])]
    const change = compare(base,approved)
    expect([...change.changes].filter(([,c])=>c==='atRisk').map(([id])=>id)).toEqual(mask&32?['L:5','L:6','R:3']:[])
    expect([...change.changes].filter(([,c])=>c==='recovered').map(([id])=>id)).toEqual(mask&8?['L:2','L:3','R:2']:[])
    const output = projectMerge({tables:data,columns,baseline:base,approved},'allMain')
    expect(output.merged.filter(r=>r.lookup).map(r=>[r.main!.row.record,r.lookup!.row.record])).toEqual(expected)
    expect(output.exceptions.map(e=>e.row.id)).toEqual(data.flatMap((t,i)=>t.rows.filter(r=>!expected.some(p=>p[i]===r.record)).map(r=>r.id)))
  }
})
