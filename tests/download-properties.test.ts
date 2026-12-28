import * as XLSX from 'xlsx'
import { expect, test } from 'vitest'
import { defaults, rules, type Rule } from '../src/engine/model'
import { Session } from '../src/session'
import type { Action, Download, Page } from '../src/protocol'
import { rowsOf } from './fixtures/workbooks'
const files = ['main.xlsx (main file)', 'lookup.xlsx (lookup file)']

const downloads: Download[] = [{ book: 'merged', format: 'matched' }, { book: 'merged', format: 'allMain' }, { book: 'audit' }]

// Each pair has a disjoint key. Its mask specifies the minimum changes needed.
// The numeric pair uses a real XLSX number to exercise J03.
const candidates = [
  [42, '42', 1], ['A\u200b', 'A', 2], ['B\u00a0C', 'B C', 4], [' D', 'D', 8],
  ['E', 'e', 16], ['007', '7', 32], ['\u200b\u00a0F ', 'f', 30], [' 0009 ', '9', 40], ['X', 'X', 0]
] as const
type Item = { key: string | number, mask?: number, payload: string }

function generate(seed: number, slot: number) {
  const items: Item[] = candidates.map(([left, right, mask]) => ({ key: slot ? right : left, mask, payload: '' }))
  const blocked = ['', '\u200b', 'N/A', '0', '1e3', 'M', 'M', 'DUP', 'solo' + slot,
    ...(slot ? ['DUP', '008'] : ['08', '8', '00'])]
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

function check(bytes: Uint8Array[], main: Item[], lookup: Item[], mask: number) {
  const [matched, all, audit] = bytes.map(b => XLSX.read(b).Sheets)
  const data = (sheet: XLSX.WorkSheet) => rowsOf(sheet).slice(1)
  const pairs = main.flatMap((item, i) => {
    if (item.mask === undefined || (item.mask & mask) !== item.mask) return []
    const j = lookup.findIndex(other => other.mask === item.mask)
    return [[i + 2, j + 2, item.mask ? 'Matched after approved changes' : 'Exact match',
      String(item.key), item.payload, String(lookup[j].key), lookup[j].payload]]
  })
  expect(data(matched.Merged)).toEqual(pairs)
  expect(data(audit.Matched)).toEqual(pairs)
  const kept = data(all.Merged)
  expect(kept.map(r => r[0])).toEqual(main.map((_, i) => i + 2))
  expect(kept.filter(r => r[1] !== '')).toEqual(pairs)
  const exceptions = data(matched['Not merged'])
  expect(data(all['Not merged'])).toEqual(exceptions)
  const unused = [main, lookup].flatMap((items, slot) => items.flatMap((item, i) => {
    if (pairs.some(pair => pair[slot] === i + 2)) return []
    const fields = [String(item.key), item.payload]
    const blank = ['', '']
    if (!slot) {
      const row = kept[i]
      expect(row[1]).toBe('')
      expect(row.slice(3)).toEqual([...fields, ...blank])
      expect(row[2]).toBe(exceptions.find(e => e[0] === files[0] && e[1] === i + 2)![4])
    }
    return [[files[slot], i + 2, ...(slot ? [...blank, ...fields] : [...fields, ...blank])]]
  }))
  expect(exceptions.map(r => [...r.slice(0, 2), ...r.slice(7)])).toEqual(unused)
}

test('seeded source orders, every fix mask and byte-identical Undo across all three downloads', async () => {
  for (let mask = 0; mask < 64; mask++) {
    const main = generate(1100 + mask, 0), lookup = generate(2100 + mask, 1)
    const session = new Session()
    let revision = 0
  await session.handle({ state: 0, revision: ++revision, action: { kind: 'goal', goal: 'matched' } })
    const send = async (action: Action) => (await session.handle({ state: session.state, revision: ++revision, action })).data
    const save = async () => {
      const files: Uint8Array[] = []
      for (const download of downloads) {
        await send({kind:'goal', goal:download.book === 'audit' ? 'audit' : download.format})
        const bytes = await send({ kind: 'export', ...download })
        expect(bytes).toBeInstanceOf(Uint8Array)
        files.push(bytes as Uint8Array)
      }
      return files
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
    for (const download of downloads) {
      expect(await send({ kind: 'export', ...download })).toMatchObject({ failure: { code: 'stale' } })
    }
    expect(await send({ kind: 'apply', preview: preview.report!.preview!, acknowledgeLoss: true }))
      .toMatchObject({ report: { approved: { enabled } } })
    check(await save(), main, lookup, mask)
    await send({ kind: 'undo' })
    const restored = await save()
    for (const [i, bytes] of restored.entries()) expect(Buffer.compare(bytes, before[i])).toBe(0)
  }
}, 60000)
