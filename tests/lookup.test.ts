import { expect, test } from 'vitest'
import * as XLSX from 'xlsx'
import { defaults, rules } from '../src/engine/model'
import { baseline, evaluate } from '../src/engine/match'
import { selection } from '../src/engine/lookup'
import { lookupWorkbook } from '../src/io/export'
import { suggest } from '../src/engine/suggest'
import { tables } from './fixtures/tables'
import { rowsOf, sources } from './fixtures/workbooks'
import { Session } from '../src/session'
import type { Action, Page } from '../src/protocol'

test.fails('missing text respects the same encoded limit as the writer', () => {
  const field = '\u0001'.repeat(4681)
  expect(selection({fields:[0],missing:field},1)?.missing).toBe(field)
  expect(selection({fields:[0],missing:field + 'a'},1) === undefined).toBe(true)
})

test('lookup selection is positional, distinct, ordered and literal', () => {
  for (const fields of [[],[2,2],[-1],[3],[0.5],[NaN]]) expect(selection({fields, missing:''},3)).toBeUndefined()
  for (const missing of ['a\nb','\r','\u2028','a'.repeat(32768),'_x0031_'.repeat(3000)])
    expect(selection({fields:[0],missing},2)).toBeUndefined()
  expect(selection({fields:[2,0],missing:' =1 '},3)).toEqual({fields:[0,2],missing:' =1 '})
})

test('all masks preserve main IDs, literal returns, blocked rows, misses and selected exception blocks', () => {
  const data = tables(['A','B','C','D','D','-','A1 ','07','7','Q'],
    [['A','omit',null],['B','omit',{kind:'number',value:42,formula:'6*7'}],['C','omit','one'],['C','omit','one'],
      ['D','omit','many'],['A1','omit','hit'],['7','omit','zero'],['X','omit','unused']])
  const columns = [0,0] as const
  const base = baseline(data,columns), ranking = suggest(data)
  for (let mask=0; mask<64; mask++) {
    const enabled = rules.filter((_,i) => mask & (1<<i))
    const approved = evaluate(data,columns,base,{...defaults,enabled})
    const output = XLSX.read(lookupWorkbook({tables:data,columns,ranking,baseline:base,approved},sources,
      {fields:[2,0],missing:'=1'})).Sheets
    const result = rowsOf(output['Lookup result']).slice(1), rest = rowsOf(output['Not merged']).slice(1)
    const trim = !!(mask & 8), strip = !!(mask & 32)
    const partners = [2,3,'',6,6,'',trim ? 7 : '','',strip ? '' : 8,'']
    expect(result.map(r => r.slice(0,2))).toEqual(partners.map((p,i) => [i+2,p]))
    expect(result.map(r => r.slice(5))).toEqual([['A',''],['B','=6*7'],['',''],['D','many'],['D','many'],['',''],
      trim ? ['A1','hit'] : ['=1','=1'],strip ? ['',''] : ['=1','=1'],strip ? ['',''] : ['7','zero'],['=1','=1']])
    expect(result.map(r => r[3])).toEqual(result.map(r => r[5] === '=1' ? 'Yes' : 'No'))
    expect(rest.map(r => [r[0],r[1]])).toEqual(data.flatMap((t,i) => t.rows.filter(r => i ? !partners.includes(r.record) :
      !partners[r.record-2]).map(r => [sources[i].name + (i ? ' (lookup file)' : ' (main file)'), r.record])))
    expect([...rest,...result].flat()).not.toContain('omit')
    expect(output['Lookup result'].F11.f).toBeUndefined()
  }
})

test('lookup field changes require confirmation, retain pair Undo and invalidate previous output', async () => {
  const s = new Session()
  let revision = 0
  const send = async (action:Action) => (await s.handle({action,state:s.state,revision:++revision})).data
  await send({kind:'goal',goal:'matched'})
  for (const side of ['L','R'] as const) await send({kind:'open',format:'csv',side,source:{name:'test.csv'},
    bytes:new TextEncoder().encode('ID,,Name,Name\n' + (side==='L'?'A ':'A') + ',1,2,3').buffer})
  await send({kind:'rank'})
  await send({kind:'confirm',columns:[0,0]})
  const draft = await send({kind:'simulate',policy:{...defaults,enabled:['J02']}}) as Page
  await send({kind:'apply',preview:draft.report!.preview!,acknowledgeLoss:false})
  expect(await send({kind:'goal',goal:'lookup'})).toMatchObject({view:'keys',previous:[0,0]})
  expect(await send({kind:'export',book:'lookup'})).toHaveProperty('failure')
  expect(await send({kind:'confirm',columns:[0,0]})).toHaveProperty('failure')
  const options = {fields:[3,1,2],missing:'x'}
  expect(await send({kind:'confirm',columns:[0,0],selection:options})).toMatchObject({report:{canUndo:true,
    sample:{lookup:{fields:[1,2,3],paired:1}}}})
  expect(await send({kind:'export',book:'lookup'})).toBeInstanceOf(Uint8Array)
  await send({kind:'goal',goal:'audit'})
  expect(await send({kind:'export',book:'lookup'})).toHaveProperty('failure')
  expect(await send({kind:'undo'})).toMatchObject({report:{canUndo:false}})
})

test('reversing the files reverses field ownership and amplified missing text respects the workbook budget', () => {
  const data = tables([['a','original'],['b','main']], [['a','other'],['c','lookup']])
  for (const reverse of [true,false]) {
    const source = reverse ? tables([['a','other'],['c','lookup']],[['a','original'],['b','main']]) : data
    const columns = [0,0] as const
    const base = baseline(source,columns)
    const run = {tables:source,columns,approved:base,baseline:base,ranking:suggest(source)}
    const sheet = XLSX.read(lookupWorkbook(run,sources,{fields:[1],missing:'_x0041_'})).Sheets['Lookup result']
    expect(rowsOf(sheet).slice(1).map(r=>r.slice(-2))).toEqual(reverse ?
      [['other','original'],['lookup','_x0041_']] : [['original','other'],['main','_x0041_']])
  }
  const wide = tables(Array.from({length:1000},(_,i)=>'main'+i),['absent'])
  const columns = [0,0] as const
  const base = baseline(wide,columns)
  expect(()=>lookupWorkbook({tables:wide,columns,baseline:base,approved:base,ranking:suggest(wide)},sources,
    {fields:[0],missing:'x'.repeat(32767)})).toThrow('output')
})
