// Run after npm run build with node tests/production.mjs [path to Chrome].
// Pass --live to exercise the published Pages site instead of the local server.
// Set JOINDOCTOR_SMALL=1 to reduce just the cancellation fixture.
import process from 'node:process'
import console from 'node:console'
import { performance } from 'node:perf_hooks'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdtemp, readFile, readdir, rm } from 'node:fs/promises'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join, dirname, resolve } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import * as XLSX from 'xlsx'

const { fetch, WebSocket } = globalThis
const prefix = '/joindoctor/'
const live = process.argv.includes('--live')
const chromePath = process.argv.slice(2).find(arg => arg !== '--live')
const cancelRows = process.env.JOINDOCTOR_SMALL === '1' ? 3000 : 50000
// Include the inlined worker and both third-party parsers in the bundle check.
const assets = await readdir('dist/assets')
const scripts = assets.filter(f => f.endsWith('.js'))
assert.equal(scripts.length, 1)
const source = await readFile(join('dist/assets', scripts[0]), 'utf8')
assert.equal(/\bconsole\s*\.|\bfetch\(|localStorage|sessionStorage|indexedDB|sendBeacon|WebSocket|caches\.|pushState|replaceState/.test(source), false,
  'Production script includes a log, request or persistence path')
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
let localBlobs = 0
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
  await call('Browser.setDownloadBehavior', { behavior: 'allow', downloadPath: profile })
  return send
}

async function exercise(send) {
  const url = live ? 'https://nishantgautam916.github.io' + prefix : 'http://127.0.0.1:' + server.address().port + prefix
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
    await press('.candidate:first-of-type input', true)
    await press('button.primary')
    await ready('#J02')
  }
  const download = async () => {
    await press('#download')
    await ready('#download')
    const path = join(profile, 'JoinDoctor.xlsx')
    const bytes = await waitFor(() => readFile(path).catch(() => false), 'download')
    const book = XLSX.read(bytes, { type: 'buffer' })
    assert.deepEqual(book.SheetNames, ['Summary', 'Matched', 'Left', 'Right', 'Findings'])
    return book.Sheets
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
  await ready('.sample', navigationTimeoutMs)
  assert.match(await evaluate('document.querySelector("meta[http-equiv=Content-Security-Policy]").content'), /connect-src 'none'/)
  const historyLength = await evaluate('history.length')
  await layout(1280, 720)
  monitoring = true
  await send('Network.setBlockedURLs', { urls: ['http://*', 'https://*'] })
  await send('Network.emulateNetworkConditions', { offline: true, latency: 0, downloadThroughput: 0, uploadThroughput: 0 })
  await press('.sample')
  await ready('input[name=key]')
  assert.match(await evaluate('document.querySelector(".candidate strong").textContent'), /Order ID.*Reference/)
  await chooseKey()
  assert.equal(await evaluate('document.querySelector(".snapshot h2").textContent'), '22 approved pairs')
  await press('#J02', true)
  await ready('#apply:enabled')
  assert.equal(await evaluate('document.querySelector(".snapshot h3").textContent'), '23 proposed pairs')
  const changes = await evaluate('document.querySelector(".changes").textContent')
  assert.match(changes, /Recovered · 1 pair/)
  assert.match(changes, /At risk · 0 pairs/)
  await press('#apply')
  await ready('#undo:enabled')
  assert.equal(await evaluate('document.querySelector(".snapshot h2").textContent'), '23 approved pairs')
  await press('#undo')
  await ready('#undo:disabled')
  assert.equal(await evaluate('document.querySelector(".snapshot h2").textContent'), '22 approved pairs')
  const { Summary, Matched, Left, Right } = await download()
  assert.equal(await evaluate('document.activeElement.id'), 'download', 'Return focus after saving')
  assert.equal(await evaluate('document.querySelector("#status").textContent'), 'Workbook prepared for download.')
  assert.equal(Summary.B9.v, 22)
  assert.match(Summary.B7.v, /^Rules none/)
  assert.equal(Left.A41.v, 'L:41')
  assert.equal(Right.A41.v, 'R:41')
  assert.equal(Matched.A23.v, 'L:41')
  assert.equal(Matched.B23.v, 'R:41')
  assert.equal(Matched.A24, undefined)
  console.log('Sample keyboard workflow, undo and workbook verified')
  await press('#reset')
  await ready('.sample')
  await layout(640, 360, 2)
  await upload('L', 'inventory-L.xlsx')
  await press('#menuL', true)
  await key('ArrowDown', 'ArrowDown', 40)
  await key('Enter', 'Enter', 13)
  await press('.source:first-child .controls button')
  await ready('#headerL')
  await upload('R', 'inventory-R.csv')
  await press('#rank')
  await chooseKey()
  await press('#J03', true)
  await ready('#apply:enabled')
  await press('#apply')
  await ready('#undo:enabled')
  assert.equal(await evaluate('document.querySelector(".snapshot h2").textContent'), '2 approved pairs')
  await layout(640, 360, 2)
  await press('#reset')
  await ready('.sample')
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
  await press('.candidate:first-of-type input', true)
  await press('button.primary')
  await waitFor(() => evaluate('!document.querySelector("#busy").hidden'), 'busy state')
  const start = performance.now()
  await press('#cancel')
  await ready('.sample')
  const cancelMs = Math.round(performance.now() - start)
  assert.equal(await evaluate('document.querySelector("#context").textContent'), '')
  await press('.sample')
  await ready('input[name=key]')
  await press('#reset')
  await ready('.sample')
  const putFile = (side, text) => evaluate(`(() => {
    const data = new DataTransfer()
    data.items.add(new File([${JSON.stringify(text)}], 'synthetic.csv'))
    const field = document.querySelector('#file${side}')
    field.files = data.files
    field.dispatchEvent(new Event('change'))
  })()`)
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
  await press('.metrics button:nth-child(5)')
  await ready('#rows h3')
  await press('#rows button')
  assert.equal(await evaluate('document.activeElement.matches(".metrics button:nth-child(5)")'), true)
  await layout(640, 360, 2)
  console.log('Error recovery, inert headers and cells, and return focus verified')
  await press('#reset')
  await ready('.sample')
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
  assert.equal(await evaluate('document.querySelector("#apply").disabled && document.querySelector("#download").disabled'), true)
  assert.match(await evaluate('document.querySelector(".changes").textContent'), /At risk.*Recovered.*Needs a decision.*Kept/)
  assert.match(await evaluate('document.querySelector("#ack").parentElement.textContent'), /remove 1 approved pair from Matched/)
  await press('.changes .risk')
  await ready('#rows button')
  assert.deepEqual(await evaluate('Array.from(document.querySelectorAll("#rows td summary"), s => s.textContent)'), ['L:3', 'R:2'])
  await press('#rows button')
  assert.equal(await evaluate('document.activeElement.matches(".changes .risk")'), true)
  await press('#ack', true)
  await press('#apply')
  await ready('#undo:enabled')
  assert.equal(await evaluate('document.querySelector(".snapshot h2").textContent'), '2 approved pairs')
  console.log('Whole-policy totals, loss review and acknowledgement verified')
  await press('#reset')
  await ready('.sample')
  const orders = Array.from({ length: 32 }, (_, i) => 'ORD-' + (i + 1))
  const csv = rows => 'Row,Order\n' + rows.map((id, i) => (i + 1) + ',' + id).join('\n')
  await putFile('L', csv(orders.map((id, i) => i < 2 ? id : id + ' ')))
  await ready('#headerL')
  await putFile('R', csv([...orders].reverse()))
  await ready('#rank:enabled')
  assert.deepEqual(await evaluate('Array.from(document.querySelectorAll(".controls label, .controls button"), c => c.firstChild.textContent)'),
    ['Left delimiter', 'Left header row', 'Update left', 'Right delimiter', 'Right header row', 'Update right'])
  await press('#rank')
  await ready('input[name=key]')
  assert.equal(await evaluate('document.querySelector(".candidate strong").textContent'), '1 · Row ↔ 1 · Row')
  assert.match(await evaluate('document.querySelector(".candidate").textContent'), /row numbers/)
  assert.doesNotMatch(await evaluate('document.querySelectorAll(".candidate")[1].textContent'), /row numbers/)
  assert.equal(await evaluate('document.querySelector(".stack button").disabled'), true)
  assert.equal(await evaluate('!!document.querySelector(".candidate input:checked")'), false)
  await press('.candidate:first-of-type input', true)
  await key('ArrowDown', 'ArrowDown', 40)
  assert.deepEqual(await evaluate('Array.from(document.querySelectorAll(".stack select"), s => s.selectedIndex)'), [1, 1])
  await press('.stack button')
  await ready('#J02')
  assert.equal(await evaluate('document.querySelector(".snapshot h2").textContent'), '2 approved pairs')
  await press('#J02', true)
  await ready('#apply:enabled')
  await press('#rows .actions button:last-child')
  await waitFor(() => evaluate('document.querySelector("#rows caption")?.textContent === "Rows 51–60 of 60"'), 'second page')
  assert.equal(await evaluate('document.activeElement.matches("#rows h3")'), true, 'Focus on the next page of preview evidence')
  await press('#rows .actions button:first-child')
  await waitFor(() => evaluate('document.querySelector("#rows caption")?.textContent === "Rows 1–50 of 60"'), 'first page')
  assert.equal(await evaluate('document.activeElement.matches("#rows h3")'), true, 'Focus on the previous page of preview evidence')
  console.log('Row-number distractor, keyboard override and preview pagination verified')
  assert.equal(await evaluate('location.href'), url)
  assert.equal(await evaluate('history.length'), historyLength)
  assert.equal(await evaluate('history.state'), null)
  assert.equal(await evaluate('localStorage.length + sessionStorage.length'), 0)
  assert.equal(await evaluate('document.cookie'), '')
  assert.equal(await evaluate('indexedDB.databases().then(d => d.length)'), 0)
  assert.equal(await evaluate('caches.keys().then(d => d.length)'), 0)
  assert.deepEqual(requests, [])
  assert.deepEqual(failures, [])
  console.log({ browser: browser.Browser, requests: requests.length, localBlobs, failures: failures.length, cancelRows, cancelMs })
  monitoring = false
  await send('Network.setBlockedURLs', { urls: [] })
  await send('Network.emulateNetworkConditions', { offline: false, latency: 0, downloadThroughput: -1, uploadThroughput: -1 })
  await send('Page.reload', { ignoreCache: true })
  await ready('.sample', navigationTimeoutMs)
  assert.equal(await evaluate('Array.from(document.querySelectorAll("input[type=file]")).every(i => !i.files.length)'), true)
  assert.equal(await evaluate('document.querySelector("#context").textContent'), '')
  console.log('Reload returned to empty file selection')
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
