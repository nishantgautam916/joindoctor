import { labels } from '../engine/detectors'
import type { Side } from '../engine/model'
import type { Format, TableSelection, ReadError } from '../io/types'
import type { Page } from '../protocol'
import { button, column, el, heading, raw, select, sideName, sides, table } from './html'
import type { Dispatch } from './html'

export type FileState = {
  name: string, format: Format, selection: TableSelection, error?: ReadError
}
export type Files = Partial<Record<Side, FileState>>
type Choose = (side: Side, file: File) => void
const delimiters = [',', ';', '\t'] as const

function picker(side: Side, choose: Choose, file?: FileState): HTMLElement {
  const input = el('input')
  input.type = 'file'
  input.id = 'file' + side
  input.accept = '.csv,.xlsx'
  input.autocomplete = 'off'
  input.setAttribute('aria-label', sideName(side) + ' file')
  input.onchange = () => { if (input.files?.[0]) choose(side, input.files[0]) }
  const icon = el('span', 'file-icon', el('span'), el('span'), el('span'))
  icon.setAttribute('aria-hidden', 'true')
  const zone = el('label', 'drop' + (file ? ' small' : ''), input, icon,
    el('strong', '', file?.name ?? 'Drop a file here'),
    el('span', 'browse', file ? 'Replace' : 'Choose file'),
    !file && el('span', 'muted', 'CSV or XLSX · up to 12 MiB'))
  zone.ondragover = e => { e.preventDefault(); zone.classList.add('drag') }
  zone.ondragleave = () => zone.classList.remove('drag')
  zone.ondrop = e => {
    e.preventDefault()
    zone.classList.remove('drag')
    const dropped = e.dataTransfer?.files
    if (dropped?.length === 1) choose(side, dropped[0])
    else input.click()
  }
  return zone
}

function source(side: Side, files: Files, page: Page, dispatch: Dispatch, choose: Choose): HTMLElement {
  const file = files[side], preview = page.previews[side]
  const panel = el('section', 'panel source', el('h2', '', el('span', 'side', side),
    sideName(side) + ' file', el('span', 'muted', side === 'L' ? 'Main table' : 'Lookup table')), picker(side, choose, file))
  if (!file) return panel
  const { selection, format } = file
  const name = sideName(side)
  const sheets = preview?.sheets ?? file.error?.sheets ?? []
  const menu = format === 'csv' ? select(name + ' delimiter', ['Comma', 'Semicolon', 'Tab'], delimiters.indexOf(selection.delimiter ?? ','))
    : select(name + ' worksheet', [...sheets], Math.max(0, sheets.indexOf(selection.sheet ?? '')))
  const field = menu.querySelector('select')!
  field.disabled = format === 'xlsx' && !sheets.length
  field.id = 'menu' + side
  const header = el('input')
  header.id = 'header' + side
  header.type = 'number'
  header.min = '1'
  header.value = String(selection.header)
  header.required = true
  const update = () => {
    if (!header.reportValidity()) return
    const next = { header: header.valueAsNumber, ...(format === 'csv'
      ? { delimiter: delimiters[field.selectedIndex] } : { sheet: sheets[field.selectedIndex] }) }
    file.selection = next
    dispatch({ kind: 'select', side, selection: next })
  }
  const controls = el('div', 'controls', menu, el('label', 'control', name + ' header row', header),
    button('Update ' + name.toLowerCase(), update))
  for (const control of [field, header]) {
    control.oninput = () => {
      const confirm = document.querySelector<HTMLButtonElement>('#rank')
      if (confirm) confirm.disabled = true
      controls.classList.add('edited')
    }
    control.onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); update() } }
  }
  panel.append(controls)
  if (file.error) panel.append(el('p', 'warning', 'Review the file, header and table settings.'))
  if (preview) {
    panel.append(el('p', 'range', preview.count + ' rows · records ' + (selection.header + 1) + '–' +
      (selection.header + preview.count) + ' · ' + (selection.header - 1) + ' preamble rows skipped'))
    for (const message of preview.warnings) panel.append(el('p', 'warning', message))
    panel.append(table(sideName(side) + ' preview', ['Record', ...preview.columns.map(column)],
      preview.sample.map(r => [String(r.record), ...r.cells.map(raw)])))
  }
  return panel
}

export function inputView(page: Page, files: Files, dispatch: Dispatch, choose: Choose, sample: () => void): HTMLElement {
  const confirm = button('Confirm tables →', () => dispatch({ kind: 'rank' }), 'primary')
  confirm.id = 'rank'
  confirm.disabled = !page.previews.L || !page.previews.R || !!files.L?.error || !!files.R?.error
  return el('div', '', heading('Compare two exports', 'Choose a main table and a lookup table. You’ll confirm the ID columns before matching.'),
    el('div', 'grid', ...sides.map(side => source(side, files, page, dispatch, choose))),
    el('div', 'toolbar', !files.L && !files.R ? button('Try with sample data', sample, 'sample') : el('span', 'muted', 'Your originals stay unchanged.'), confirm))
}

export function keyView(page: Page, dispatch: Dispatch): HTMLElement {
  const choices = page.choices!
  const names = sides.map(s => page.previews[s]!.columns.map(column))
  const selects = names.map((values, i) => select(sideName(sides[i]) + ' ID column', values, -1))
  const fields = selects.map(s => s.querySelector('select')!)
  const list = el('fieldset', 'choices', el('legend', '', 'Suggested columns'))
  const confirm = button('Confirm columns →', () => dispatch({ kind: 'confirm',
    columns: [fields[0].selectedIndex, fields[1].selectedIndex] }), 'primary')
  confirm.disabled = true
  for (const field of fields) field.onchange = () => {
    for (const radio of list.querySelectorAll('input')) radio.checked = false
    confirm.disabled = fields.some(f => f.selectedIndex < 0)
  }
  for (const { score: s, examples } of choices) {
    const radio = el('input')
    radio.name = 'key'
    radio.type = 'radio'
    radio.onchange = () => {
      fields.forEach((field, i) => field.selectedIndex = s.columns[i])
      confirm.disabled = false
    }
    const coverage = sides.map((side, i) => sideName(side) + ' ' + s.hits[i] + '/' + page.previews[side]!.count +
      ' (' + (100 * s.hits[i] / page.previews[side]!.count).toFixed(1) + '%)')
    const title = names[0][s.columns[0]] + ' ↔ ' + names[1][s.columns[1]]
    const card = el('div', 'candidate', el('label', '', radio, el('strong', '', title)),
      el('p', '', s.unique + ' unique pairs · ' + s.shared + ' shared IDs · ' + s.repeated + ' repeated rows'),
      el('p', 'muted', coverage.join(' · ')))
    if (examples.length >= 2 && examples.every(pair => pair.every((row, i) =>
      raw(row.cells[s.columns[i]]) === String(row.record - page.previews[sides[i]]!.selection.header)))) {
      const warning = el('p', 'warning', 'These examples look like row numbers. If the files are sorted differently, even 100% overlap can pair the wrong records.')
      warning.id = 'order-hint-' + s.columns.join('-')
      radio.setAttribute('aria-describedby', warning.id)
      card.append(warning)
    }
    if (s.probe) card.append(el('p', 'warning', 'Tentative with ' + s.probe + ' · ' + labels[s.probe] +
      '. Confirmation starts with exact values.'))
    if (s.tiedCount > 1) card.append(el('p', 'warning', s.tiedCount + ' candidates tied, including any outside the top three.'))
    if (examples.length) card.append(el('details', '', el('summary', '', 'Example pairs · ' +
      examples[0].map((r, i) => raw(r.cells[s.columns[i]])).join(' ↔ ')),
      table('Known record check', ['Left row', 'Left fields', 'Right row', 'Right fields'],
        examples.map(pair => pair.flatMap(r => [r.id, r.cells.map(raw).join(' · ')])))))
    list.append(card)
  }
  if (!choices.length) list.append(el('p', 'warning', 'No shared ID evidence. Select both columns manually.'))
  else if (!choices[0].score.unique) list.append(el('p', 'warning', 'Duplicate-only overlap. No unique pairs support this suggestion.'))
  return el('div', '', heading('Confirm your ID columns', 'Even a perfect match can use the wrong ID. Check a known pair against another field, such as a customer name or invoice amount.'),
    el('div', 'key-grid', list, el('div', 'panel stack', el('h2', '', 'Your selection'), ...selects,
      el('p', 'muted', 'Choose a suggestion or set both columns manually. All records count toward coverage.'), confirm)))
}
