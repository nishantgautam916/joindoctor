import { readFileSync } from 'node:fs'
import * as XLSX from 'xlsx'
import { test, expect } from 'vitest'
import { amount } from '../src/engine/amount'
import { calculateGroups, compareGroups, assertGroups } from '../src/engine/groups'
import { defaults, rules } from '../src/engine/model'
import { cell, tables } from './fixtures/tables'
import { rowsOf, measure } from './fixtures/workbooks'
import { Session } from '../src/session'
import type { Action, Page } from '../src/protocol'

const formatted = {...defaults,formatted:true}

test('strict currency prefixes and whole Western or Indian comma groups only after opt-in', () => {
  const examples = [['1,200','1200'],['1,20,000','120000'],['₹500','500'],['Rs. 500','500'],['$1,200.50','1200.5'],
    ['-₹ 12,34,56,789.000001','-123456789.000001'],[' +$999,999,999,999,999 ','999999999999999'],
    ['Rs.0.0000010','0.000001'],['-1,000.00','-1000']]
  for (const [source,decimal] of examples) {
    expect(amount(cell(source)).kind).toBe('invalid')
    expect(amount(cell(source),undefined,true)).toMatchObject({kind:'number',decimal})
  }
  for (const source of ['1,2','1.200,50','12,34','1,234,56,789','123,45,678','1,,000','1,000.','0,001','01,234',
    'Rs 10','1,00,00','₹$1','₹-1','₹  1','₹\t1','₹\u200b500','1 200','1,000 ₹','(1,000)','5%','1e3','$.50',
    '$1.0000001','$1000000000000000','₹१२','1,000.000,01','1,000\n,000','=1+2']) {
    expect(amount(cell(source),undefined,true).kind,source).toBe('invalid')
  }
  expect(amount(cell({kind:'text',value:'₹10',formula:'5+5'}),undefined,true).kind).toBe('invalid')
  expect(amount(cell({kind:'number',value:1000,display:'1,000'}),'999.9999999999999',true).kind).toBe('invalid')
})

test('zero, no valid amount, cancellation and unsafe partials remain separate from complete totals', () => {
  const args = {tables:tables(['a','b','c','d'],[['a','1'],['a','-1'],['a','bad'],['a',null],
    ['b','oops'],['c','999999999999999'],['c','1'],['c','bad'],
    ['d','999999999999999'],['d','1'],['d','-1'],['d','bad']]),columns:[0,0] as const,column:1,tokens:new Map()}
  const snap = calculateGroups(args,formatted)
  expect(snap.groups.map(g=>[g.total,g.partial,g.invalid,g.held,g.added])).toEqual([
    [undefined,0,1,2,0],[undefined,undefined,1,0,0],[undefined,undefined,1,2,0],[undefined,999999999999999,1,3,0]])
  snap.groups[0].partial = 10
  expect(()=>assertGroups(args,snap)).toThrow('accounting')
})

test('all 128 fix combinations preserve source IDs, contribution states and completed group identities', () => {
  const args = {tables:tables(['A','A',' B','07','7','-'],[['A','₹10'],['A','0.1'],[' B','2'],[' B','bad'],
    ['7','1,000'],['-','₹2'],['X','3']]),columns:[0,0] as const,column:1,tokens:new Map()}
  const base = calculateGroups(args,defaults)
  for (let mask=0;mask<128;mask++) {
    const enabled = rules.filter((_,i)=>mask & (1<<i)), formatted = !!(mask & 64), collision = !!(mask & 32)
    const next = calculateGroups(args,{...defaults,enabled,formatted})
    assertGroups(args,next)
    const impact = compareGroups(base,next)
    expect(impact.completed).toBe(formatted ? collision ? 1 : 2 : 0)
    expect([...impact.changes.keys()]).toEqual(args.tables.flatMap(t=>t.rows.map(r=>r.id)))
    expect(next.groups.map(g=>[g.group.left,g.group.right,g.total,g.partial])).toEqual([
      [['L:2','L:3'],['R:2','R:3'],formatted?10.1:undefined,formatted?undefined:0.1],
      [['L:4'],['R:4','R:5'],undefined,2],...(collision?[]:[[['L:6'],['R:6'],formatted?1000:undefined,undefined]])])
    expect(next.rows[1].map(r=>r.disposition)).toEqual([...(formatted ? ['Added','Added'] : ['Invalid amount','Held with group']),
      'Held with group','Invalid amount',collision?undefined:formatted?'Added':'Invalid amount',undefined,undefined])
    expect(impact.counts.atRisk).toEqual(collision?[1,1]:[0,0])
  }
})

test('golden amounts · preview, stale protection, approved workbook read-back, Undo and count isolation', async () => {
  const s = new Session()
  let revision = 0
  const send = async (action:Action) => (await s.handle({state:s.state,revision:++revision,action})).data
  await send({kind:'goal',goal:'totals'})
  for (const side of ['L','R'] as const) {
    const name = 'amounts-'+side+'.csv'
    await send({kind:'open',side,source:{name},format:'csv',bytes:Uint8Array.from(readFileSync('tests/fixtures/golden/'+name)).buffer})
  }
  await send({kind:'rank'})
  await send({kind:'profile',column:1})
  const page = (await send({kind:'confirm',columns:[0,0],amount:1}) as Page).group!
  const header = 'Partial total (excludes N unreadable rows)'
  expect(page.headers.slice(11,13)).toEqual([header,'Unreadable rows (N)'])
  expect(page.rows.map(r=>[r[8],r[11],r[12]])).toEqual([['','0.1','5'],['','0.1','5'],['','-3.25','2'],['0','','0']])
  const save = async () => await send({kind:'export',book:'totals'}) as Uint8Array
  const original = await save()
  const preview = async () => (await send({kind:'simulate',policy:formatted}) as Page).group!
  const draft = await preview()
  expect(draft.changes?.completed).toBe(1)
  expect(draft.changes?.examples.map(e=>e.slice(1))).toEqual([['1,200','1200'],['1,20,000','120000'],
    ['₹500','500'],['Rs. 500','500'],['$1,200.50','1200.5']])
  expect(await save()).toHaveProperty('failure')
  const apply = (preview:number)=>send({kind:'apply',preview,acknowledgeLoss:false})
  const next = await preview()
  expect(await apply(draft.preview!)).toHaveProperty('failure')
  const approved = (await apply(next.preview!) as Page).group!
  expect(approved.current.withheld).toBe(1)
  const bytes = await save()
  const book = XLSX.read(bytes,{cellStyles:true}).Sheets
  const main = rowsOf(book['Main result']), by = rowsOf(book['By ID'])
  expect(main.slice(1).map(r=>r.map(String))).toEqual(approved.rows)
  expect(by[0].slice(11,13)).toEqual([header,'Unreadable rows (N)'])
  expect(by.slice(1).map(r=>r.slice(10,13))).toEqual([[123400.6,'',0],['',6.75,1],[0,'',0]])
  expect(by[2][13]).toContain('Total withheld')
  expect(book['By ID'].L3.t).toBe('n')
  expect(book['By ID'].L3.s.fgColor.rgb).toBe('FFF1D9')
  expect(measure(book.Summary,'Approved policy')[0]).toContain('Read formatted numbers')
  expect(rowsOf(book['Lookup rows']).slice(1).map(r=>r[8])).toEqual([...Array(6).fill('Added'),'Held with group','Held with group','Invalid amount','Added'])
  await send({kind:'undo'})
  expect(await save()).toEqual(original)
  await send({kind:'rank'})
  await send({kind:'confirm',columns:[0,0],countOnly:true,restart:true})
  expect(await send({kind:'simulate',policy:formatted})).toHaveProperty('failure')
  const counts = XLSX.read(await send({kind:'export',book:'counts'})).Sheets
  expect(rowsOf(counts['By ID']).slice(1).map(r=>r[5])).toEqual([6,3,1])
  expect(rowsOf(counts['Main result'])[0]).not.toContain(header)
})
