import LocalWorker from './worker?worker&inline'
import './style.css'
import { groupView, showGroupPage } from './view/groups'
import { goals, type Goal } from './goals'
import { goalView, decide } from './view/goals'
import { downloadView } from './view/download'
import { basename, display, fileLabel } from './labels'
import { rules, type Rule, type Side } from './engine/model'
import { maxBytes } from './io/types'
import type { ReadError } from './io/types'
import type { Action, Page, Reply } from './protocol'
import { button, column, el, sides } from './view/html'
import { fileName, inputView, keyView } from './view/input'
import type { Files } from './view/input'
import { reportView, showSlice } from './view/report'

declare const __SAMPLES__: Record<Side, string>
let state = 0
let markingDirty = false
let queued: (() => void) | undefined
let loadingSamples = false
let attempted = ''
let activeAction: Action | undefined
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
  output: "We couldn't create this workbook intact. Check the output limits. Your approved result is still available.",
  check: 'The reconciliation check failed. Reset and verify the inputs.',
  worker: 'The local worker stopped. Reset to start again.'
}

function error(problem: ReadError, side?: Side) {
  const target = ['width', 'quotes', 'sheet'].includes(problem.code) ? 'menu'
    : ['empty', 'header'].includes(problem.code) ? 'header' : 'file'
  const name = side && (attempted || fileName(side, files[side]))
  const link = side && el('a', '', 'Review ' + name)
  if (link) link.href = '#' + target + side
  if (link) link.onclick = e => { e.preventDefault(); (byId(target + side) ?? byId('file' + side))?.focus() }
  alert.replaceChildren(el('span', '', (side ? name + ' · ' : '') + (messages[problem.code] ?? messages.invalid) +
    (problem.record ? ' Record ' + problem.record + '.' : '') + (problem.column ? ' Column ' + problem.column + '.' : '')), link ?? '')
  alert.focus()
}

function pending(active: boolean, message: string) {
  busy = active
  root.inert = context.inert = active
  root.setAttribute('aria-busy', String(active))
  byId('busy').hidden = !active
  if (active) byId('cancel').focus()
  status.textContent = message
  alert.replaceChildren()
}

function dispatch(action: Action, trigger?: HTMLElement) {
  if (busy) return
  // A list edit needs a worker acknowledgement without moving focus out of the textarea.
  if (markingDirty) {
    queued ??= () => dispatch(action,trigger)
    return
  }
  if (action.kind === 'dirty') {
    markingDirty = true
    try { worker.postMessage({ state, revision: ++revision, action }) }
    catch { stopped() }
    return
  }
  activeAction = action
  opener = trigger
  focusId = document.activeElement?.id ?? ''
  pending(true, action.kind === 'simulate' ? 'Recomputing preview…' : action.kind === 'export' ? 'Building workbook…' : 'Checking locally…')
  try { worker.postMessage({ state, revision: ++revision, action }, action.kind === 'open' ? [action.bytes] : []) }
  catch { stopped() }
}

async function choose(side: Side, file: File) {
  if (busy) return
  const name = basename(file.name)
  attempted = fileLabel({ name }, side === 'L' ? 0 : 1, true)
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
    files[side] = { name, format, selection: { header: 1 } }
    pending(false, '')
    dispatch({ kind: 'open', side, format, bytes, source: { name } })
  } catch {
    if (active === worker) {
      pending(false, '')
      delete files[side]
      dispatch({ kind: 'reject', side, code: 'invalid' })
    }
  }
}

export function download(bytes: Uint8Array, book: 'merged' | 'audit' | 'lookup' | 'totals' | 'counts'): void {
  const type = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
  const url = URL.createObjectURL(new Blob([bytes.slice()], { type }))
  downloads.add(url)
  const link = el('a')
  link.href = url
  link.download = 'JoinDoctor-' + book + '.xlsx'
  try { link.click() }
  finally { setTimeout(() => { URL.revokeObjectURL(url); downloads.delete(url) }, 1500) }
}

function loadSample(side: Side) {
  loadingSamples = true
  const name = side === 'L' ? 'erp-export.csv' : 'app-export.csv'
  const bytes = new TextEncoder().encode(__SAMPLES__[side]).buffer
  files[side] = { name, sample: true, format: 'csv', selection: { header: 1 } }
  dispatch({ kind: 'open', side, format: 'csv', bytes, source: { name, sample: true } })
}

function navigate(action: Action) {
  const proceed = () => dispatch(action)
  if (page.group?.draft || page.report?.draft || byId('tokens')?.dataset.dirty) {
    decide('Discard the proposed changes before leaving?', 'Discard draft', 'Keep editing', () => {
      afterDiscard = proceed
      dispatch({kind:'discard'})
    })
  } else proceed()
}

let afterDiscard: (() => void) | undefined

function chooseGoal() {
  const regions = [root, context, byId('steps'), byId('current-step'), alert]
  const saved = regions.map(node => Array.from(node.childNodes))
  const keep = () => {
    regions.forEach((node,i) => node.replaceChildren(...saved[i]))
    byId('change-goal')?.focus()
  }
  const choose = (goal: Goal) => {
    keep()
    const crossing = (page.goal === 'totals') !== (goal === 'totals')
    if (crossing && (page.group || page.report || page.active)) {
      decide('This clears approved changes and Undo. Your files stay open.', 'Start new comparison', 'Go back',
        () => navigate({kind:'goal',goal,restart:true}))
    } else navigate({kind:'goal', goal})
  }
  context.replaceChildren()
  alert.replaceChildren()
  steps(0)
  root.replaceChildren(goalView(page.goal, choose, keep))
  root.querySelector('h1')?.focus()
}

function steps(index: number) {
  byId('steps').replaceChildren(...['Goal', 'Files and columns', 'Review', 'Download'].map((label, i) => {
    const step = el('li', i < index ? 'done' : '', el('b', '', i < index ? '✓' : String(i + 1)), label)
    if (index === i) {
      step.setAttribute('aria-current', 'step')
      byId('current-step').textContent = 'Step ' + (i+1) + ' of 4 · ' + label
    }
    return step
  }))
}

function render(next: Page, downloading = false) {
  const previousView = page.view
  page = next
  const { view, previews, report, group } = page
  if (!page.goal) return chooseGoal()
  steps(downloading ? 3 : report || group ? 2 : 1)
  const change = button('Change goal', chooseGoal, 'plain')
  change.id = 'change-goal'
  context.replaceChildren(el('strong','',group && group.column === undefined ? 'Count rows only' : goals[page.goal].title), change)
  if (files.L?.sample && files.R?.sample) context.append(el('strong', 'sample-tag', 'Sample data'))
  if (view !== 'input') {
    sides.forEach((side, i) => {
      const p = previews[side]!, key = (report ?? group)?.columns[i]
      context.append(el('span', '', fileName(side, files[side]) +
        (p.selection.sheet ? ' · Sheet ' + display(p.selection.sheet) : '') + ' · Column names in ' +
        (p.selection.sheet ? 'row ' : 'record ') + p.selection.header +
        ' · ' + p.count + ' rows' + (key === undefined ? '' : ' · ' + column(p.columns[key], key))))
    })
    const edit = button('Edit tables', () => navigate({ kind: 'input' }), 'plain')
    edit.id = 'edit-tables'
    context.append(edit)
    if (group) context.append(button('Change calculation', () => navigate({kind:'rank'}), 'plain'))
    if (group?.column !== undefined) context.append(button('Change amount column', () => navigate({ kind: 'rank' }), 'plain'))
    if (report || group) context.append(button('Change matching columns', () => navigate({ kind: 'rank' }), 'plain'))
    if (report && page.goal === 'lookup') context.append(button('Change columns to bring over', () => navigate({kind:'rank'}), 'plain'))
    if (report || group) context.append(el('small', '', 'Changing tables or matching columns clears your approvals.'))
  }
  const content = view === 'input' ? inputView(page, files, dispatch, choose, () => loadSample('L'))
    : view === 'keys' ? keyView(page, files, dispatch)
      : group ? groupView(group,dispatch,downloading,()=>render(page,!downloading))
      : downloading ? downloadView(report!, dispatch, () => render(page))
        : reportView(report!, dispatch, () => render(page, true))
  root.replaceChildren(content)
  const restore = focusId && document.getElementById(focusId)
  if (previousView !== 'keys' && restore && (focusId === 'formatted' || rules.includes(focusId as Rule)) && (report ?? group)?.draft) restore.focus()
  else root.querySelector('h1')?.focus()
  if (page.error) error(page.error, page.error.side)
  else if (group) status.textContent = group.shown.shared + ' shared IDs.' + (group.column === undefined ? '' : ' ' + group.shown.withheld + ' totals withheld.')
  else if (report) status.textContent = report.changes ? report.changes.pairCounts.recovered + ' recoverable pairs. ' +
    report.changes.pairCounts.atRisk + ' pairs at risk.' : report.current.pairs + ' confirmed pairs.'
  else status.textContent = view === 'keys' ? page.choices!.length + ' suggestions.' :
    sides.filter(s => previews[s]).map(s => fileName(s, files[s]) + ' · ' + previews[s]!.count + ' rows.').join(' ')
}

function receive({ data, state: nextState }: Reply) {
  state = nextState
  if ('dirty' in data) return
  const action = activeAction
  activeAction = undefined
  pending(false, '')
  if (data instanceof Uint8Array) {
    try {
      if (action?.kind !== 'export') throw new Error()
      download(data, action.book)
      status.textContent = ({audit:'Audit report',merged:'Merged workbook',lookup:'Lookup workbook',totals:'Totals workbook',counts:'Counts workbook'})[action.book] + ' prepared for download.'
      opener?.focus()
    }
    catch { error({ code: 'output' }) }
  } else if ('failure' in data) {
    if (data.failure.code === 'worker') return stopped()
    if (data.failure.code === 'check') root.inert = context.inert = true
    else if (action?.kind === 'simulate' || action?.kind === 'apply') {
      byId('decisions').inert = true
      for (const b of root.querySelectorAll<HTMLButtonElement>('#continue,#apply,#undo')) b.disabled = true
    }
    error(data.failure)
  } else if ('profile' in data) {
    const p = data.profile
    status.textContent = byId('profile').textContent = p.number+' numeric · '+p.blank+' blank · '+p.invalid+
      ' invalid. Stored 0.25 displayed as 25% contributes 0.25. Use up to six decimal places and 15 digits.'
    opener?.focus()
  } else if ('groupFilter' in data) {
    showGroupPage(byId('rows'),data,dispatch,opener)
    status.textContent = data.count + ' rows in this view.'
  } else if ('filter' in data) {
    showSlice(byId('rows'), data, page.report!, dispatch, opener)
    status.textContent = data.count + ' rows in this view.'
  } else {
    for (const side of sides) {
      const p = data.previews[side]
      if (p && !files[side]?.edited) { files[side]!.selection = p.selection; files[side]!.error = undefined }
      if (data.error?.side === side && files[side]) files[side].error = data.error
    }
    if (loadingSamples && !data.error) {
      if (!data.previews.R) return loadSample('R')
      loadingSamples = false
      return dispatch({ kind: 'rank' })
    }
    loadingSamples = false
    if (action?.kind === 'discard' && afterDiscard) {
      const go = afterDiscard
      afterDiscard = undefined
      page = data
      return go()
    }
    for (const url of downloads) URL.revokeObjectURL(url)
    downloads.clear()
    render(data)
    attempted = ''
  }
}

function clear() {
  worker?.terminate()
  for (const url of downloads) URL.revokeObjectURL(url)
  downloads.clear()
  loadingSamples = false
  files = {}
  attempted = ''
  activeAction = undefined
  page = { view: 'input', previews: {} }
  markingDirty = false
  queued = undefined
  state = revision = 0
  afterDiscard = undefined
  opener = undefined
  focusId = ''
  root.replaceChildren()
  context.replaceChildren()
  byId('steps').replaceChildren()
  byId('current-step').textContent = ''
  pending(true, 'Loading local tools…')
}

function stopped() {
  clear()
  pending(false, '')
  error({ code: 'worker' })
}

function start() {
  clear()
  reset.disabled = false
  try { worker = new LocalWorker() }
  catch { pending(false, ''); error({ code: 'worker' }); return }
  const active = worker
  worker.onmessage = (event: MessageEvent<Reply | { ready: true }>) => {
    if (active !== worker) return
    if ('ready' in event.data) { pending(false, ''); render(page) }
    else if (markingDirty && event.data.revision === revision) {
      if (!('dirty' in event.data.data)) return stopped()
      state = event.data.state
      markingDirty = false
      const next = queued
      queued = undefined
      next?.()
    }
    else if (busy && activeAction && event.data.revision === revision) receive(event.data)
  }
  worker.onmessageerror = () => { if (active === worker) stopped() }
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
