// Run after npm run build with node tests/production.mjs [path to Chrome].
// Pass --live to exercise the published Pages site instead of the local server.
// Set JOINDOCTOR_SMALL=1 to reduce just the cancellation fixture.
import process from 'node:process'
import { Buffer } from 'node:buffer'
import console from 'node:console'
import { performance } from 'node:perf_hooks'
import assert from 'node:assert/strict'
import { spawn, execFileSync } from 'node:child_process'
import { once } from 'node:events'
import { mkdtemp, readFile, readdir, rm, unlink, rename } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import { createServer } from 'node:http'
import { hostname, tmpdir } from 'node:os'
import { join, dirname, resolve } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import * as XLSX from 'xlsx'

const { AbortSignal, fetch, URL, WebSocket } = globalThis
const prefix = '/joindoctor/'
const live = process.argv.includes('--live')
const liveUrl = 'https://nishantgautam916.github.io' + prefix
const chromePath = process.argv.slice(2).find(arg => arg !== '--live')
const cancelRows = process.env.JOINDOCTOR_SMALL === '1' ? 3000 : 50000
// Include the inlined worker and both third-party parsers in the bundle check.
const assets = await readdir('dist/assets')
const scripts = assets.filter(f => f.endsWith('.js'))
assert.equal(scripts.length, 1)
const source = await readFile(join('dist/assets', scripts[0]), 'utf8')
assert.equal(/\bconsole\s*\.|\bfetch\(|localStorage|sessionStorage|indexedDB|sendBeacon|WebSocket|caches\.|pushState|replaceState/.test(source), false,
  'Production script includes a log, request or persistence path')
// Verify the deployed page first. Its bytes determine which two assets Chrome will load.
async function verifyLiveBuild() {
  const digest = bytes => createHash('sha256').update(bytes).digest('hex')
  const styles = assets.filter(f => f.endsWith('.css'))
  assert.equal(styles.length, 1)
  for (const file of ['index.html', 'assets/' + scripts[0], 'assets/' + styles[0]]) {
    const local = await readFile(join('dist', file))
    const response = await fetch(new URL(file === 'index.html' ? '' : file, liveUrl), {
      cache: 'no-store', signal: AbortSignal.timeout(60000)
    })
    const remote = Buffer.from(await response.arrayBuffer())
    console.log(file, response.status, remote.length, digest(remote))
    assert.equal(response.status, 200, file)
    assert.equal(digest(remote), digest(local), file + ' differs from the local build')
  }
}

if (live) await verifyLiveBuild()
const server = createServer(async (req, res) => {
  const asset = req.url.slice(prefix.length) || 'index.html'
  const type = asset.endsWith('.js') ? 'text/javascript' : asset.endsWith('.css') ? 'text/css' : 'text/html'
  if (!req.url.startsWith(prefix) || !/^(index\.html|assets\/[\w.-]+\.(css|js))$/.test(asset)) {
    res.writeHead(404).end()
    return
  }
  try {
    const data = await readFile(join('dist', asset))
    res.writeHead(200, { 'Content-Type': type, 'Cache-Control': 'no-store' }).end(data)
  } catch { res.writeHead(404).end() }
})
const profile = await mkdtemp(join(tmpdir(), 'joindoctor-test-'))
const chrome = spawn(chromePath || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe', [
  '--headless', '--disable-background-networking', '--disable-extensions', '--no-first-run',
  '--no-default-browser-check', '--remote-debugging-port=0', '--user-data-dir=' + profile, 'about:blank'
], { windowsHide: true, stdio: 'ignore' })
const exited = once(chrome, 'exit')
const requests = [], failures = [], pending = new Map()
let localBlobs = 0, completed = 0
let browser, socket, next = 0, monitoring = false

async function waitFor(check, description, timeoutMs = 10000) {
  const until = Date.now() + timeoutMs
  while (Date.now() < until) {
    const result = await check()
    if (result) return result
    await delay(25)
  }
  throw new Error('Timeout waiting for ' + description)
}

function call(method, params = {}, sessionId) {
  const id = ++next
  return new Promise((resolve, reject) => {
    pending.set(id, { resolve, reject })
    socket.send(JSON.stringify({ id, method, params, sessionId }))
  })
}

function receive(event) {
  const { id, method, params, result, error } = JSON.parse(event.data)
  if (id) {
    const request = pending.get(id)
    pending.delete(id)
    if (error) request.reject(new Error(error.message))
    else request.resolve(result)
  } else if (method === 'Browser.downloadProgress' && params.state === 'completed') {
    completed++
  } else if (method === 'Target.attachedToTarget' && params.targetInfo.type === 'worker') {
    const session = params.sessionId
    Promise.all(['Network.enable', 'Runtime.enable'].map(m => call(m, {}, session)))
      .then(() => call('Runtime.runIfWaitingForDebugger', {}, session))
      .catch(() => failures.push('Worker monitoring failed'))
  } else if (method === 'Network.requestWillBeSent' && monitoring) {
    const scheme = params.request.url.split(':')[0]
    if (scheme === 'blob') localBlobs++
    else requests.push(scheme)
  } else if (['Runtime.consoleAPICalled', 'Runtime.exceptionThrown', 'Log.entryAdded'].includes(method)) {
    failures.push(method)
  }
}

async function connect() {
  if (!live) {
    server.listen(0, '127.0.0.1')
    await once(server, 'listening')
  }
  const port = await waitFor(async () => {
    try { return (await readFile(join(profile, 'DevToolsActivePort'), 'utf8')).split('\n')[0] }
    catch { return false }
  }, 'Chrome')
  const endpoint = 'http://127.0.0.1:' + port
  browser = await (await fetch(endpoint + '/json/version')).json()
  socket = new WebSocket(browser.webSocketDebuggerUrl)
  await once(socket, 'open')
  socket.addEventListener('message', receive)
  const { targetInfos } = await call('Target.getTargets')
  const page = targetInfos.find(t => t.type === 'page')
  const { sessionId } = await call('Target.attachToTarget', { targetId: page.targetId, flatten: true })
  const send = (method, params) => call(method, params, sessionId)
  await send('Page.enable')
  await send('Runtime.enable')
  await send('Network.enable')
  await send('Log.enable')
  await send('Target.setAutoAttach', { autoAttach: true, waitForDebuggerOnStart: true, flatten: true })
  await call('Browser.setDownloadBehavior', { behavior: 'allow', downloadPath: profile, eventsEnabled: true })
  return send
}

function checkPackage(bytes, book) {
  const zip = XLSX.CFB.read(bytes, {type:'buffer'})
  const machine = hostname().toLowerCase()
  const parts = zip.FileIndex.map(entry => Buffer.from(entry.content ?? []).toString('utf8'))
  // Check uncompressed text, including properties and relationship targets.
  for (const part of parts) {
    assert.ok(!part.toLowerCase().includes(machine), 'Machine name in package')
    assert.ok(!/(?:\b[a-z]:[\\/]|file:\/\/|\\\\[\w.-]+\\|\/(?:users|home|tmp|var)\/)/i.test(part), 'Absolute path in package')
    assert.ok(!/TargetMode="External"|<f(?:\s|>)/.test(part), 'External target or formula')
  }
  const xml = path => parts[zip.FullPaths.indexOf('Root Entry/xl/'+path+'.xml')]
  assert.match(xml('styles'), /<cellXfs count="11">/)
  for (const [i,name] of book.SheetNames.entries()) {
    const sheet = xml('worksheets/sheet'+(i+1))
    const range = book.Sheets[name]['!ref']
    assert.match(sheet, /<c s="[1-9]" r="A1"/)
    if (i) assert.match(sheet, /<pane ySplit="1" topLeftCell="A2" [^>]*state="frozen"/)
    else assert.ok(!sheet.includes('<pane '))
    assert.deepEqual([...sheet.matchAll(/<autoFilter ref="([^"]+)"/g)].map(m=>m[1]),
      i && XLSX.utils.decode_range(range).e.r ? [range] : [])
  }
}

async function exercise(send) {
  const url = live ? liveUrl : 'http://127.0.0.1:' + server.address().port + prefix
  console.log('Testing', url)
  const evaluate = async expression => {
    const { result, exceptionDetails } = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true })
    assert.ok(!exceptionDetails, 'Page expression failed')
    return result.value
  }
  const ready = (selector, timeoutMs) => waitFor(() => evaluate(
    'document.querySelector("#app[aria-busy=false]") && !!document.querySelector(' + JSON.stringify(selector) + ')'
  ), selector, timeoutMs)
  const key = async (key, code, virtualKey, modifiers = 0) => {
    for (const type of ['keyDown', 'keyUp']) {
      const text = key === 'Enter' ? '\r' : key === ' ' ? ' ' : ''
      await send('Input.dispatchKeyEvent', { type, key, code, text, windowsVirtualKeyCode: virtualKey, modifiers })
    }
  }
  const press = async (selector, space = false) => {
    await waitFor(async () => {
      if (await evaluate('document.activeElement.matches(' + JSON.stringify(selector) + ')')) return true
      await key('Tab', 'Tab', 9)
      return false
    }, 'keyboard focus on ' + selector)
    await key(space ? ' ' : 'Enter', space ? 'Space' : 'Enter', space ? 32 : 13)
  }
  const chooseKey = async () => {
    await ready('input[name=key]')
    await press('#suggestion-0', true)
    await press('#confirm')
    await ready('#J02')
  }
  const rows = sheet => XLSX.utils.sheet_to_json(sheet, { header: 1, defval: '' }).slice(1)
  const sampleTabs = ['Main · erp-export.csv', 'Lookup · app-export.csv']
  const sampleFiles = ['erp-export.csv (main file)', 'app-export.csv (lookup file)']
  const download = async (kind, count, tabs = sampleTabs, excelCopy) => {
    const selector = '#' + kind, before = completed
    await press(selector)
    await ready(selector)
    assert.equal(await evaluate('document.activeElement.id'), kind, 'Return focus after saving')
    assert.equal(await evaluate('document.querySelector("#status").textContent'),
      ({merged:'Merged workbook',audit:'Audit report',totals:'Totals workbook',counts:'Counts workbook',lookup:'Lookup workbook'})[kind] + ' prepared for download.')
    const path = join(profile, 'JoinDoctor-' + kind + '.xlsx')
    await waitFor(() => completed === before + 1, 'Chrome to finish writing the workbook')
    const bytes = await readFile(path)
    const book = XLSX.read(bytes, { type: 'buffer' })
    checkPackage(bytes,book)
    if (process.env.JOINDOCTOR_EXCEL === '1') {
      const name = excelCopy || 'extra-' + completed
      await rename(path, join(profile, name + '.xlsx'))
    }
    else await unlink(path)
    if (kind === 'totals' || kind === 'counts') {
      assert.deepEqual(book.SheetNames,['Summary','Main result','By ID','Lookup rows'])
      assert.equal(rows(book.Sheets['By ID']).length,count)
      return book.Sheets
    }
    assert.deepEqual(book.SheetNames, kind === 'lookup' ? ['Summary','Lookup result','Not merged'] : kind === 'merged' ? ['Summary', 'Merged', 'Not merged'] :
      ['Summary', 'Matched', ...tabs, 'Findings'])
    assert.equal(rows(book.Sheets.Summary).find(r => r[0] === 'Approved pairs')[1], count)
    const summary = rows(book.Sheets.Summary)
    const measure = label => summary.findLast(r=>r[0]===label).slice(1)
    const balance = await evaluate('Array.from(document.querySelectorAll(".balance p"),p=>p.textContent)')
    const names = measure('File label').slice(0,2)
    assert.deepEqual(balance,names.map((name,i)=>name+' · '+measure('Input rows')[i]+' rows = '+
      measure('Distinct rows used · '+name)[0]+' used + '+measure('Total outside merge')[i]+' outside the merge'))
    assert.equal(book.Sheets.Summary.B1.v, tabs === sampleTabs ? 'Sample data' : 'Private data')
    return book.Sheets
  }
  const tableText = selector => evaluate(`Array.from(document.querySelectorAll('${selector} tr'),tr=>
    Array.from(tr.cells,cell=>cell.textContent))`)
  const checkTable = (shown, sheet, limit) => {
    const grid = XLSX.utils.sheet_to_json(sheet,{header:1,defval:''})
    assert.deepEqual(shown,grid.slice(0,limit).map(row=>row.map(String)))
  }
  const pickMerge = async (goal = 'matched') => {
    await ready('#goal-merge')
    await press('#goal-merge')
    await press('#goal-' + goal)
  }
  const checkSample = async (count, auditFirst = false) => {
    const details = new Map()
    for (const filter of ['exact', 'cleaned', 'excluded', 'ambiguous', 'leftOnly', 'rightOnly']) {
      const selector = '#filter-' + filter
      if (await evaluate('document.querySelector("' + selector + '").disabled')) continue
      await press(selector)
      await ready('#rows h3')
      const displayed = await evaluate(`Array.from(document.querySelectorAll('#rows tbody tr'), tr => {
        const cells = tr.cells
        return [tr.querySelector('summary').textContent, {
          fields: Array.from(cells[0].querySelectorAll('p'), p => p.textContent.split(' · ').at(-1)),
          partner: cells[3].textContent, status: cells[4].textContent, evidence: cells[5].textContent
        }]
      })`)
      for (const [id, row] of displayed) {
        assert.ok(!details.has(id))
        details.set(id, row)
      }
      await press('#rows button')
    }
    assert.equal(details.size, 80)
    const matchedPreview = await tableText('.output')
    await press('#continue')
    await ready('#merged')
    const rest = 81 - count * 2
    assert.deepEqual(await evaluate('Array.from(document.querySelectorAll(".preview-counts"), p => p.textContent)'),
      [count].map(n => 'Merged · ' + n + ' rows   |   Not merged · ' + rest + ' rows'))
    const first = auditFirst && await download('audit', count, sampleTabs, 'audit')
    const only = await download('merged', count, sampleTabs, auditFirst && 'matched')
    const audit = first || await download('audit', count)
    checkTable(matchedPreview,only.Merged,6)
    for (const [i, tab] of sampleTabs.entries()) {
      const ledger = rows(audit[tab])
      assert.deepEqual(ledger.map(r => r[0]), Array.from({ length: 40 }, (_, j) => j + 2))
      for (const row of ledger) {
        const id = sampleFiles[i] + ' · record ' + row[0]
        const shown = details.get(id)
        assert.deepEqual(shown.fields, row.slice(14))
        assert.equal(shown.partner, typeof row[9] === 'string' && row[9] ? row[9] : row[9] ? sampleFiles[1 - i] + ' · record ' + row[9] : '—')
        assert.equal(shown.status, row[8])
        if (!row[9]) {
          assert.ok(shown.evidence.includes(row[10] + ' ' + row[11] + ' Affected file · ' + row[12]))
          const exception = rows(only['Not merged']).find(r => r[0] === sampleFiles[i] && r[1] === row[0])
          assert.deepEqual(exception.slice(4, 7), row.slice(10, 13))
        }
      }
    }
    for (const pair of rows(only.Merged)) {
      const main = details.get(sampleFiles[0] + ' · record ' + pair[0])
      const lookup = details.get(sampleFiles[1] + ' · record ' + pair[1])
      assert.equal(main.partner, sampleFiles[1] + ' · record ' + pair[1])
      assert.deepEqual(pair.slice(2), [main.status, ...main.fields, ...lookup.fields])
    }
    assert.deepEqual(rows(only.Merged), rows(audit.Matched))
    assert.equal(rows(audit.Matched).length, count)
    assert.equal(rows(only['Not merged']).length, rest)
    assert.equal(rows(audit['Main · erp-export.csv']).length, 40)
    assert.equal(rows(audit['Lookup · app-export.csv']).length, 40)
    assert.equal(rows(audit.Matched).some(r => r[0] === 22 && r[1] === 22), count === 25)
    await press('#change-goal')
    await pickMerge('allMain')
    await ready('#continue')
    const mainPreview = await tableText('.output')
    await press('#continue')
    await ready('#merged')
    const all = await download('merged', count, sampleTabs, auditFirst && 'allMain')
    checkTable(mainPreview,all.Merged,6)
    assert.deepEqual(rows(all.Merged).map(r => r[0]), Array.from({length: 40}, (_, i) => i+2))
    assert.deepEqual(rows(all.Merged).filter(r => r[1]), rows(audit.Matched))
    assert.deepEqual(rows(all['Not merged']), rows(only['Not merged']))
    for (const row of rows(all.Merged).filter(r => !r[1])) {
      const main = details.get(sampleFiles[0] + ' · record ' + row[0])
      assert.ok(main.evidence.includes(row[2]))
      assert.deepEqual(row.slice(3), [...main.fields, '', '', '', ''])
    }
    assert.equal(rows(all.Merged).find(r => r[0] === 31)[2], 'This ID occurs more than once in app-export.csv (lookup file).')
    await press('#back')
    await press('#change-goal')
    await pickMerge()
    await ready('#J02')
  }
  const upload = async (side, name) => {
    const { root } = await send('DOM.getDocument')
    const { nodeId } = await send('DOM.querySelector', { nodeId: root.nodeId, selector: '#file' + side })
    await send('DOM.setFileInputFiles', { nodeId, files: [resolve('tests/fixtures/golden', name)] })
    await ready('#header' + side)
  }
  const layout = async (width, height, deviceScaleFactor = 1) => {
    await send('Emulation.setDeviceMetricsOverride', { width, height, mobile: false, deviceScaleFactor })
    assert.equal(await evaluate('document.documentElement.scrollWidth <= innerWidth'), true)
    assert.equal(await evaluate('devicePixelRatio'), deviceScaleFactor)
  }
  // Live navigation can take longer than local UI updates, especially on an uncached reload.
  const navigationTimeoutMs = live ? 60000 : 10000
  await send('Page.navigate', { url })
  await ready('#goal-merge', navigationTimeoutMs)
  assert.match(await evaluate('document.querySelector("meta[http-equiv=Content-Security-Policy]").content'), /connect-src 'none'/)
  const historyLength = await evaluate('history.length')
  await layout(1280, 720)
  assert.equal(await evaluate('document.querySelectorAll(".goal svg").length'),4)
  assert.ok(await evaluate('document.querySelector(".goals").getBoundingClientRect().bottom <= innerHeight'))
  await evaluate(`(() => {
    const create = URL.createObjectURL.bind(URL), revoke = URL.revokeObjectURL.bind(URL)
    const active = new Set()
    window.activeDownloads = () => active.size
    URL.createObjectURL = blob => {
      const url = create(blob)
      if (blob.type.includes('spreadsheetml')) active.add(url)
      return url
    }
    URL.revokeObjectURL = url => { active.delete(url); revoke(url) }
  })()`)
  monitoring = true
  await send('Network.setBlockedURLs', { urls: ['http://*', 'https://*'] })
  await send('Network.emulateNetworkConditions', { offline: true, latency: 0, downloadThroughput: 0, uploadThroughput: 0 })
  await pickMerge(); await ready('.sample')
  await press('.sample')
  await ready('input[name=key]')
  assert.match(await evaluate('document.querySelector(".candidate strong").textContent'), /Order ID.*Reference/)
  await chooseKey()
  assert.equal(await evaluate('document.querySelector(".snapshot h2").textContent'), '24 confirmed pairs')
  await checkSample(24)
  await press('#J02', true)
  await ready('#apply:enabled')
  assert.equal(await evaluate('document.querySelector(".snapshot h3").textContent'), '25 proposed pairs')
  const changes = await evaluate('document.querySelector(".changes").textContent')
  assert.match(changes, /Recovered · 1 pair/)
  assert.match(changes, /At risk · 0 pairs/)
  await press('#apply')
  await ready('#undo:enabled')
  assert.equal(await evaluate('document.querySelector(".snapshot h2").textContent'), '25 confirmed pairs')
  await checkSample(25, true)
  await press('#undo')
  await ready('#undo:disabled')
  assert.equal(await evaluate('document.querySelector(".snapshot h2").textContent'), '24 confirmed pairs')
  await checkSample(24)
  await waitFor(() => evaluate('window.activeDownloads() === 0'), 'download URL revocation')
  await press('#edit-tables')
  await ready('#rank:enabled')
  await upload('L', 'J03-L.xlsx')
  assert.ok(await evaluate('!document.querySelector("#menuL") && document.querySelector(".controls .control strong").textContent === "Data"'))
  assert.ok(await evaluate('document.querySelector(".controls").textContent.includes("Sheet inside this Excel file")'))
  assert.ok(await evaluate('!document.querySelector(".sample-tag") && document.querySelector("#fileR").getAttribute("aria-label").includes("app-export.csv")'))
  await press('#updateL')
  await ready('#rank:enabled')
  console.log('Sample keyboard workflow, both formats, audit, approval, Back and Undo verified')
  await press('#reset')
  await pickMerge(); await ready('.sample')
  await layout(640, 360, 2)
  for (const side of ['L', 'R']) {
    const book = XLSX.utils.book_new()
    const data = side === 'L' ? [['ID', 'Name'], ['A', '=1+1'], ['B', 'Main']]
      : [['ID', 'State'], ['C', 'Unused'], ['A', '@SUM(A1)']]
    XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet(data), 'Projects')
    const bytes = XLSX.write(book, { type: 'base64', bookType: 'xlsx' })
    await evaluate(`(() => {
      const transfer = new DataTransfer()
      const data = Uint8Array.from(atob('${bytes}'), ch => ch.charCodeAt(0))
      transfer.items.add(new File([data], 'Projects.xlsx'))
      const picker = document.querySelector('#file${side}')
      picker.files = transfer.files
      picker.dispatchEvent(new Event('change'))
    })()`)
    await ready('#header' + side)
  }
  assert.deepEqual(await evaluate('Array.from(document.querySelectorAll(".controls div.control"), c => c.textContent)'),
    Array(2).fill('Sheet inside this Excel fileProjects'))
  assert.equal(await evaluate('document.querySelectorAll(".controls select").length'), 0)
  assert.deepEqual(await evaluate('Array.from(document.querySelectorAll(".controls label,.controls button"), c => c.textContent)'),
    ['main', 'lookup'].flatMap(role => ['Row that contains the column names in ', 'Update ']
      .map(prefix => prefix + 'Projects.xlsx (' + role + ' file)')))
  await press('#rank')
  await chooseKey()
  await press('#continue')
  await ready('#merged')
  const tabs = ['Main · Projects.xlsx', 'Lookup · Projects.xlsx']
  const projects = await download('merged', 1, tabs)
  const report = await download('audit', 1, tabs)
  const expected = [[2, 3, 'Exact match', 'A', '=1+1', 'A', '@SUM(A1)']]
  assert.deepEqual(rows(projects.Merged), expected)
  assert.deepEqual(rows(report.Matched), expected)
  assert.deepEqual(rows(projects['Not merged']).map(r => r.slice(0, 2)),
    [['Projects.xlsx (main file)', 3], ['Projects.xlsx (lookup file)', 2]])
  assert.equal(projects.Merged.E2.f, undefined)
  assert.equal(report.Matched.G2.f, undefined)
  await press('#reset')
  await pickMerge(); await ready('.sample')
  console.log('Two single-sheet XLSX files, plain sheet names and both downloads verified')
  await upload('L', 'inventory-L.xlsx')
  await press('#menuL', true)
  await key('ArrowDown', 'ArrowDown', 40)
  await key('Enter', 'Enter', 13)
  await press('#updateL')
  await ready('#headerL')
  await upload('R', 'inventory-R.csv')
  await press('#rank')
  await chooseKey()
  await press('#J03', true)
  await ready('#apply:enabled')
  await press('#apply')
  await ready('#undo:enabled')
  assert.equal(await evaluate('document.querySelector(".snapshot h2").textContent'), '4 confirmed pairs')
  await layout(640, 360, 2)
  await press('#reset')
  await pickMerge(); await ready('.sample')
  console.log('Mixed XLSX/CSV keyboard workflow verified at 640 × 360 CSS pixels, scale factor 2')
  for (const side of ['L', 'R']) {
    await evaluate(`(() => {
      const data = new DataTransfer()
      const ids = Array.from({ length: ${cancelRows} }, (_, i) => 'ID-' + i)
      data.items.add(new File(['ID\\n' + ids.join('\\n')], 'synthetic.csv'))
      const field = document.querySelector('#file${side}')
      field.files = data.files
      field.dispatchEvent(new Event('change'))
    })()`)
    await ready('#header' + side)
  }
  await press('#rank')
  await ready('input[name=key]')
  await press('#suggestion-0', true)
  await press('#confirm')
  await waitFor(() => evaluate('!document.querySelector("#busy").hidden'), 'busy state')
  const start = performance.now()
  await press('#cancel')
  await ready('#goal-merge')
  const cancelMs = Math.round(performance.now() - start)
  assert.equal(await evaluate('document.querySelector("#context").textContent'), '')
  await pickMerge(); await ready('.sample')
  await press('.sample')
  await ready('input[name=key]')
  await press('#reset')
  await pickMerge(); await ready('.sample')
  const putFile = (side, text) => evaluate(`(() => {
    const data = new DataTransfer()
    data.items.add(new File([${JSON.stringify(text)}], 'synthetic.csv'))
    const field = document.querySelector('#file${side}')
    field.files = data.files
    field.dispatchEvent(new Event('change'))
  })()`)
  const exactCsv = 'ID\n' + Array.from({length:3000}, (_, i) => 'item-' + i).join('\n')
  for (const side of ['L','R']) {
    await putFile(side, exactCsv)
    await ready('#header' + side)
  }
  await press('#rank')
  await chooseKey()
  await press('#continue')
  await ready('#audit')
  const saved = completed
  await press('#audit')
  await waitFor(() => evaluate('!document.querySelector("#busy").hidden'), 'export in progress')
  await press('#cancel')
  await pickMerge(); await ready('.sample')
  assert.equal(completed, saved)
  assert.equal(await evaluate('window.activeDownloads()'), 0)
  console.log('Cancelled a pending audit export and returned to an empty session')
  await putFile('L', 'ID,Value\nA,1\nB,2\nC,3\nD,4\nwrong')
  await ready('#alert a')
  assert.equal(await evaluate('document.activeElement.id'), 'alert')
  await press('#alert a')
  assert.equal(await evaluate('document.activeElement.id'), 'menuL')
  const header = '<script>window.executed=true</script>'
  const value = '<img src=x onerror=window.executed=true>'
  await putFile('L', header + ',Note\nA,' + value)
  await ready('.range')
  assert.equal(await evaluate('document.body.textContent.includes(' + JSON.stringify(header) + ')'), true)
  assert.equal(await evaluate('document.body.textContent.includes(' + JSON.stringify(value) + ')'), true)
  assert.equal(await evaluate('!!window.executed || !!document.querySelector("#app script,#app img")'), false)
  await putFile('R', 'ID,Flag\nA,yes')
  await ready('#rank:enabled')
  await press('#rank')
  await chooseKey()
  await press('#filter-exact')
  await ready('#rows h3')
  await press('#rows button')
  assert.equal(await evaluate('document.activeElement.matches("#filter-exact")'), true)
  await layout(640, 360, 2)
  console.log('Error recovery, inert headers and cells, and return focus verified')
  await press('#reset')
  await pickMerge(); await ready('.sample')
  await putFile('L', 'ID\n07\n7\n003\nX')
  await ready('#headerL')
  await putFile('R', 'ID\n7\n3\nX')
  await ready('#rank:enabled')
  await press('#rank')
  await chooseKey()
  const collision = await evaluate('Array.from(document.querySelectorAll(".finding")).find(f => f.textContent.includes("J16")).textContent')
  assert.match(collision, /Across all rows/)
  await press('#J07', true)
  await ready('#ack')
  assert.equal(await evaluate('document.querySelector("#apply").disabled && document.querySelector("#continue").disabled'), true)
  assert.match(await evaluate('document.querySelector(".changes").textContent'), /At risk.*Recovered.*Needs a decision.*Kept/)
  assert.match(await evaluate('document.querySelector("#ack").parentElement.textContent'), /remove 1 confirmed pair/)
  await press('.changes .risk')
  await ready('#rows button')
  assert.deepEqual(await evaluate('Array.from(document.querySelectorAll("#rows td summary"), s => s.textContent)'), ['synthetic.csv (main file) · record 3', 'synthetic.csv (lookup file) · record 2'])
  await press('#rows button')
  assert.equal(await evaluate('document.activeElement.matches(".changes .risk")'), true)
  await press('#ack', true)
  await evaluate('document.querySelector("#tokens").dispatchEvent(new Event("input"))')
  assert.ok(await evaluate('document.querySelector("#apply").disabled && !document.querySelector("#ack").checked && document.querySelector("#continue").disabled && document.querySelector("#decisions").inert'))
  await press('#J07', true)
  await ready('#apply:enabled')
  await press('#J07', true)
  await ready('#ack')
  await press('#ack', true)
  await press('#apply')
  await ready('#undo:enabled')
  assert.equal(await evaluate('document.querySelector(".snapshot h2").textContent'), '2 confirmed pairs')
  console.log('Whole-policy totals, loss review and acknowledgement verified')
  await press('#reset')
  await pickMerge(); await ready('.sample')
  const orders = Array.from({ length: 32 }, (_, i) => 'ORD-' + (i + 1))
  const csv = rows => 'Row,Order\n' + rows.map((id, i) => (i + 1) + ',' + id).join('\n')
  await putFile('L', csv(orders.map((id, i) => i < 2 ? id : id + ' ')))
  await ready('#headerL')
  await putFile('R', csv([...orders].reverse()))
  await ready('#rank:enabled')
  assert.deepEqual(await evaluate('Array.from(document.querySelectorAll(".controls label, .controls button"), c => c.firstChild.textContent)'),
    ['main', 'lookup'].flatMap(role => ['Delimiter in ', 'Row that contains the column names in ', 'Update ']
      .map(prefix => prefix + 'synthetic.csv (' + role + ' file)')))
  await press('#rank')
  await ready('input[name=key]')
  assert.equal(await evaluate('document.querySelector(".candidate strong").textContent'), 'synthetic.csv (main file) · 1 · Row ↔ synthetic.csv (lookup file) · 1 · Row')
  assert.match(await evaluate('document.querySelector(".candidate").textContent'), /row numbers/)
  assert.doesNotMatch(await evaluate('document.querySelectorAll(".candidate")[1].textContent'), /row numbers/)
  assert.equal(await evaluate('document.querySelector("#confirm").disabled'), true)
  assert.equal(await evaluate('!!document.querySelector(".candidate input:checked")'), false)
  await press('#suggestion-0', true)
  await key('ArrowDown', 'ArrowDown', 40)
  assert.deepEqual(await evaluate('Array.from(document.querySelectorAll(".stack select"), s => s.selectedIndex)'), [1, 1])
  await press('#confirm')
  await ready('#J02')
  assert.equal(await evaluate('document.querySelector(".snapshot h2").textContent'), '2 confirmed pairs')
  await press('#J02', true)
  await ready('#apply:enabled')
  await press('#next')
  await waitFor(() => evaluate('document.querySelector("#rows caption")?.textContent === "Rows 51–60 of 60"'), 'second page')
  assert.equal(await evaluate('document.activeElement.matches("#rows h3")'), true, 'Focus on the next page of preview evidence')
  await press('#prev')
  await waitFor(() => evaluate('document.querySelector("#rows caption")?.textContent === "Rows 1–50 of 60"'), 'first page')
  assert.equal(await evaluate('document.activeElement.matches("#rows h3")'), true, 'Focus on the previous page of preview evidence')
  console.log('Row-number distractor, keyboard override and preview pagination verified')
  for (const [a, b, expected] of [
    ['ID\nA\nA', 'ID\nA', 'Shared IDs repeat. Check which file can supply one answer.'],
    ['ID\n A', 'ID\nA', 'Possible after Trim outer spaces'],
    ['ID,Key\nA,A', 'ID,Key\nA,A', 'These choices have equal evidence.'],
    ['ID\nX', 'ID\nY', 'No shared ID evidence. Choose both columns manually.']
  ]) {
    await press('#reset')
    await pickMerge(); await ready('.sample')
    await putFile('L', a)
    await ready('#headerL')
    await putFile('R', b)
    await ready('#rank:enabled')
    await press('#rank')
    await ready('#confirm:disabled')
    assert.ok(await evaluate('document.querySelector(".choices").textContent.includes(' + JSON.stringify(expected) + ')'))
  }
  await press('.stack select', true)
  await key('Home', 'Home', 36)
  await key('Enter', 'Enter', 13)
  await press('.stack label:last-of-type select', true)
  await key('Home', 'Home', 36)
  await key('Enter', 'Enter', 13)
  await ready('#confirm:enabled')
  await press('#confirm')
  await ready('#continue')
  await press('#continue')
  await ready('#merged')
  assert.ok(await evaluate('document.querySelector(".downloads").textContent.includes("No pairs were confirmed.")'))
  await layout(640, 360, 2)
  console.log('Duplicate-only, tentative, tied and empty suggestions, manual selection and zero pairs verified')
  await send('Emulation.setEmulatedMedia',{features:[{name:'forced-colors',value:'active'},{name:'prefers-reduced-motion',value:'reduce'}]})
  for (const goal of ['audit','allMain','allLookup','full','lookup','totals','counts']) {
    await press('#reset')
    await ready('#goal-merge')
    await layout(320,640)
    if (['allMain','allLookup','full'].includes(goal)) await pickMerge(goal)
    else await press('#goal-'+(goal === 'counts' ? 'totals' : goal))
    await ready('.sample')
    await press('.sample')
    await ready('#suggestion-0')
    await layout(320,640)
    assert.match(await evaluate('document.querySelector(".candidate strong").textContent'), /Order ID.*Reference/)
    await press('#suggestion-0',true)
    if (goal === 'counts') {
      await press('#sum',true)
      await key('ArrowDown','ArrowDown',40)
      assert.ok(await evaluate('document.querySelector("#count-only").checked'))
    }
    if (goal === 'lookup') await press('.stack fieldset input[type=checkbox]',true)
    if (goal === 'totals') {
      await press('#amount',true)
      await key('Home','Home',36)
      await key('ArrowDown','ArrowDown',40)
      await key('ArrowDown','ArrowDown',40)
      await key('Enter','Enter',13)
      await ready('#confirm:enabled')
      assert.match(await evaluate('document.querySelector("#profile").textContent'),/40 numeric/)
    }
    await ready('#confirm:enabled')
    await press('#confirm')
    await ready('#continue')
    await layout(320,640)
    const grouped = goal === 'counts' || goal === 'totals'
    const preview = await tableText(grouped ? '.results > .scroll' : '.output')
    const figures = await evaluate('Array.from(document.querySelectorAll(".figures strong"),s=>Number(s.textContent))')
    if (goal === 'audit') {
      const metricRows = selector => evaluate(`Array.from(document.querySelectorAll('${selector} strong'),
        s => s.textContent.match(/[0-9]+ in /g).map(n => parseInt(n,10)))`)
      const counts = await metricRows('.snapshot .metrics')
      console.log('Audit row counts', counts)
      assert.deepEqual(counts, [[4,3],[3,5],[9],[9],[24,23],[0,0]])
      await press('#J02', true)
      await ready('#apply:enabled')
      const changes = await metricRows('.changes')
      assert.deepEqual(changes, [[1,1],[0,0],[15,16],[24,23]])
      await press('#apply')
      await ready('#undo:enabled')
      assert.equal(await evaluate('document.querySelector(".snapshot h2").textContent'), '25 confirmed pairs')
      await press('#undo')
      await ready('#undo:disabled')
      assert.equal(await evaluate('document.querySelector(".snapshot h2").textContent'), '24 confirmed pairs')
    }
    const groupTables = []
    if (grouped) {
      for (const button of ['Inspect groups', 'Inspect amounts'].slice(0,goal==='counts' ? 1 : 2)) {
        await press('.results > .actions button:nth-child('+(groupTables.length+1)+')')
        await ready('#rows table')
        assert.ok((await evaluate('document.querySelector("#rows h3").textContent')).startsWith(button))
        groupTables.push(await tableText('#rows'))
        await press('#rows .actions button:last-child')
      }
    }
    await press('#continue')
    const book = ['full','allMain','allLookup'].includes(goal) ? 'merged' : goal
    await ready('#'+book)
    await layout(320,640)
    const sheets = await download(book,goal === 'totals' || goal === 'counts' ? 25 : goal === 'full' ? 26 : 24,sampleTabs,goal === 'audit' || goal === 'allMain' ? undefined : goal)
    if (grouped) {
      checkTable(preview,sheets['Main result'],6)
      checkTable(groupTables[0],sheets['By ID'])
      if (goal === 'totals') checkTable(groupTables[1],sheets['Lookup rows'])
      const summary = rows(sheets.Summary)
      const metric = label => summary.findLast(r=>r[0]===label)
      assert.deepEqual(figures,[metric('Shared IDs')[1],metric(goal==='counts'?'Counted':'Added')[2],
        metric(goal==='counts'?'Repeated main rows':'Withheld groups')[1]])
    } else if (goal === 'audit') {
      const summary = rows(sheets.Summary)
      const outside = summary.findLast(r=>r[0]==='Total outside merge')
      assert.deepEqual(figures,[outside[1],outside[2],rows(sheets.Matched).length])
      assert.deepEqual(figures,[16,17,24])
      for (const [label, expected] of [['Exact rows',[24,23]],['Excluded rows',[4,3]],
        ['Ambiguous rows',[3,5]],['No eligible partner',[9,9]]]) {
        assert.deepEqual(summary.findLast(r => r[0] === label).slice(1,3), expected)
      }
      for (const tab of sampleTabs) assert.equal(rows(sheets[tab]).length,40)
    } else {
      const sheet = sheets[book === 'merged' ? 'Merged' : 'Lookup result']
      checkTable(preview,sheet,6)
      assert.deepEqual(figures,[rows(sheet).length,rows(sheets.Summary).find(r=>r[0]==='Approved pairs')[1],
        rows(sheets['Not merged']).length])
    }
    if (goal === 'counts') {
      assert.equal(rows(sheets['By ID']).reduce((sum,r)=>sum+Number(r[5]),0),28)
      assert.equal(rows(sheets['Lookup rows']).filter(r=>r[5]==='Counted').length,28)
    } else if (goal === 'totals') {
      assert.deepEqual(figures,[25,28,0])
      assert.equal(rows(sheets['By ID']).reduce((sum,r)=>sum+Number(r[10]),0),440)
      assert.equal(rows(sheets['Lookup rows']).length,40)
      assert.equal(rows(sheets['Main result']).length,40)
      assert.equal(rows(sheets['Main result']).reduce((sum,r)=>sum+Number(r[8]),0),528)
    } else if (book !== 'audit') {
      const result = rows(sheets[book === 'merged' ? 'Merged' : 'Lookup result'])
      assert.equal(result.length,goal === 'full' ? 56 : 40)
      assert.ok(await evaluate('document.querySelector(".preview-counts").textContent.includes("· '+result.length+' rows")'))
      assert.equal(rows(sheets['Not merged']).length,goal === 'full' ? 30 : 33)
      if (goal === 'allLookup') assert.deepEqual(result.map(r=>r[1]),Array.from({length:40},(_,i)=>i+2))
      if (goal === 'full') assert.ok(result.slice(26,41).every(r=>!r[1]) && result.slice(41).every(r=>!r[0]))
      if (goal === 'lookup') {
        assert.equal(result[29].at(-1),'')
        assert.equal(result[29][1],'')
        for (const row of result.slice(30,32)) {
          assert.equal(row[1],33)
          assert.match(row[2],/Shared lookup row/)
          assert.equal(row.at(-1),result[30].at(-1))
        }
        assert.ok(result[30].at(-1))
      }
    }
    console.log('Sample workbook verified', goal, figures)
    if (goal === 'totals') {
      await press('.stack > .actions button:last-child')
      await ready('#J02')
      await press('#J02',true)
      await ready('#apply:enabled')
      await press('#apply')
      await ready('#undo:enabled')
      for (const [groups, added, total] of [[26,29,468],[25,28,440]]) {
        if (groups === 25) {
          await press('.stack > .actions button:last-child')
          await ready('#undo:enabled')
          await press('#undo')
          await ready('#undo:disabled')
        }
        const shown = await evaluate('Array.from(document.querySelectorAll(".figures strong"),s=>Number(s.textContent))')
        assert.deepEqual(shown,[groups,added,0])
        const main = await tableText('.results > .scroll')
        await press('.results > .actions button:first-child')
        await ready('#rows table')
        const byId = await tableText('#rows')
        await press('#rows .actions button:last-child')
        await press('#continue')
        await ready('#totals')
        const checked = await download('totals',groups)
        checkTable(main,checked['Main result'],6)
        checkTable(byId,checked['By ID'])
        assert.equal(rows(checked['By ID']).reduce((sum,r)=>sum+Number(r[6]),0),added)
        assert.equal(rows(checked['By ID']).reduce((sum,r)=>sum+Number(r[10]),0),total)
        console.log('Sample totals verified', groups, added, total)
      }
    }
  }
  // Keep both sample tables through an approved pair change and two crossings.
  await press('#change-goal')
  await pickMerge('full')
  await ready('dialog[open]')
  await press('dialog button.primary')
  await ready('#confirm:enabled')
  await press('#confirm')
  await ready('#undo:disabled')
  assert.equal(await evaluate('document.querySelector(".snapshot h2").textContent'),'26 confirmed pairs')
  await press('#J02',true)
  await ready('#apply:enabled')
  await press('#apply')
  await ready('#undo:enabled')
  await press('#change-goal')
  await press('#goal-lookup')
  await ready('#confirm:disabled')
  assert.equal(await evaluate('document.activeElement.matches("h1")'),true,'Focus after changing to Bring')
  await press('.stack fieldset input[type=checkbox]',true)
  await press('#confirm')
  await ready('#undo:enabled')
  assert.equal(await evaluate('document.querySelector(".snapshot h2").textContent'),'25 confirmed pairs')
  await press('#change-goal')
  await press('#goal-totals')
  await ready('dialog[open]')
  await press('dialog button:not(.primary)')
  await ready('#undo:enabled')
  await press('#change-goal')
  await press('#goal-totals')
  await ready('dialog[open]')
  await press('dialog button.primary')
  await ready('#count-only')
  assert.equal(await evaluate('document.activeElement.matches("h1")'),true,'Focus after restarting for totals')
  await press('#sum',true)
  await key('ArrowDown','ArrowDown',40)
  await press('#confirm')
  await ready('#undo:disabled')
  assert.equal(await evaluate('document.querySelector(".snapshot h2").textContent'),'25 shared IDs')
  assert.ok(await evaluate('document.querySelector("#context").textContent.includes("Sample data")'))
  console.log('Goal changes retained sample tables, preserved pair Undo and cleared history across groups')
  await press('#reset')
  await ready('#goal-totals')
  await press('#goal-totals')
  await ready('.sample')
  for (const side of ['L','R']) await upload(side,'amounts-'+side+'.csv')
  await press('#rank')
  await ready('#suggestion-0')
  await press('#suggestion-0',true)
  await press('#amount',true)
  await key('Home','Home',36)
  await key('ArrowDown','ArrowDown',40)
  await key('Enter','Enter',13)
  await ready('#confirm:enabled')
  await press('#confirm')
  await ready('#formatted')
  assert.equal(await evaluate('document.querySelector("td.partial").textContent'),'0.1')
  await press('#formatted',true)
  await ready('#apply:enabled')
  assert.equal(await evaluate('document.activeElement.id'),'formatted')
  assert.match(await evaluate('document.querySelector(".decision").textContent'),/1 withheld total becomes complete/)
  assert.deepEqual(await evaluate('Array.from(document.querySelector(".decision tbody tr").cells,c=>c.textContent).slice(1)'),['1,200','1200'])
  assert.match(await evaluate('document.querySelector(".results > .scroll thead").textContent'),/Proposed ID/)
  await press('#rows .actions button:last-child')
  assert.equal(await evaluate('document.activeElement.matches(".changes button:enabled")'),true,'Close proposed rows without losses')
  await press('#apply')
  await ready('#undo:enabled')
  const formattedPreview = await tableText('.results > .scroll')
  await press('#continue')
  await ready('#totals')
  const amended = await download('totals',3,sampleTabs,'formatted')
  checkTable(formattedPreview,amended['Main result'],6)
  assert.deepEqual(rows(amended['By ID']).map(r=>r.slice(10,13)),[[123400.6,'',0],['',6.75,1],[0,'',0]])
  console.log('Formatted amount preview, approval, partial totals and workbook verified')
  console.log('All sample goals, 320 CSS pixels, forced colours and reduced motion verified')
  await waitFor(() => evaluate('window.activeDownloads() === 0'), 'download URL revocation')
  assert.equal(await evaluate('location.href'), url)
  assert.equal(await evaluate('history.length'), historyLength)
  assert.equal(await evaluate('history.state'), null)
  assert.equal(await evaluate('localStorage.length + sessionStorage.length'), 0)
  assert.equal(await evaluate('document.cookie'), '')
  assert.equal(await evaluate('indexedDB.databases().then(d => d.length)'), 0)
  assert.equal(await evaluate('caches.keys().then(d => d.length)'), 0)
  assert.deepEqual(requests, [])
  assert.deepEqual(failures, [])
  console.log({ browser: browser.Browser, requests: requests.length, localBlobs, completed, failures: failures.length, cancelRows, cancelMs })
  monitoring = false
  await send('Network.setBlockedURLs', { urls: [] })
  await send('Network.emulateNetworkConditions', { offline: false, latency: 0, downloadThroughput: -1, uploadThroughput: -1 })
  await send('Page.reload', { ignoreCache: true })
  await ready('#goal-merge', navigationTimeoutMs)
  assert.equal(await evaluate('Array.from(document.querySelectorAll("input[type=file]")).every(i => !i.files.length)'), true)
  assert.equal(await evaluate('document.querySelector("#context").textContent'), '')
  console.log('Reload returned to goal selection')
  if (process.env.JOINDOCTOR_EXCEL === '1') {
    const workbooks = (await readdir(profile)).filter(name=>name.endsWith('.xlsx'))
    assert.equal(workbooks.length,completed)
    execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-File', resolve('tests/verify-excel.ps1'), profile],
      { windowsHide: true, stdio: 'inherit', timeout: 120000 })
  }
}

try {
  await exercise(await connect())
} finally {
  if (socket) {
    await call('Browser.close').catch(() => {})
    socket.close()
  } else chrome.kill()
  if (!live) server.close()
  await exited
  if (dirname(profile) === resolve(tmpdir()) && profile.startsWith(join(tmpdir(), 'joindoctor-test-'))) {
    await rm(profile, { recursive: true, force: true, maxRetries: 3 })
  }
}
