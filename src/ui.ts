import LocalWorker from './worker?worker&inline'
import './style.css'
import type { Side } from './engine/model'
import { maxBytes } from './io/types'
import type { ReadError } from './io/types'
import type { Action, Page, Reply } from './protocol'
import { button, column, el, sideName, sides } from './view/html'
import { inputView, keyView } from './view/input'
import type { Files } from './view/input'
import { reportView, showSlice } from './view/report'

declare const __SAMPLES__: Record<Side, string>
let loadingSamples = false
const byId = (id: string) => document.getElementById(id)!
const root = byId('app'), status = byId('status'), alert = byId('alert'), context = byId('context')
const reset = byId('reset') as HTMLButtonElement
let worker: Worker, revision = 0, files: Files = {}, page: Page
let opener: HTMLElement | undefined, focusId = '', busy = true
const downloads = new Set<string>()

const messages: Record<string, string> = {
  size: 'Choose a nonempty file up to 12 MiB.',
  format: 'Choose a UTF-8 CSV or a standard XLSX file.',
  archive: 'Damaged or unsupported XLSX package. Save a fresh copy as XLSX or CSV.',
  protected: 'Encrypted, macro-enabled or binary workbooks cannot be used. Export a plain XLSX or CSV.',
  expansion: 'Cannot safely expand this workbook. Use a smaller plain workbook or CSV.',
  grid: 'Use up to 50,001 records including the header, 128 columns and 400,000 cells per table.',
  header: 'Enter a positive header row number.',
  sheet: 'Choose a readable worksheet or save a fresh workbook.',
  empty: 'Select a header with at least one data row below it.',
  quotes: 'Check the delimiter and close or escape quotes in the CSV.',
  newline: 'Use consistent line endings between CSV records.',
  linebreak: 'This workbook contains cell line endings that could change during import. Export as UTF-8 CSV to preserve them.',
  fidelity: 'Some workbook values could change during import. Export the original IDs as text in a values-only UTF-8 CSV.',
  width: 'The record width differs from the header. Check the delimiter, header and field count.',
  utf8: 'Save this file as UTF-8 CSV without null characters.',
  invalid: 'Cannot read this file. Save a fresh UTF-8 CSV or an unencrypted XLSX.',
  loss: 'Acknowledge the number of lost pairs first.',
  stale: 'This preview has changed. Discard it and preview again.',
  switch: 'A partner would change. Inspect switched rows and revise the proposal.',
  output: 'The workbook could not be written intact. Check output limits and use a smaller table. Approved results remain available.',
  check: 'The reconciliation check failed. Reset and verify the inputs.',
  worker: 'The local worker stopped. Reset to start again.'
}

function error(problem: ReadError, side?: Side) {
  const target = ['width', 'quotes', 'sheet'].includes(problem.code) ? 'menu'
    : ['empty', 'header'].includes(problem.code) ? 'header' : 'file'
  const link = side && el('a', '', 'Review ' + sideName(side).toLowerCase() + ' input')
  if (link) link.href = '#' + target + side
  if (link) link.onclick = e => { e.preventDefault(); byId(target + side)?.focus() }
  alert.replaceChildren(el('span', '', (side ? sideName(side) + ' · ' : '') + (messages[problem.code] ?? messages.invalid) +
    (problem.record ? ' Record ' + problem.record + '.' : '') + (problem.column ? ' Column ' + problem.column + '.' : '')), link ?? '')
  alert.focus()
}

function pending(active: boolean, message: string) {
  busy = active
  root.inert = context.inert = active
  root.setAttribute('aria-busy', String(active))
  byId('busy').hidden = !active
  status.textContent = message
  alert.replaceChildren()
}

function dispatch(action: Action, trigger?: HTMLElement) {
  if (busy) return
  opener = trigger
  focusId = document.activeElement?.id ?? ''
  pending(true, action.kind === 'simulate' ? 'Recomputing preview…' : action.kind === 'export' ? 'Building workbook…' : 'Checking locally…')
  worker.postMessage({ revision: ++revision, action }, action.kind === 'open' ? [action.bytes] : [])
}

async function choose(side: Side, file: File) {
  if (busy) return
  const format = file.name.toLowerCase().split('.').at(-1)
  const invalidSize = !file.size || file.size > maxBytes
  if (invalidSize || (format !== 'csv' && format !== 'xlsx')) {
    delete files[side]
    dispatch({ kind: 'reject', side, code: invalidSize ? 'size' : 'format' })
    return
  }
  const active = worker
  pending(true, 'Reading file locally…')
  try {
    const bytes = await file.arrayBuffer()
    if (active !== worker) return
    files[side] = { name: file.name, format, selection: { header: 1 } }
    pending(false, '')
    dispatch({ kind: 'open', side, format, bytes, source: { name: file.name } })
  } catch {
    if (active === worker) {
      pending(false, '')
      delete files[side]
      dispatch({ kind: 'reject', side, code: 'invalid' })
    }
  }
}

export function download(bytes: Uint8Array): void {
  const type = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
  const url = URL.createObjectURL(new Blob([bytes.slice()], { type }))
  downloads.add(url)
  const link = el('a')
  link.href = url
  link.download = 'JoinDoctor-audit.xlsx'
  link.click()
  setTimeout(() => { URL.revokeObjectURL(url); downloads.delete(url) }, 1500)
}

function loadSample(side: Side) {
  loadingSamples = true
  const name = side === 'L' ? 'erp-export.csv' : 'app-export.csv'
  const bytes = new TextEncoder().encode(__SAMPLES__[side]).buffer
  files[side] = { name, format: 'csv', selection: { header: 1 } }
  dispatch({ kind: 'open', side, format: 'csv', bytes, source: { name, sample: true } })
}

function render(next: Page) {
  const previousView = page.view
  page = next
  const { view, previews, report } = page
  const index = ['input', 'keys', 'report', 'preview'].indexOf(view)
  byId('steps').replaceChildren(...['Files', 'ID columns', 'Report', 'Preview'].map((label, i) => {
    const step = el('span', i < index ? 'done' : '', el('b', '', i < index ? '✓' : String(i + 1)), label)
    if (index === i) step.setAttribute('aria-current', 'step')
    return step
  }))
  context.replaceChildren()
  if (view !== 'input') {
    sides.forEach((side, i) => {
      const p = previews[side]!, key = report?.columns[i]
      context.append(el('span', '', side + ' · ' + files[side]!.name + (p.selection.sheet ? ' / ' + p.selection.sheet : '') +
        ' · ' + p.count + ' rows' + (key === undefined ? '' : ' · ' + column(p.columns[key], key))))
    })
    context.append(button('Edit tables', () => dispatch({ kind: 'input' }), 'plain'))
    if (report) context.append(button('Change columns', () => dispatch({ kind: 'rank' }), 'plain'))
    if (report?.canUndo || report?.draft) context.append(el('small', '', 'Editing tables or columns resets approvals.'))
  }
  const content = view === 'input' ? inputView(page, files, dispatch, choose, () => loadSample('L'))
    : view === 'keys' ? keyView(page, dispatch) : reportView(report!, dispatch)
  root.replaceChildren(content)
  const restore = focusId && document.getElementById(focusId)
  if (previousView === view && restore && ['J02', 'J03', 'J07', 'J09', 'J11', 'J12'].includes(focusId) && report?.draft) restore.focus()
  else root.querySelector('h1')?.focus()
  if (page.error) error(page.error, page.error.side)
  else if (report) status.textContent = report.changes ? report.changes.recovered[0] + ' recoverable pairs. ' +
    report.changes.atRisk[0] + ' pairs at risk.' : (report.current.exact[0] + report.current.cleaned[0]) + ' approved pairs.'
  else status.textContent = view === 'keys' ? page.choices!.length + ' suggestions.' :
    sides.filter(s => previews[s]).map(s => sideName(s) + ' · ' + previews[s]!.count + ' rows.').join(' ')
}

function receive({ data }: Reply) {
  pending(false, '')
  if (data instanceof Uint8Array) {
    try {
      download(data)
      status.textContent = 'Workbook prepared for download.'
      byId('download').focus()
    }
    catch { error({ code: 'output' }) }
  } else if ('failure' in data) {
    if (data.failure.code === 'check') root.inert = true
    error(data.failure)
  } else if ('filter' in data) {
    showSlice(byId('rows'), data, page.report!, dispatch, opener)
    status.textContent = data.count + ' rows in this view.'
  } else {
    for (const side of sides) {
      const p = data.previews[side]
      if (p) { files[side]!.selection = p.selection; files[side]!.error = undefined }
      if (data.error?.side === side && files[side]) files[side].error = data.error
    }
    if (loadingSamples && !data.error) {
      if (!data.previews.R) return loadSample('R')
      loadingSamples = false
      return dispatch({ kind: 'rank' })
    }
    loadingSamples = false
    render(data)
  }
}

function clear() {
  worker?.terminate()
  for (const url of downloads) URL.revokeObjectURL(url)
  downloads.clear()
  loadingSamples = false
  files = {}
  page = { view: 'input', previews: {} }
  revision = 0
  opener = undefined
  focusId = ''
  root.replaceChildren()
  context.replaceChildren()
  byId('steps').replaceChildren()
  pending(true, 'Loading local tools…')
}

function start() {
  clear()
  reset.disabled = false
  const active = worker = new LocalWorker()
  worker.onmessage = (event: MessageEvent<Reply | { ready: true }>) => {
    if (active !== worker) return
    if ('ready' in event.data) { pending(false, ''); render(page) }
    else if (event.data.revision === revision) receive(event.data)
  }
  worker.onerror = e => {
    e.preventDefault()
    if (active !== worker) return
    clear()
    pending(false, '')
    error({ code: 'worker' })
  }
}

reset.onclick = byId('cancel').onclick = start
window.addEventListener('pagehide', clear)
window.addEventListener('pageshow', e => { if (e.persisted) start() })
for (const event of ['dragover', 'drop']) window.addEventListener(event, e => e.preventDefault())
start()
