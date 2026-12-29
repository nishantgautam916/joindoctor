import { readFileSync } from 'node:fs'
import { expect, test } from 'vitest'
import { Session } from '../src/session'
import type { Page, Action, Download } from '../src/protocol'
import { rowsOf } from './fixtures/workbooks'
import * as XLSX from 'xlsx'
import { defaults } from '../src/engine/model'

test('sample baseline, approved trim and Undo reconcile both formats against the audit', async () => {
  const session = new Session()
  let revision = 0
  await session.handle({ state: 0, revision: ++revision, action: { kind: 'goal', goal: 'matched' } })
  const send = async (action: Action) => (await session.handle({ state: session.state, revision: ++revision, action })).data
  for (const side of ['L', 'R'] as const) {
    const name = side === 'L' ? 'erp-export.csv' : 'app-export.csv'
    const bytes = new Uint8Array(readFileSync('public/samples/' + name)).buffer
    await send({ kind: 'open', side, format: 'csv', source: { name, sample: true }, bytes })
  }
  const rank = await send({ kind:'rank' }) as Page
  expect(rank.choices![0].score).toMatchObject({ singletons:[32,32], shared:25, unique:22, repeated:9, hits:[27,28] })
  await send({ kind:'confirm', columns:[0,0] })
  const read = async (download: Download) => {
    const bytes = await send({ kind:'export', ...download })
    expect(bytes).toBeInstanceOf(Uint8Array)
    return XLSX.read(bytes as Uint8Array).Sheets
  }
  const checkpoint = async (pairs: number) => {
    const audit = await read({ book:'audit' })
    expect(audit.Summary.B1.v).toBe('Sample data')
    const main = 'erp-export.csv (main file)', lookup = 'app-export.csv (lookup file)'
    const matched = rowsOf(audit.Matched).slice(1)
    expect(matched).toHaveLength(pairs)
    expect(matched.some(r => r[0] === 22 && r[1] === 22)).toBe(pairs === 25)
    const findings = rowsOf(audit.Findings)
    for (const [code, file] of [['J04',lookup], ['J10',main]]) {
      expect(findings.find(r => r[14] === code)?.[0]).toBe('Repeated ID in ' + file)
    }
    for (const format of ['matched', 'allMain'] as const) {
      await send({ kind:'goal', goal:format })
      const sheets = await read({ book:'merged', format })
      const merged = rowsOf(sheets.Merged).slice(1), rest = rowsOf(sheets['Not merged']).slice(1)
      expect(merged).toHaveLength(format === 'matched' ? pairs : 40)
      expect(rest).toHaveLength(81 - 2 * pairs)
      expect(merged.filter(r => r[1])).toEqual(matched)
      for (const [i, file] of [main, lookup].entries()) {
        const exceptions = rest.filter(r => r[0] === file)
        const ids = [...new Set(matched.map(r => Number(r[i]))), ...exceptions.map(r => Number(r[1]))]
        expect(ids.sort((a,b) => a-b)).toEqual(Array.from({length:40}, (_,j) => j+2))
        if (i) expect(matched.filter(r=>r[1]===33).map(r=>r[0])).toEqual([32,33])
        else expect(exceptions.find(r=>r[1]===31)?.[4]).toBe('This ID occurs more than once in ' + lookup + '.')
      }
    }
    return matched
  }
  const initial = await checkpoint(24)
  const preview = await send({ kind:'simulate', policy:{...defaults, enabled:['J02']} }) as Page
  await send({ kind:'apply', preview: preview.report!.preview!, acknowledgeLoss:false })
  await checkpoint(25)
  await send({ kind:'undo' })
  expect(await checkpoint(24)).toEqual(initial)
})

test('shipped synthetic tables expose twelve distinct diagnosis codes from the suggested ID', async () => {
  const session = new Session()
  let revision = 0
  await session.handle({ state: 0, revision: ++revision, action: { kind: 'goal', goal: 'matched' } })
  for (const side of ['L', 'R'] as const) {
    const name = side === 'L' ? 'erp' : 'app'
    const bytes = new Uint8Array(readFileSync('public/samples/' + name + '-export.csv')).buffer
    const { data } = await session.handle({ state: session.state, revision: ++revision, action: { kind: 'open', side, source: { name: name + '-export.csv', sample: true }, format: 'csv', bytes } })
    expect((data as Page).previews[side]?.count).toBe(40)
  }
  const ranked = await session.handle({ state: session.state, revision: ++revision, action: { kind: 'rank' } })
  const columns = (ranked.data as Page).choices![0].score.columns
  expect(columns).toEqual([0, 0])
  const { data } = await session.handle({ state: session.state, revision: revision + 1, action: { kind: 'confirm', columns } })
  const report = (data as Page).report!
  expect(report.current.exact).toEqual([24, 23])
  expect([...new Set(report.summaries.map(s => s.code))].sort()).toEqual([
    'J02', 'J04', 'J05', 'J06', 'J07', 'J09', 'J10', 'J11', 'J12', 'J13', 'J16', 'J17'
  ])
})
