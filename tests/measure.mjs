// Run with node tests/measure.mjs. This measures the Node session, including Vite overhead.
import assert from 'node:assert/strict'
import console from 'node:console'
import process from 'node:process'
import { performance } from 'node:perf_hooks'
import { TextEncoder } from 'node:util'
import { createServer } from 'vite'
import * as XLSX from 'xlsx'

const server = await createServer({ server: { middlewareMode: true, hmr: false, watch: null },
  optimizeDeps: { noDiscovery: true }, logLevel: 'error' })
try {
  const { Session } = await server.ssrLoadModule('/src/session.ts')
  const { readTable } = await server.ssrLoadModule('/src/io/read.ts')
  const { calculateGroups, compareGroups } = await server.ssrLoadModule('/src/engine/groups.ts')
  const { amount } = await server.ssrLoadModule('/src/engine/amount.ts')
  const { defaults } = await server.ssrLoadModule('/src/engine/model.ts')
  const decimalStart = performance.now()
  for (let i=0; i<50000; i++) assert.equal(amount({kind:'text',value:'-0.000125'}).value,-125n)
  const decimalMs = Math.round(performance.now()-decimalStart)
  function groupCase(single) {
    const tables = ['L','R'].map(side => ({side,names:['ID','Value'],header:1,
      rows:Array.from({length:50000},(_,i)=>({id:side+':'+(i+2),record:i+2,
        cells:[{kind:'text',value:single ? 'repeat' : 'KEY'+i},{kind:'text',value:'0.25'}]}))}))
    const input = {tables,columns:[0,0],column:1,tokens:new Map()}
    const start = performance.now()
    const groups = calculateGroups(input,defaults)
    const computed = performance.now()
    assert.equal(groups.groups.length,single ? 1 : 50000)
    assert.equal(groups.dispositions.Added,50000)
    assert.equal(groups.groups[0].total,single ? 12500 : 0.25)
    const impact = compareGroups(groups,calculateGroups(input,{...defaults,enabled:['J09']}))
    assert.deepEqual(impact.counts.kept,[50000,50000])
    console.log({decimalMs,groups:groups.groups.length,calculationMs:Math.round(computed-start),
      previewMs:Math.round(performance.now()-computed),processPeakRssKiB:process.resourceUsage().maxRSS})
  }
  groupCase(true)
  groupCase(false)
  const ids = Array.from({ length: 50000 }, (_, i) => 'ID-' + (i + 1))
  const input = new TextEncoder().encode('ID\n' + ids.join('\n'))
  const session = new Session()
  let revision = 0
  await session.handle({ state: 0, revision: ++revision, action: { kind: 'goal', goal: 'matched' } })
  const send = async action => {
    const { data } = await session.handle({ state: session.state, action, revision: ++revision })
    assert.ok(!data.failure && !data.error)
    return data
  }
  const start = performance.now()
  for (const side of ['L', 'R']) {
    const page = await send({ kind: 'open', side, source: { name: side === 'L' ? 'main.csv' : 'lookup.csv' }, format: 'csv', bytes: input.slice().buffer })
    assert.equal(page.previews[side].count, 50000)
  }
  await send({ kind: 'rank' })
  const { report } = await send({ kind: 'confirm', columns: [0, 0] })
  assert.deepEqual(report.current.exact, [50000, 50000])
  const ready = performance.now()
  const bytes = await send({ kind: 'export', book: 'audit' })
  const exported = performance.now()
  const book = XLSX.read(bytes, { type: 'array', cellHTML: false })
  assert.equal(book.Sheets.Matched.A50001.v, 50001)
  assert.equal(book.Sheets.Matched.B50001.v, 50001)
  const totals = XLSX.utils.sheet_to_json(book.Sheets.Summary, { header: 1 }).filter(r => r[0] === 'Accounted rows').at(-1)
  assert.deepEqual(totals.slice(1), [50000, 50000])
  const checked = performance.now()
  // The audit is wider than the source and can exceed the separate input budget.
  const auditImport = await readTable(bytes.buffer, 'xlsx', 'L', { header: 1, sheet: 'Matched' })
  const source = XLSX.utils.book_new()
  XLSX.utils.book_append_sheet(source, XLSX.utils.aoa_to_sheet([['ID'], ...ids.map(id => [id])]), 'IDs')
  const raw = XLSX.write(source, { type: 'array', compression: true })
  const zip = XLSX.CFB.read(new Uint8Array(raw), { type: 'buffer' })
  const expandedBytes = zip.FileIndex.reduce((sum, entry) => sum + (entry.size || 0), 0)
  const importing = performance.now()
  const result = await readTable(raw, 'xlsx', 'L', { header: 1 })
  const expanded = performance.now()
  assert.equal(result.ok, true)
  assert.equal(result.data.rows.length, 50000)
  console.log({ inputBytesPerSide: input.length, reportMs: Math.round(ready - start),
    exportMs: Math.round(exported - ready), workbookBytes: bytes.length,
    readBackMs: Math.round(checked - exported), preflightAndImportMs: Math.round(expanded - importing),
    sourceXlsxBytes: raw.byteLength, expandedBytes, auditImport: auditImport.ok ? 'ok' : auditImport.error.code,
    processPeakRssKiB: process.resourceUsage().maxRSS })
} finally {
  await server.close()
}
