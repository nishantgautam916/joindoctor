import * as XLSX from 'xlsx'
import { expect, test } from 'vitest'
import { defaults, rules, type Rule } from '../src/engine/model'
import { Session } from '../src/session'
import type { Action, Page, Report } from '../src/protocol'
import { rowsOf, measure } from './fixtures/workbooks'
const files = ['main.xlsx (main file)', 'lookup.xlsx (lookup file)']

const goals = ['matched','allMain','allLookup','full','audit','lookup'] as const
const selection = { fields:[1], missing:'=missing' }

// Each pair has a disjoint key. Its mask specifies the minimum changes needed.
// The numeric pair uses a real XLSX number to exercise J03.
const candidates = [
  [42, '42', 1], ['A\u200b', 'A', 2], ['B\u00a0C', 'B C', 4], [' D', 'D', 8],
  ['E', 'e', 16], ['007', '7', 32], ['\u200b\u00a0F ', 'f', 30], [' 0009 ', '9', 40], ['X', 'X', 0]
] as const
type Item = { key: string | number, mask?: number, payload: string }

function generate(seed: number, slot: number) {
  const items: Item[] = candidates.map(([left, right, mask]) => ({ key: slot ? right : left, mask, payload: '' }))
  items.push(...items.filter(item => item.mask !== undefined && item.mask % 2 === slot).map(item => ({...item})))
  const blocked = ['', '\u200b', 'N/A', '0', '1e3', 'M', 'M', 'DUP', 'solo' + slot,
    'DUP', ...(slot ? ['008'] : ['08', '8', '00'])]
  items.push(...blocked.map(key => ({ key, payload: '' })))
  for (let i = items.length - 1; i > 0; i--) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
    const j = seed % (i + 1)
    const swap = items[j]
    items[j] = items[i]
    items[i] = swap
  }
  return items.map((item, i) => ({ ...item, payload: 'source-' + slot + '-' + i }))
}

function input(items: Item[]) {
  const book = XLSX.utils.book_new()
  XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet([['ID', 'Payload'], ...items.map(i => [i.key, i.payload])]), 'Data')
  return XLSX.write(book, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer
}

type Saved = { bytes: Uint8Array, report: Report }

function check(saved: Saved[], main: Item[], lookup: Item[], mask: number) {
  const data = (sheet: XLSX.WorkSheet) => rowsOf(sheet).slice(1)
  for (const [index, {bytes,report}] of saved.entries()) {
    const goal = goals[index]
    const sheets = XLSX.read(bytes).Sheets
    const pairs = main.flatMap((item, i) => {
      if (item.mask === undefined || (item.mask & mask) !== item.mask) return []
      const left = main.filter(other => other.mask === item.mask).length
      const right = lookup.filter(other => other.mask === item.mask).length
      if (goal === 'allLookup' ? left !== 1 : goal !== 'full' && right !== 1) return []
      const label = (item.mask ? 'Matched after approved changes' : 'Exact match') +
        (left > 1 ? ' · Shared lookup row' : ' · Shared main row')
      return lookup.flatMap((other,j) => other.mask === item.mask ?
        [[i+2,j+2,label,String(item.key),item.payload,String(other.key),other.payload]] : [])
    })
    const used = [0,1].map(slot => new Set(pairs.map(pair=>pair[slot])))
    const rest = [main,lookup].flatMap((items,slot) => items.flatMap((item,i) =>
      used[slot].has(i+2) ? [] : [[files[slot],i+2]]))
    expect(report.current.pairs,goal+' '+mask).toBe(pairs.length)
    expect(measure(sheets.Summary,'Approved pairs')[0]).toBe(pairs.length)
    for (const [slot,ids] of used.entries()) {
      expect(report.current.exact[slot]+report.current.cleaned[slot]).toBe(ids.size)
      expect(measure(sheets.Summary,'Distinct rows used · '+files[slot])[0]).toBe(ids.size)
    }
    if (goal === 'audit') {
      expect(data(sheets.Matched)).toEqual(pairs)
      continue
    }
    const unused = data(sheets['Not merged'])
    expect(unused.map(r=>r.slice(0,2))).toEqual(rest)
    expect(measure(sheets.Summary,'Not merged rows')[0]).toBe(rest.length)
    const result = data(sheets[goal === 'lookup' ? 'Lookup result' : 'Merged'])
    expect(report.sample.count).toBe(result.length)
    expect(report.sample.rows).toEqual(result.slice(0,5).map(row=>row.map(String)))
    if (goal === 'lookup') {
      expect(result.map(r=>[r[0],r[1],r[5],r[6]])).toEqual(main.map((item,i) => {
        const pair = pairs.find(p=>p[0]===i+2)
        const miss = item.key === 'solo0' || (!(mask & 32) && ['08','8','00'].includes(String(item.key))) || item.mask !== undefined && main.filter(m=>m.mask===item.mask).length===1 &&
          (item.mask & mask) !== item.mask
        return [i+2,pair?.[1] ?? '',item.payload,pair?.[6] ?? (miss ? selection.missing : '')]
      }))
      continue
    }
    const ordered = goal === 'allLookup' ? [...pairs].sort((a,b)=>Number(a[1])-Number(b[1])) : pairs
    expect(result.filter(r=>r[0] && r[1])).toEqual(ordered)
    if (goal === 'matched') expect(result).toEqual(pairs)
    if (goal === 'allMain' || goal === 'allLookup') {
      const slot = goal === 'allMain' ? 0 : 1
      expect(result.map(r=>r[slot])).toEqual([main,lookup][slot].map((_,i)=>i+2))
    }
    if (goal === 'full') {
      expect(result.map(r=>r.slice(0,2))).toEqual([...pairs.map(r=>r.slice(0,2)),
        ...rest.map(([file,n])=>file===files[0] ? [n,''] : ['',n])])
    }
    for (const row of result.filter(r=>!r[0] || !r[1])) {
      const slot = row[0] ? 0 : 1
      const item = [main,lookup][slot][Number(row[slot])-2]
      const fields = [String(item.key),item.payload]
      expect(row.slice(3)).toEqual(slot ? ['','',...fields] : [...fields,'',''])
      expect(row[2]).toBe(unused.find(e=>e[0]===files[slot] && e[1]===row[slot])![4])
    }
  }
}

test('seeded source orders, every fix mask and byte-identical Undo across all six pair downloads', async () => {
  for (let mask = 0; mask < 64; mask++) {
    const main = generate(1100 + mask, 0), lookup = generate(2100 + mask, 1)
    const session = new Session()
    let revision = 0
    await session.handle({ state: 0, revision: ++revision, action: { kind: 'goal', goal: 'matched' } })
    const send = async (action: Action) => (await session.handle({ state: session.state, revision: ++revision, action })).data
    const save = async () => {
      const saved: Saved[] = []
      for (const goal of goals) {
        let page = await send({kind:'goal',goal}) as Page
        if (goal === 'lookup') page = await send({kind:'confirm',columns:[0,0],selection}) as Page
        const bytes = await send(goal === 'audit' || goal === 'lookup' ? {kind:'export',book:goal}
          : {kind:'export',book:'merged',format:goal})
        expect(bytes).toBeInstanceOf(Uint8Array)
        saved.push({bytes:bytes as Uint8Array,report:page.report!})
      }
      return saved
    }
    for (const side of ['L', 'R'] as const) {
      const left = side === 'L'
      await send({ kind: 'open', format: 'xlsx', side, bytes: input(left ? main : lookup),
        source: { name: left ? 'main.xlsx' : 'lookup.xlsx' } })
    }
    await send({ kind: 'rank' })
    await send({ kind: 'confirm', columns: [0, 0] })
    const before = await save()
    check(before, main, lookup, 0)
    const enabled: Rule[] = rules.filter((_, i) => mask & (1 << i))
    const preview = await send({ kind: 'simulate', policy: { ...defaults, enabled } }) as Page
    for (const goal of goals) {
      const action: Action = goal === 'audit' || goal === 'lookup' ? {kind:'export',book:goal}
        : {kind:'export',book:'merged',format:goal}
      expect(await send(action)).toMatchObject({ failure: { code: 'stale' } })
    }
    expect(await send({ kind: 'apply', preview: preview.report!.preview!, acknowledgeLoss: true }))
      .toMatchObject({ report: { approved: { enabled } } })
    check(await save(), main, lookup, mask)
    await send({ kind: 'undo' })
    const restored = await save()
    for (const [i, bytes] of restored.entries()) expect(Buffer.compare(bytes.bytes, before[i].bytes)).toBe(0)
  }
}, 120000)
