import { test, expect } from 'vitest'
import * as XLSX from 'xlsx'
import Papa from 'papaparse'
import { defaults } from '../src/engine/model'
import { Session } from '../src/session'
import type { Action, Page } from '../src/protocol'
import { rowsOf, measure } from './fixtures/workbooks'

// Each entry gives literal input and its exact decimal after opt-in.
// null means blank. An omitted answer means unreadable under either policy.
type Example = [string, (string | null)?, boolean?]
const cases: Record<string, Example[]> = {
  western: [['1,200','1200'],['+$1,200.50','1200.5'],['$1,200.50','1200.5'],['-1,200','-1200']],
  indian: [['1,20,000','120000'],['12,00,000','1200000'],['-₹ 12,34,567.000001','-1234567.000001']],
  prefixes: [['₹500','500'],['Rs. 500','500'],['+Rs.0.000001','0.000001'],['-₹500','-500']],
  rejected: [['1,2'],['1.200,50'],['1,2,000'],['₹ 5 0'],['5%'],['(500)'],['1e3'],['₹-1'],['1,00,00'],['0,001']],
  zero: [['0.10','0.1',true],['0.20','0.2',true],['-0.30','-0.3',true],['',null],['0','0',true]],
  held: [['0.1','0.1',true],['-0.1','-0.1',true],['N/A'],[' ',null],['0','0',true]],
  mixed: [['2.75','2.75',true],['bad'],['Rs. 400','400'],['\u00a0',null]],
  blank: [['',null],['  ',null]],
  limit: [['999999999.999999','999999999.999999',true],['0.000001','0.000001',true],['-0.000001','-0.000001',true]],
  invalid: [['0.0000001'],['1000000000000000'],['1000000000.000001'],['$1.0000001'],['Rs. 1,000,000,000,000,000']],
  overflow: [['999999999999999','999999999999999',true],['1','1',true]],
  unsafe: [['999999999999999','999999999999999',true],['1','1',true],['bad']],
  cancel: [['999999999999999','999999999999999',true],['1','1',true],['-999999999999999','-999999999999999',true]]
}

// Align the hand-specified decimal strings at their longest fractional length.
// Check the final magnitude only, after cancellation.
function sum(decimals: string[]) {
  if (!decimals.length) return ''
  const parts = decimals.map(s => s.split('.'))
  const places = Math.max(...parts.map(([,fraction])=>fraction?.length ?? 0))
  const value = parts.reduce((n,[whole,fraction=''])=>n + BigInt(whole + fraction.padEnd(places,'0')),0n)
  const digits = String(value < 0n ? -value : value).padStart(places+1,'0')
  const split = digits.length-places
  const fraction = digits.slice(split).replace(/0+$/,'')
  const integer = digits.slice(0,split)
  if ((integer+fraction).replace(/^0+/,'').length > 15) return ''
  return Number((value < 0n ? '-' : '') + integer + (fraction ? '.'+fraction : ''))
}

const keys = Object.keys(cases)
const main = ['western',...keys,'held','absent','0']
const transactions = keys.flatMap(key=>cases[key].map(([literal])=>[key,literal]))

for (const format of ['csv','xlsx'] as const) {
  test('decimal reference, full contribution ledger and count isolation · '+format, async () => {
    const session = new Session()
    let revision = 0
    const send = async (action:Action) => (await session.handle({state:session.state,revision:++revision,action})).data
    await send({kind:'goal',goal:'totals'})
    for (const side of ['L','R'] as const) {
      const grid = side === 'L' ? [['ID'],...main.map(k=>[k])] : [['ID','Amount'],...transactions]
      const book = XLSX.utils.book_new()
      XLSX.utils.book_append_sheet(book,XLSX.utils.aoa_to_sheet(grid),'Data')
      const bytes = format === 'csv' ? new TextEncoder().encode(Papa.unparse(grid)).buffer :
        XLSX.write(book,{type:'array',bookType:'xlsx'}) as ArrayBuffer
      await send({kind:'open',side,format,source:{name:side+'.'+format},bytes})
    }
    await send({kind:'rank'})
    await send({kind:'profile',column:1})
    const initial = (await send({kind:'confirm',columns:[0,0],amount:1}) as Page).group!
    const save = async () => await send({kind:'export',book:'totals'}) as Uint8Array
    const before = await save()
    const verify = (bytes:Uint8Array, page:typeof initial, formatted:boolean) => {
      const sheets = XLSX.read(bytes).Sheets
      const by = rowsOf(sheets['By ID']).slice(1)
      const displayed = rowsOf(sheets['Main result']).slice(1)
      const ledger = rowsOf(sheets['Lookup rows']).slice(1)
      const expected = keys.map(key=>{
        const amounts = cases[key].map(([,decimal,plain])=>decimal === null || plain || formatted ? decimal : undefined)
        const valid = amounts.filter((v):v is string=>typeof v === 'string')
        const blanks = amounts.filter(v=>v===null).length
        const invalid = amounts.length-blanks-valid.length
        const value = sum(valid)
        const held = invalid || value === '' ? valid.length : 0
        const total = invalid ? '' : value
        const partial = invalid ? value : ''
        const ref = main.indexOf(key)+2
        const copies = main.filter(k=>k===key).length
        const dispositions = amounts.map(v=>v===null ? 'Blank amount' : v===undefined ? 'Invalid amount' :
          held ? 'Held with group' : 'Added')
        return {key,ref,amounts,dispositions,fields:[copies,amounts.length,valid.length-held,blanks,invalid,held,total,partial,invalid]}
      })
      expect(by.map(r=>[r[0],r[2],...r.slice(4,13)])).toEqual(expected.map(g=>[g.ref,g.key,...g.fields]))
      expect(ledger.map(r=>[r[0],r[1],r[4],r[5],r[7],r[8]])).toEqual(expected.flatMap(g=>g.amounts.map((v,i)=>
        [transactions.findIndex(([k])=>k===g.key)+2+i,g.key,g.ref,cases[g.key][i][0],v ?? '',g.dispositions[i]])))
      expect(displayed.map(r=>[r[0],r[1],r[3],...r.slice(7,13)])).toEqual(main.map((key,i)=>{
        const g = expected.find(g=>g.key===key)
        if (!g) return [i+2,key,'','',...(key==='0' ? ['','','','',''] : [0,0,0,'',0])]
        const [copies,matched,added,,,,total,partial,invalid] = g.fields
        return [i+2,key,g.ref,copies,total,matched,added,partial,invalid]
      }))
      expect(page.rows).toEqual(displayed.slice(0,5).map(r=>r.map(String)))
      expect(page.current.shared).toBe(keys.length)
      expect(measure(sheets.Summary,'Shared IDs')[0]).toBe(keys.length)
      expect(page.current.dispositions.Added).toBe(expected.reduce((n,g)=>n+Number(g.fields[2]),0))
      expect(page.current.withheld).toBe(expected.filter(g=>g.fields[4] || g.fields[5]).length)
      expect(measure(sheets.Summary,'Withheld groups')[0]).toBe(page.current.withheld)
    }
    verify(before,initial,false)
    const draft = (await send({kind:'simulate',policy:{...defaults,formatted:true}}) as Page).group!
    expect(draft.changes?.completed).toBe(3)
    expect(draft.current).toEqual(initial.current)
    expect(await save()).toHaveProperty('failure')
    const after = (await send({kind:'apply',preview:draft.preview!,acknowledgeLoss:false}) as Page).group!
    verify(await save(),after,true)
    await send({kind:'undo'})
    const restored = await save()
    expect(Buffer.compare(restored,before)).toBe(0)
    expect(Buffer.compare(await save(),before)).toBe(0)
    await send({kind:'rank'})
    const count = (await send({kind:'confirm',columns:[0,0],countOnly:true,restart:true}) as Page).group!
    const sheets = XLSX.read(await send({kind:'export',book:'counts'})).Sheets
    expect(count.current.dispositions.Counted).toBe(transactions.length)
    expect(rowsOf(sheets['By ID']).slice(1).map(r=>[r[2],r[5]])).toEqual(keys.map(k=>[k,cases[k].length]))
    expect(rowsOf(sheets['Lookup rows']).slice(1).map(r=>[r[0],r[1],r[5]])).toEqual(transactions.map(([k],i)=>[i+2,k,'Counted']))
    expect(rowsOf(sheets['Main result']).slice(1).map(r=>r[8])).toEqual(main.map(k=>k==='0' ? '' : cases[k]?.length ?? 0))
  })
}

test('CSV Undo ignores column metrics learned from an unrelated styled read', async () => {
  const session = new Session()
  let revision = 0
  const send = async (action: Action) => (await session.handle({state:session.state,revision:++revision,action})).data
  await send({kind:'goal',goal:'totals'})
  for (const side of ['L','R'] as const) {
    const csv = side === 'L' ? 'ID\nA' : 'ID,Amount\nA,"1,200"'
    await send({kind:'open',side,format:'csv',source:{name:'table.csv'},bytes:new TextEncoder().encode(csv).buffer})
  }
  await send({kind:'rank'})
  await send({kind:'profile',column:1})
  await send({kind:'confirm',columns:[0,0],amount:1})
  const save = async () => await send({kind:'export',book:'totals'}) as Uint8Array
  const before = await save()
  const draft = (await send({kind:'simulate',policy:{...defaults,formatted:true}}) as Page).group!
  await send({kind:'apply',preview:draft.preview!,acknowledgeLoss:false})
  const other = XLSX.utils.book_new()
  const sheet = XLSX.utils.aoa_to_sheet([['Unrelated']])
  sheet['!cols'] = [{width:8.71484375}]
  XLSX.utils.book_append_sheet(other,sheet,'Other')
  XLSX.read(XLSX.write(other,{type:'array'}),{cellStyles:true})
  await send({kind:'undo'})
  const restored = await save()
  const widths = (bytes:Uint8Array) => {
    const zip = XLSX.CFB.read(bytes,{type:'buffer'})
    const part = XLSX.CFB.find(zip,'/xl/worksheets/sheet1.xml')
    return Buffer.from(part.content).toString().match(/<cols>.*?<\/cols>/)?.[0]
  }
  expect(widths(restored)).toEqual(widths(before))
  expect(Buffer.compare(restored,before)).toBe(0)
})
