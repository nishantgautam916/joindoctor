import { readFileSync } from 'node:fs'
import { expect, test } from 'vitest'
import * as XLSX from 'xlsx'
import { amount, checkedTotal } from '../src/engine/amount'
import { calculateGroups, assertGroups, compareGroups, type GroupInput } from '../src/engine/groups'
import { defaults, rules, type Tables } from '../src/engine/model'
import { suggestGroups } from '../src/engine/suggest'
import { groupWorkbook } from '../src/io/groupExport'
import { Session } from '../src/session'
import type { Action, Page } from '../src/protocol'
import { cell, tables } from './fixtures/tables'
import { sources, rowsOf } from './fixtures/workbooks'

function input(tables:Tables): GroupInput {
  return {tables,columns:[0,0],column:1,tokens:new Map()}
}

test('only bounded exact decimals can enter or leave the accumulator', () => {
  for (const text of ['-','N/A','.5','1.','1,200','1e2','1 0','5%','(1)','$2','1\u200B','\uFEFF1','1.0000001','1000000000000000'])
    expect(amount(cell(text)).kind).toBe('invalid')
  for (const c of [cell(Infinity),cell({kind:'number',value:10,formula:'5+5'}),cell({kind:'date',value:10}),
    cell({kind:'error',value:10}),cell({kind:'boolean',value:true})]) expect(amount(c,'1e1').kind).toBe('invalid')
  expect(amount(cell(10)).kind).toBe('invalid')
  expect(amount(cell(10),'1e1')).toMatchObject({decimal:'10'})
  expect(amount(cell(0.1),'0.10000000000000001').kind).toBe('invalid')
  expect(amount(cell(0.1),'1e999999999999').kind).toBe('invalid')
  expect(amount(cell({kind:'number',value:0.25,display:'25%'}),'25e-2')).toMatchObject({decimal:'0.25'})
  expect(amount(cell('\u2003-0000.000001000 '))).toMatchObject({value:-1n,decimal:'-0.000001'})
  expect(amount(cell(' +000000123456789.1234560 '))).toMatchObject({value:123456789123456n})
  expect(checkedTotal(1000000000000000000000n)).toBeUndefined()
})

test('net zero, withheld, overflow, cancellation, duplicates and no counterpart stay distinct in every sheet', () => {
  const values: Record<string,string[]> = {A:['0.10','0.20','-0.30',' ','0'], B:['0.10','0.20','-0.30','N/A','0'],
    C:['\u2003'], D:['999999999999999','1'], E:['999999999999999','1','-1'], F:['0'], X:['10'], '0':['1']}
  const args = input(tables(['A','A','B','C','D','E','F','0','Z'],Object.entries(values).flatMap(([id,a])=>a.map(v=>[id,v]))))
  const s = calculateGroups(args,defaults)
  assertGroups(args,s)
  expect(s.groups.map(g=>[g.total,g.added,g.invalid,g.blanks,g.held])).toEqual([
    [0,4,0,1,0],[undefined,0,1,0,4],[undefined,0,0,1,0],[undefined,0,0,0,2],[999999999999999,3,0,0,0],[0,1,0,0,0]])
  expect(s.dispositions).toEqual({'Counted':0,'Added':8,'Held with group':6,'Blank amount':2,'Invalid amount':1})
  const book = XLSX.read(groupWorkbook({...args,approved:s,baseline:s},sources))
  expect(book.SheetNames).toEqual(['Summary','Main result','By ID','Lookup rows'])
  const main = rowsOf(book.Sheets['Main result']).slice(1)
  expect(main.map(r=>r.slice(8,11))).toEqual([[0,5,4],[0,5,4],['',5,0],['',1,0],['',2,0],[999999999999999,3,3],[0,1,1],['','',''],[0,0,0]])
  expect(main[0][4]).toContain('do not add')
  expect(rowsOf(book.Sheets['By ID']).slice(1).map(r=>r[0])).toEqual([2,4,5,6,7,8])
  expect(rowsOf(book.Sheets['Lookup rows']).slice(1).map(r=>r[0])).toEqual(args.tables[1].rows.map(r=>r.record))
})

test('every totals sheet keeps literal fields and writes checked complete and partial decimals as numbers', () => {
  const data = tables(['=1+2','=1+2','@held','+small'], [
    ['=1+2','999999999.999999'],['@held','-999999999.999999'],['@held','=3+4'],['+small','0.000001']
  ])
  const args = input([{...data[0],names:['=heading']},{...data[1],names:['+ID','@amount']}])
  const approved = calculateGroups(args,defaults)
  const bytes = groupWorkbook({...args,baseline:approved,approved},[{name:'folder/=main&.csv'},{name:'folder/@pay.csv'}])
  const book = XLSX.read(bytes)
  for (const sheet of Object.values(book.Sheets)) {
    expect(Object.values(sheet).some(c=>c?.f || c?.l)).toBe(false)
    expect(rowsOf(sheet).flat().join(' ')).not.toContain('folder/')
  }
  expect(rowsOf(book.Sheets.Summary).flat()).toEqual(expect.arrayContaining(['=main&.csv','@pay.csv','=heading','@amount']))
  for (const name of ['Main result','By ID','Lookup rows']) expect(rowsOf(book.Sheets[name]).flat()).toContain('=1+2')
  expect(rowsOf(book.Sheets['Lookup rows']).flat()).toContain('=3+4')
  const byId = book.Sheets['By ID']
  expect([byId.K2,byId.L3,byId.K4].map(c=>[c.t,c.v])).toEqual([['n',999999999.999999],['n',-999999999.999999],['n',0.000001]])
  expect([byId.K3.v,byId.G3.v,byId.M3.v]).toEqual(['',0,1])
  const xml = Buffer.from(XLSX.CFB.find(XLSX.CFB.read(bytes,{type:'buffer'}),'/xl/worksheets/sheet3.xml').content).toString()
  for (const value of ['999999999.999999','-999999999.999999','0.000001']) expect(xml).toContain('<v>'+value+'</v>')
})

test('independent group membership and change sets for every rule combination', () => {
  const a = [42,'z\u200B','a\u00A0b',' c','D','007','N','N','-','M']
  const b = ['42','z','a b','c','d','7','N','N','0','Q']
  for (const reverse of [false,true]) {
    const args = input(tables(reverse?b:a,(reverse?a:b).map(id=>[id,'1'])))
    const base = calculateGroups(args,defaults)
    for (let mask=0;mask<64;mask++) {
      const enabled = rules.filter((_,i)=>mask & (1<<i))
      const next = calculateGroups(args,{...defaults,enabled})
      assertGroups(args,next)
      const expected = rules.flatMap((_,i)=>mask & (1<<i) ? [[[ 'L:'+(i+2)],['R:'+(i+2)]]] : [])
      expect(next.groups.map(s=>[s.group.left,s.group.right])).toEqual([...expected,[['L:8','L:9'],['R:8','R:9']]])
      const changes = compareGroups(base,next)
      expect(changes.counts.recovered).toEqual([enabled.length,enabled.length])
      expect([...changes.changes].filter(([,c])=>c==='kept').map(([id])=>id)).toEqual(['L:8','L:9','R:8','R:9'])
    }
  }
})

test('collision, changed opposite members and forged equal-count outputs', () => {
  const args = input(tables(['07','7'],[['7','1'],['7','1']]))
  const base = calculateGroups(args,defaults), collapsed = calculateGroups(args,{...defaults,enabled:['J07']})
  expect(collapsed.counts.map(c=>c.collision)).toEqual([2,2])
  expect(compareGroups(base,collapsed).counts.atRisk).toEqual([1,2])
  const swap = input(tables(['ab'],[['AB','1'],['ab ','1']]))
  const state = (rule:'J02'|'J09')=>calculateGroups(swap,{...defaults,enabled:[rule]})
  expect([...compareGroups(state('J09'),state('J02')).switches]).toEqual(['L:2'])
  const fresh = input(tables(['a','b'],[['a','3'],['b','3']]))
  for (const fault of ['order','identity','amount','disposition','copies']) {
    const s = calculateGroups(fresh,defaults)
    if (fault==='order') s.groups.reverse()
    if (fault==='identity') s.rows[1][0]=s.rows[1][1]
    if (fault==='amount') s.groups[1].total=4
    if (fault==='disposition') s.rows[1][0].disposition='Held with group'
    if (fault==='copies') s.rows[0][0].shared=s.groups[1]
    expect(()=>assertGroups(fresh,s)).toThrow('accounting')
  }
})

test('group suggestions rank shared IDs before uniqueness and skip tentative probes', () => {
  const data = tables([['a','x'],['a','y'],['b','y']],[['a','x'],['b','z'],['b','z']])
  expect(suggestGroups(data).exact[0]).toMatchObject({columns:[0,0],shared:2,unique:0,sizes:[[2,1],[1,2]]})
  expect(suggestGroups(tables(['a '],['a']))).toEqual({exact:[],tentative:[]})
})

test('sample totals at baseline, trim and Undo use the ledger once and reset history at goal boundaries', async () => {
  const session = new Session()
  let revision = 0
  const send = async (action:Action) => (await session.handle({state:session.state,revision:++revision,action})).data
  await send({kind:'goal',goal:'totals'})
  for (const side of ['L','R'] as const) {
    const name = (side==='L'?'erp':'app')+'-export.csv'
    await send({kind:'open',format:'csv',side,source:{name,sample:true},bytes:Uint8Array.from(readFileSync('public/samples/'+name)).buffer})
  }
  await send({kind:'rank'})
  expect(await send({kind:'profile',column:2})).toMatchObject({profile:{number:40}})
  const initial = await send({kind:'confirm',columns:[0,0],amount:2}) as Page
  expect(initial.group?.current).toMatchObject({shared:25,dispositions:{Added:28}})
  const check = async (n:number) => {
    const bytes = await send({kind:'export',book:'totals'})
    expect(bytes).toBeInstanceOf(Uint8Array)
    const s = XLSX.read(bytes as Uint8Array).Sheets
    const byId = rowsOf(s['By ID']).slice(1), main = rowsOf(s['Main result']).slice(1)
    expect(byId.reduce((n,r)=>n+Number(r[10]),0)).toBe(n)
    expect(main.reduce((n,r)=>n+Number(r[8]),0)).toBe(n+88)
    expect(main.slice(29,34).map(r=>r[8])).toEqual([20,16,16,72,72])
    expect(rowsOf(s['Lookup rows'])).toHaveLength(41)
    return bytes
  }
  const before = await check(440)
  const draft = (await send({kind:'simulate',policy:{...defaults,enabled:['J02']}}) as Page).group!
  expect(draft.shown.shared).toBe(26)
  expect(await send({kind:'export',book:'totals'})).toHaveProperty('failure')
  await send({kind:'apply',preview:draft.preview!,acknowledgeLoss:false})
  await check(468)
  await send({kind:'undo'})
  expect(await check(440)).toEqual(before)
  expect(await send({kind:'export',book:'audit'})).toHaveProperty('failure')
  expect(await send({kind:'goal',goal:'matched'})).toHaveProperty('failure')
  expect(await send({kind:'goal',goal:'matched',restart:true})).toMatchObject({view:'keys',previous:[0,0]})
  expect(await send({kind:'confirm',columns:[0,0]})).toMatchObject({report:{canUndo:false,current:{exact:[24,23]}}})
})

test('loss needs acknowledgement and a switch of equal-value transactions is blocked', async () => {
  const s = new Session()
  let revision = 0
  const send = async (action:Action) => (await s.handle({action,revision:++revision,state:s.state})).data
  await send({kind:'goal',goal:'totals'})
  for (const side of ['L','R'] as const) {
    const csv = side==='L' ? 'ID\n07\n7\nab' : 'ID,value\n7,1\n7,1\nAB,2\nab ,2'
    await send({kind:'open',side,bytes:new TextEncoder().encode(csv).buffer,source:{name:'test.csv'},format:'csv'})
  }
  await send({kind:'rank'})
  await send({kind:'profile',column:1})
  await send({kind:'confirm',columns:[0,0],amount:1})
  const preview = async (enabled:(typeof rules[number])[]) =>
    ((await send({kind:'simulate',policy:{...defaults,enabled}})) as Page).group!
  const loss = await preview(['J07','J09'])
  expect(loss.headers).toContain('Proposed ID')
  expect(loss.initial!.rows.flat()).toContain('At risk')
  expect(loss.rows.flat().join(' ')).not.toContain('An approved change')
  expect(loss.initial!.rows.flat().join(' ')).not.toContain('undo the change')
  expect(loss.changes).toMatchObject({lost:1,lostRows:2,gainedRows:1,counts:{atRisk:[1,2]}})
  const apply = (preview:number,acknowledgeLoss:boolean)=>send({kind:'apply',preview,acknowledgeLoss})
  expect(await apply(loss.preview!,false)).toMatchObject({failure:{code:'loss'}})
  const fresh = await preview(['J07','J09'])
  expect(await apply(loss.preview!,true)).toMatchObject({failure:{code:'stale'}})
  await apply(fresh.preview!,true)
  const switched = await preview(['J02'])
  expect(switched.changes?.switches).toBe(1)
  expect(await apply(switched.preview!,true)).toMatchObject({failure:{code:'switch'}})
  await send({kind:'discard'})
  expect(await send({kind:'undo'})).toMatchObject({group:{approved:defaults}})
})

test('count only ignores amounts, emits no sum measures and checks both ledgers for all masks', () => {
  const data = tables(['A','A',' B','07','7','0','X'],[['A','N/A'],['A',{kind:'number',value:50,formula:'1/0'}],['B',null],['7','1'],['0','1'],['Y','3']])
  const args = {...input(data),column:undefined}
  const base = calculateGroups(args,defaults)
  for (let mask=0;mask<64;mask++) {
    const enabled = rules.filter((_,i)=>mask & (1<<i))
    const next = calculateGroups(args,{...defaults,enabled})
    assertGroups(args,next)
    const trim = !!(mask&8), strip = !!(mask&32)
    expect(next.dispositions.Counted).toBe(2+Number(trim)+Number(!strip))
    expect(next.groups.flatMap(g=>g.group.right)).toEqual(['R:2','R:3',...(trim?['R:4']:[]),...(strip?[]:['R:5'])])
    expect(compareGroups(base,next).counts.atRisk).toEqual(strip ? [1,1] : [0,0])
    const book = XLSX.read(groupWorkbook({...args,baseline:base,approved:next},sources))
    const main = rowsOf(book.Sheets['Main result']).slice(1)
    expect(main.map(r=>r[8])).toEqual([2,2,trim?1:0,strip?'':0,strip?'':1,'',0])
    expect(rowsOf(book.Sheets['By ID']).slice(1).reduce((a,r)=>a+Number(r[5]),0)).toBe(next.dispositions.Counted)
    const ledger = rowsOf(book.Sheets['Lookup rows']).slice(1)
    expect(ledger.filter(r=>r[5]==='Counted').map(r=>r[0])).toEqual([2,3,...(trim?[4]:[]),...(strip?[]:[5])])
    for (const name of book.SheetNames) expect(rowsOf(book.Sheets[name]).flat().join(' ')).not.toMatch(/amount|total|added|skipped|1\/0/i)
  }
})

test('changing calculation requires a fresh history and invalidates prior downloads', async () => {
  const s = new Session()
  let revision = 0
  const send = async (action:Action) => (await s.handle({action,revision:++revision,state:s.state})).data
  await send({kind:'goal',goal:'totals'})
  for (const side of ['L','R'] as const) await send({kind:'open',side,format:'csv',source:{name:'f.csv'},
    bytes:new TextEncoder().encode('ID,value\n'+(side==='L'?'A ':'A')+',N/A').buffer})
  await send({kind:'rank'})
  await send({kind:'profile',column:1})
  await send({kind:'confirm',columns:[0,0],amount:1})
  const p = (await send({kind:'simulate',policy:{...defaults,enabled:['J02']}}) as Page).group!
  expect(p.shown.withheld).toBe(1)
  await send({kind:'apply',preview:p.preview!,acknowledgeLoss:false})
  await send({kind:'rank'})
  const next = {kind:'confirm',columns:[0,0],countOnly:true} as const
  expect(await send(next)).toHaveProperty('failure')
  expect(await send({...next,restart:true,amount:1})).toHaveProperty('failure')
  expect(await send({...next,restart:true})).toMatchObject({group:{canUndo:false,current:{shared:0}}})
  expect(await send({kind:'export',book:'totals'})).toHaveProperty('failure')
  expect(await send({kind:'export',book:'counts'})).toBeInstanceOf(Uint8Array)
})
