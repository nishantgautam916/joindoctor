import { readFileSync } from 'node:fs'
import { expect, test } from 'vitest'
import { Session } from '../src/session'
import type { Page } from '../src/protocol'

test('shipped synthetic tables expose twelve distinct diagnosis codes from the suggested ID', async () => {
  const session = new Session()
  let revision = 0
  for (const side of ['L', 'R'] as const) {
    const name = side === 'L' ? 'erp' : 'app'
    const bytes = new Uint8Array(readFileSync('public/samples/' + name + '-export.csv')).buffer
    const { data } = await session.handle({ revision: ++revision, action: { kind: 'open', side, format: 'csv', bytes } })
    expect((data as Page).previews[side]?.count).toBe(40)
  }
  const ranked = await session.handle({ revision: ++revision, action: { kind: 'rank' } })
  const columns = (ranked.data as Page).choices![0].score.columns
  expect(columns).toEqual([0, 0])
  const { data } = await session.handle({ revision: revision + 1, action: { kind: 'confirm', columns } })
  const report = (data as Page).report!
  expect(report.current.exact).toEqual([22, 22])
  expect([...new Set(report.summaries.map(s => s.code))].sort()).toEqual([
    'J02', 'J04', 'J05', 'J06', 'J07', 'J09', 'J10', 'J11', 'J12', 'J13', 'J16', 'J17'
  ])
})
