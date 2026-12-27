import { expect, test } from 'vitest'
import { Session } from '../src/session'
import { defaults } from '../src/engine/model'
import type { Action, Page, Slice } from '../src/protocol'

async function start(left: string, right: string) {
  const session = new Session()
  let revision = 0
  const send = async (action: Action) => (await session.handle({ revision: ++revision, action })).data
  const csv = (values: string) => new TextEncoder().encode('ID\n' + values).buffer
  await send({ kind: 'open', side: 'L', format: 'csv', bytes: csv(left) })
  await send({ kind: 'open', side: 'R', format: 'csv', bytes: csv(right) })
  await send({ kind: 'rank' })
  const first = await send({ kind: 'confirm', columns: [0, 0] }) as Page
  return { send, first }
}

test('bind loss approval to one preview, prevent draft export and restore two approved policies', async () => {
  const { send, first } = await start('07\n7\n003\n0', '7\n3\n0')
  expect(first.report?.current.exact).toEqual([1, 1])
  const simulate: Action = { kind: 'simulate', policy: { ...defaults, enabled: ['J07'] } }
  const initial = (await send(simulate) as Page).report!
  expect(initial.initial?.filter).toBe('atRisk')
  expect(initial.risks?.collisions).toBe(1)
  expect(await send({ kind: 'export' })).toMatchObject({ failure: { code: 'stale' } })
  const accept: Action = { kind: 'apply', acknowledgeLoss: true, preview: initial.preview! }
  expect(await send({ ...accept, acknowledgeLoss: false })).toMatchObject({ failure: { code: 'loss' } })
  const fresh = (await send(simulate) as Page).report!
  expect(await send(accept)).toMatchObject({ failure: { code: 'stale' } })
  expect(await send({ ...accept, preview: fresh.preview! })).toMatchObject({ report: { current: { cleaned: [1, 1] } } })
  const second = await send({ kind: 'simulate', policy: { ...simulate.policy, placeholders: [] } }) as Page
  expect(await send({ ...accept, preview: second.report!.preview! })).toMatchObject({ report: { current: { cleaned: [2, 2] } } })
  expect(await send({ kind: 'undo' })).toMatchObject({ report: { approved: simulate.policy } })
  expect(await send({ kind: 'undo' })).toMatchObject({ report: { approved: defaults, canUndo: false } })
  expect(await send({ kind: 'export' })).toBeInstanceOf(Uint8Array)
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
  expect(await send({ kind: 'export' })).toHaveProperty('failure')
})
