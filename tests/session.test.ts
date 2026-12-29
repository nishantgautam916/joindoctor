import { expect, test } from 'vitest'
import * as XLSX from 'xlsx'
import { measure, ledgers } from './fixtures/workbooks'
import { Session } from '../src/session'
import { defaults } from '../src/engine/model'
import type { Action, Page, Slice } from '../src/protocol'

async function start(left: string, right: string) {
  const session = new Session()
  let revision = 0
  await session.handle({ state: 0, revision: ++revision, action: { kind: 'goal', goal: 'matched' } })
  const send = async (action: Action) => (await session.handle({ state: session.state, revision: ++revision, action })).data
  const csv = (values: string) => new TextEncoder().encode('ID\n' + values).buffer
  await send({ kind: 'open', side: 'L', format: 'csv', bytes: csv(left), source: { name: 'main.csv' } })
  await send({ kind: 'open', side: 'R', format: 'csv', bytes: csv(right), source: { name: 'lookup.csv' } })
  await send({ kind: 'rank' })
  const first = await send({ kind: 'confirm', columns: [0, 0] }) as Page
  return { send, first }
}

test('an incomplete file action cannot silently reset a confirmed comparison', async () => {
  const {send} = await start('A', 'A')
  for (const malformed of [
    {kind:'reject',code:'size'}, {kind:'open',format:'csv'}, {kind:'select',side:'L'},
    {kind:'select',side:'L',selection:{header:1,delimiter:'|'}}
  ]) {
    expect(await send(malformed as unknown as Action)).toMatchObject({failure:{code:'stale'}})
    expect(await send({kind:'export',book:'audit'})).toBeInstanceOf(Uint8Array)
  }
})

test('a failed accounting check blocks both downloads until the session is reset', async () => {
  const { send } = await start('A', 'A')
  // A confirmation outside the ranked ranges violates the worker's internal contract.
  expect(await send({ kind:'confirm', columns:[0,99] })).toMatchObject({ failure:{ code:'check' } })
  expect(await send({ kind:'rank' })).toMatchObject({ failure:{ code:'check' } })
  expect(await send({ kind:'export', book:'audit' })).toMatchObject({ failure:{ code:'check' } })
  expect(await send({ kind:'export', book:'merged', format:'allMain' })).toMatchObject({ failure:{ code:'check' } })
})

test('merged and audit downloads reject drafts, stale revisions and invalid requests without changing Undo', async () => {
  const { send } = await start('07\n7\n003\nX', '7\n3\nX')
  const request = { kind:'export', book:'merged', format:'allMain' } as const
  await send({kind:'goal', goal:'allMain'})
  const base = await send(request)
  expect(base).toBeInstanceOf(Uint8Array)
  const preview = () => send({ kind:'simulate', policy: { ...defaults, enabled:['J07'] } }) as Promise<Page>
  await preview()
  expect(await send(request)).toMatchObject({ failure:{ code:'stale' } })
  await send({ kind:'discard' })
  expect(await send(request)).toEqual(base)
  await send({ kind:'apply', preview:(await preview()).report!.preview!, acknowledgeLoss:true })
  expect(await send({ ...request, format:'unknown' } as unknown as Action)).toHaveProperty('failure')
  expect(await send({ kind:'export', book:'unknown' } as unknown as Action)).toHaveProperty('failure')
  const merged = XLSX.read(await send(request) as Uint8Array).Sheets.Merged
  expect([merged.B2.v, merged.B3.v, merged.B4.v, merged.B5.v]).toEqual(['','',3,4])
  expect([merged.D4.v, merged.E4.v]).toEqual(['003','3'])
  expect(await send({ kind:'export', book:'audit' })).toBeInstanceOf(Uint8Array)
  await send({ kind:'undo' })
  expect(await send(request)).toEqual(base)
  const fresh = new Session()
  expect((await fresh.handle({ state: fresh.state, revision:0, action:request })).data).toMatchObject({ failure:{code:'stale'} })
})

test('an oversized audit field leaves the merge and approved state available', async () => {
  const { send } = await start('A'.repeat(17000) + ' ', 'A'.repeat(17000))
  const draft = await send({ kind:'simulate', policy:{ ...defaults, enabled:['J02'] } }) as Page
  await send({ kind:'apply', preview:draft.report!.preview!, acknowledgeLoss:false })
  expect(await send({ kind:'export', book:'audit' })).toMatchObject({ failure:{code:'output'} })
  expect(await send({ kind:'export', book:'merged', format:'matched' })).toBeInstanceOf(Uint8Array)
  expect(await send({ kind:'undo' })).toHaveProperty('report')
})

test('bind loss approval to one preview, prevent draft export and restore two approved policies', async () => {
  const { send, first } = await start('07\n7\n003\n0', '7\n3\n0')
  expect(first.report?.current.exact).toEqual([1, 1])
  const simulate: Action = { kind: 'simulate', policy: { ...defaults, enabled: ['J07'] } }
  const initial = (await send(simulate) as Page).report!
  expect(initial.initial?.filter).toBe('atRisk')
  expect(initial.risks?.collisions).toBe(1)
  expect(await send({ kind: 'export', book: 'audit' })).toMatchObject({ failure: { code: 'stale' } })
  const accept: Action = { kind: 'apply', acknowledgeLoss: true, preview: initial.preview! }
  expect(await send({ ...accept, acknowledgeLoss: false })).toMatchObject({ failure: { code: 'loss' } })
  const fresh = (await send(simulate) as Page).report!
  expect(await send(accept)).toMatchObject({ failure: { code: 'stale' } })
  expect(await send({ ...accept, preview: fresh.preview! })).toMatchObject({ report: { current: { cleaned: [1, 1] } } })
  const second = await send({ kind: 'simulate', policy: { ...simulate.policy, placeholders: [] } }) as Page
  expect(await send({ ...accept, preview: second.report!.preview! })).toMatchObject({ report: { current: { cleaned: [2, 2] } } })
  expect(await send({ kind: 'undo' })).toMatchObject({ report: { approved: simulate.policy } })
  expect(await send({ kind: 'undo' })).toMatchObject({ report: { approved: defaults, canUndo: false } })
  expect(await send({ kind: 'export', book: 'audit' })).toBeInstanceOf(Uint8Array)
})

test('partner switch remains blocked with acknowledgement, discard preserves approved matches', async () => {
  const { send } = await start('ab', 'AB\nab ')
  const swap = async (rule: 'J02' | 'J09') => {
    const page = await send({ kind: 'simulate', policy: { ...defaults, enabled: [rule] } }) as Page
    return send({ kind: 'apply', preview: page.report!.preview!, acknowledgeLoss: true })
  }
  await swap('J09')
  expect(await swap('J02')).toMatchObject({ failure: { code: 'switch' } })
  expect(await send({ kind: 'discard' })).toMatchObject({ report: { approved: { enabled: ['J09'] } } })
})

test('a second approval swaps equal counts of gains and losses, preserving the exact workbook partners', async () => {
  const { send } = await start('07\n7\n003\nX \nNULL', '7\n3\nX\nmissing')
  const trim = (await send({ kind: 'simulate', policy: { ...defaults, enabled: ['J02'] } }) as Page).report!
  await send({ kind: 'apply', preview: trim.preview!, acknowledgeLoss: false })
  const next = (await send({ kind: 'simulate', policy: { ...defaults, enabled: ['J02', 'J07'] } }) as Page).report!
  expect(next.changes).toEqual({ pairCounts:{kept:1,atRisk:1,recovered:1,unresolved:0}, atRisk: [1, 1], recovered: [1, 1], kept: [1, 1], unresolved: [2, 1] })
  const expected = {
    atRisk: ['L:3', 'R:2'], recovered: ['L:4', 'R:3'], kept: ['L:5', 'R:4'], unresolved: ['L:2', 'L:6', 'R:5']
  } as const
  for (const filter of Object.keys(expected) as (keyof typeof expected)[]) {
    const rows = (await send({ kind: 'page', filter, offset: 0 }) as Slice).rows
    expect(rows.map(r => r.row.id)).toEqual(expected[filter])
  }
  const applied = await send({ kind: 'apply', preview: next.preview!, acknowledgeLoss: true }) as Page
  expect(applied.report?.current).toEqual(next.proposed)
  const sheets = XLSX.read(await send({ kind: 'export', book: 'audit' }) as Uint8Array).Sheets
  const { Matched, Summary } = sheets
  const { main: Left, lookup: Right } = ledgers(sheets)
  expect([measure(Summary, 'Baseline pairs')[0], measure(Summary, 'Approved pairs')[0],
    ...measure(Summary, 'Accounted rows').slice(0, 2)]).toEqual([1, 2, 5, 4])
  expect([measure(Summary, 'Exact rows')[0], measure(Summary, 'Rows matched after changes')[0]]).toEqual([0, 2])
  expect(XLSX.utils.sheet_to_json<string[]>(Matched, { header: 1 }).slice(1).map(r => r.slice(0, 2)))
    .toEqual([[4, 3], [5, 4]])
  for (const [sheet, partners] of [[Left, ['', '', 3, 4, '']], [Right, ['', 4, 5, '']]] as const) {
    expect(partners.map((_, i) => sheet['J' + (i + 2)].v)).toEqual(partners)
  }
})

test('J16 cannot claim a recovery belonging to a different group under the same policy', async () => {
  const { send, first } = await start('07\n7\n003\nX', '7\n3\nX')
  const collision = first.report!.summaries.find(f => f.code === 'J16')!
  expect(collision.examples.map(r => r.row.id)).toEqual(['L:2', 'L:3', 'R:2'])
  expect(collision.examples.some(r => r.change === 'recovered')).toBe(false)
  expect(collision.totals?.recovered).toEqual([1, 1])
  const { Findings } = XLSX.read(await send({ kind: 'export', book: 'audit' }) as Uint8Array).Sheets
  expect(Findings.K1.v).toBe('Recovered pairs across all rows')
  expect(Findings.L1.v).toBe('At-risk pairs across all rows')
})

test('only visible rows leave the session, including the last page of a probe', async () => {
  const { send, first } = await start(Array(65).fill('A ').join('\n'), 'A')
  const index = first.report!.summaries.findIndex(f => f.code === 'J02')
  expect(first.report!.summaries[index].examples).toHaveLength(5)
  const detail = await send({ kind: 'page', filter: index, offset: 50 }) as Slice
  expect(detail.count).toBe(66)
  expect(detail.rows).toHaveLength(16)
  expect(detail.rows[0].row.id).toBe('L:52')
  expect(detail.rows[15].row.id).toBe('R:2')
})

test('a rejected replacement clears just that side and cannot reuse a stale confirmed table', async () => {
  const { send } = await start('a', 'a')
  await send({ kind: 'input' })
  const input = await send({ kind: 'reject', side: 'L', code: 'format' }) as Page
  expect(input.previews.L).toBeUndefined()
  expect(input.previews.R?.count).toBe(1)
  expect(await send({ kind: 'rank' })).toHaveProperty('failure')
  expect(await send({ kind: 'export', book: 'audit' })).toHaveProperty('failure')
})

test('goal changes preserve approved pairs but invalidate output, pages and dirty edits', async () => {
  const { send } = await start('A ', 'A')
  const draft = await send({kind:'simulate', policy:{...defaults, enabled:['J02']}}) as Page
  expect(await send({kind:'goal',goal:'audit'})).toHaveProperty('failure')
  await send({kind:'apply', preview:draft.report!.preview!, acknowledgeLoss:false})
  expect(await send({kind:'goal',goal:'audit'})).toMatchObject({report:{canUndo:true,current:{cleaned:[1,1]}}})
  expect(await send({kind:'export',book:'merged',format:'matched'})).toHaveProperty('failure')
  await send({kind:'dirty'})
  expect(await send({kind:'export',book:'audit'})).toHaveProperty('failure')
  expect(await send({kind:'page',filter:'all',offset:0})).toHaveProperty('failure')
  await send({kind:'discard'})
  expect(await send({kind:'undo'})).toMatchObject({report:{current:{cleaned:[0,0]}}})
  const s = new Session()
  await s.handle({revision:1,state:0,action:{kind:'goal',goal:'matched'}})
  expect((await s.handle({revision:2,state:0,action:{kind:'goal',goal:'audit'}})).data).toHaveProperty('failure')
})

test('all goal transitions retain zero, one or both inputs and separate approval histories', async () => {
  const goals = ['audit','matched','allMain','allLookup','full','lookup','totals'] as const
  for (const goal of goals) for (const next of goals) {
    const s = new Session()
    let revision = 0
    const send = async (action:Action) => (await s.handle({state:s.state,revision:++revision,action})).data
    await send({kind:'goal',goal})
    expect((await send({kind:'goal',goal:next}) as Page).previews.L).toBeUndefined()
    const open = (side:'L'|'R')=>send({kind:'open',side,source:{name:'test.csv'},format:'csv',
      bytes:new TextEncoder().encode('ID,Value\n'+(side==='L'?'A ':'A')+',12').buffer})
    await open('L')
    expect(await send({kind:'goal',goal})).toMatchObject({previews:{L:{count:1}}})
    await open('R')
    expect(await send({kind:'goal',goal:next})).toMatchObject({view:'input',previews:{L:{count:1},R:{count:1}}})
    await send({kind:'goal',goal})
    await send({kind:'rank'})
    if (goal === 'totals') await send({kind:'profile',column:1})
    await send({kind:'confirm',columns:[0,0],amount:goal === 'totals' ? 1 : undefined,
      selection:goal === 'lookup' ? {fields:[1],missing:'x'} : undefined})
    const draft = await send({kind:'simulate',policy:{...defaults,enabled:['J02']}}) as Page
    const preview = (draft.group ?? draft.report)!.preview!
    await send({kind:'apply',preview,acknowledgeLoss:false})
    const state = s.state
    const changed = await send({kind:'goal',goal:next,restart:true}) as Page
    expect(changed.goal).toBe(next)
    expect((await s.handle({state,revision:++revision,action:{kind:'export',book:'audit'}})).data).toHaveProperty('failure')
    if ((goal==='totals') !== (next==='totals')) {
      expect(changed).toMatchObject({view:'keys',previous:[0,0]})
      expect(await send({kind:'export',book:'audit'})).toHaveProperty('failure')
    } else if (next==='lookup') {
      expect(changed.view).toBe('keys')
      expect(await send({kind:'confirm',columns:[0,0],selection:{fields:[0],missing:''}})).toMatchObject({report:{canUndo:true}})
    } else expect((changed.group ?? changed.report)?.canUndo).toBe(true)
  }
},30000)

test('mismatched output options and malformed replacements cannot recover prior files', async () => {
  const {send} = await start('a','a')
  expect(await send({kind:'export',book:'audit',format:'full'} as Action)).toHaveProperty('failure')
  expect(await send({kind:'export',book:'merged',format:'full'})).toHaveProperty('failure')
  expect(await send({kind:'open',format:'csv',bytes:new ArrayBuffer(1),side:'R'} as Action)).toMatchObject({error:{side:'R'}})
  expect(await send({kind:'rank'})).toHaveProperty('failure')
})
