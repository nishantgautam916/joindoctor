// Run with node tests/measure.mjs. This measures the Node session, including Vite overhead.
import assert from 'node:assert/strict'
import console from 'node:console'
import process from 'node:process'
import { performance } from 'node:perf_hooks'
import { TextEncoder } from 'node:util'
import { createServer } from 'vite'
import * as XLSX from 'xlsx'

// Keep the default stress case and allow a smaller run for constrained machines.
const size = process.env.JOINDOCTOR_SMALL === '1' ? 3000 : 50000
const server = await createServer({ server: { middlewareMode: true, hmr: false, watch: null },
  optimizeDeps: { noDiscovery: true }, logLevel: 'error' })
try {
  const { Session } = await server.ssrLoadModule('/src/session.ts')
  const { readTable } = await server.ssrLoadModule('/src/io/read.ts')
  const { calculateGroups, compareGroups } = await server.ssrLoadModule('/src/engine/groups.ts')
  const { amount } = await server.ssrLoadModule('/src/engine/amount.ts')
  const { defaults } = await server.ssrLoadModule('/src/engine/model.ts')
  const decimalStart = performance.now()
  for (let i=0; i<size; i++) assert.equal(amount({kind:'text',value:'-0.000125'}).value,-125n)
  const decimalMs = Math.round(performance.now()-decimalStart)
  function groupCase(single) {
    const tables = ['L','R'].map(side => ({side,names:['ID','Value'],header:1,
      rows:Array.from({length:size},(_,i)=>({id:side+':'+(i+2),record:i+2,
        cells:[{kind:'text',value:single ? 'repeat' : 'KEY'+i},{kind:'text',value:'0.25'}]}))}))
    const input = {tables,columns:[0,0],column:1,tokens:new Map()}
    const start = performance.now()
    const groups = calculateGroups(input,defaults)
    const computed = performance.now()
    assert.equal(groups.groups.length,single ? 1 : size)
    assert.equal(groups.dispositions.Added,size)
    assert.equal(groups.groups[0].total,single ? size / 4 : 0.25)
    const impact = compareGroups(groups,calculateGroups(input,{...defaults,enabled:['J09']}))
    assert.deepEqual(impact.counts.kept,[size,size])
    console.log({size,decimalMs,groups:groups.groups.length,calculationMs:Math.round(computed-start),
      previewMs:Math.round(performance.now()-computed),processPeakRssKiB:process.resourceUsage().maxRSS})
  }
  groupCase(true)
  groupCase(false)
  // Exercise a shared answer without constructing an expanded many-to-many result.
  const { baseline } = await server.ssrLoadModule('/src/engine/match.ts')
  const { projectMerge } = await server.ssrLoadModule('/src/engine/merge.ts')
  for (const format of ['allMain','allLookup']) {
    const tables = ['L','R'].map(side => ({side,names:['ID'],header:1,
      rows:Array.from({length:(side === 'L') === (format === 'allMain') ? size : 1},(_,i)=>({
        id:side+':'+(i+2),record:i+2,cells:[{kind:'text',value:'same'}]
      }))}))
    const columns = [0,0]
    const start = performance.now()
    const base = baseline(tables,columns,format === 'allMain' ? 'main' : 'lookup')
    const result = projectMerge({tables,columns,baseline:base,approved:base},format)
    assert.equal(result.merged.length,size)
    assert.equal(result.exceptions.length,0)
    assert.ok(result.merged.every((r,i)=>format === 'allMain'
      ? r.main.row.record === i+2 && r.lookup.row.record === 2
      : r.lookup.row.record === i+2 && r.main.row.record === 2))
    console.log({format,sharedPairs:size,projectionMs:Math.round(performance.now()-start)})
  }
  const ids = Array.from({ length: size }, (_, i) => 'ID-' + (i + 1))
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
    assert.equal(page.previews[side].count, size)
  }
  await send({ kind: 'rank' })
  const { report } = await send({ kind: 'confirm', columns: [0, 0] })
  assert.deepEqual(report.current.exact, [size, size])
  const ready = performance.now()
  const bytes = await send({ kind: 'export', book: 'audit' })
  const exported = performance.now()
  const book = XLSX.read(bytes, { type: 'array', cellHTML: false })
  assert.equal(book.Sheets.Matched['A'+(size+1)].v, size+1)
  assert.equal(book.Sheets.Matched['B'+(size+1)].v, size+1)
  const totals = XLSX.utils.sheet_to_json(book.Sheets.Summary, { header: 1 }).filter(r => r[0] === 'Accounted rows').at(-1)
  assert.deepEqual(totals.slice(1), [size, size])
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
  assert.equal(result.data.rows.length, size)
  console.log({ inputBytesPerSide: input.length, reportMs: Math.round(ready - start),
    exportMs: Math.round(exported - ready), workbookBytes: bytes.length,
    readBackMs: Math.round(checked - exported), preflightAndImportMs: Math.round(expanded - importing),
    sourceXlsxBytes: raw.byteLength, expandedBytes, auditImport: auditImport.ok ? 'ok' : auditImport.error.code,
    processPeakRssKiB: process.resourceUsage().maxRSS })
} finally {
  await server.close()
}
