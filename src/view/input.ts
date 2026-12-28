import { display, fileLabel, ruleName, slots } from '../labels'
import type { Side } from '../engine/model'
import type { Format, TableSelection, ReadError } from '../io/types'
import type { Page } from '../protocol'
import { button, column, el, heading, raw, select, sideName, sides, table } from './html'
import type { Dispatch } from './html'

export type FileState = {
  name: string, format: Format, selection: TableSelection, error?: ReadError, edited?: boolean, sample?: boolean
}
export type Files = Partial<Record<Side, FileState>>
type Choose = (side: Side, file: File) => void
const delimiters = [',', ';', '\t'] as const

export function fileName(side: Side, file?: FileState, full = true) {
  return file ? fileLabel(file, side === 'L' ? 0 : 1, full) : sideName(side)
}

function picker(side: Side, choose: Choose, file?: FileState): HTMLElement {
  const input = el('input')
  input.type = 'file'
  input.id = 'file' + side
  input.accept = '.csv,.xlsx'
  input.autocomplete = 'off'
  const action = file ? 'Replace ' + fileName(side, file) : 'Choose ' + sideName(side).toLowerCase()
  input.setAttribute('aria-label', action)
  input.onchange = () => { if (input.files?.[0]) choose(side, input.files[0]) }
  const icon = el('span', 'file-icon', el('span'), el('span'), el('span'))
  icon.setAttribute('aria-hidden', 'true')
  const zone = el('label', 'drop' + (file ? ' small' : ''), input, icon,
    !file && el('strong', '', 'Drop a file here'),
    el('span', 'browse', file ? 'Replace ' + fileName(side, file, false) : action),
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
  const panel = el('section', 'panel source', el('h2', '', fileName(side, file)), picker(side, choose, file))
  if (!file) return panel
  const { selection, format } = file
  const name = fileName(side, file), compact = fileName(side, file, false)
  const sheets = preview?.sheets ?? file.error?.sheets ?? []
  const menu = format === 'csv'
    ? select('Delimiter in ' + compact, ['Comma', 'Semicolon', 'Tab'], delimiters.indexOf(selection.delimiter ?? ','))
    : sheets.length > 1
      ? select('Sheet inside this Excel file', sheets.map(display), Math.max(0, sheets.indexOf(selection.sheet ?? '')))
      : el('div', 'control', 'Sheet inside this Excel file', el('strong', '', sheets.length ? display(sheets[0]) : 'Unavailable'))
  const field = menu.querySelector('select')
  if (field) {
    field.id = 'menu' + side
    field.setAttribute('aria-label', (format === 'csv' ? 'Delimiter in ' : 'Sheet inside this Excel file · ') + name)
  }
  const header = el('input')
  header.id = 'header' + side
  header.type = 'number'
  header.min = '1'
  header.value = String(selection.header)
  header.required = true
  const read = () => ({ header: header.valueAsNumber, ...(format === 'csv'
    ? { delimiter: delimiters[field!.selectedIndex] } : { sheet: sheets[field?.selectedIndex ?? 0] }) })
  const update = () => {
    if (!header.reportValidity()) return
    file.edited = false
    file.selection = read()
    dispatch({ kind: 'select', side, selection: file.selection })
  }
  const headerLabel = 'Row that contains the column names in '
  header.setAttribute('aria-label', headerLabel + name)
  const apply = button('Update ' + compact, update)
  apply.id = 'update' + side
  apply.setAttribute('aria-label', 'Update ' + name)
  const controls = el('div', 'controls' + (file.edited ? ' edited' : ''), menu,
    el('label', 'control', headerLabel + compact, header), apply)
  for (const control of [field, header]) {
    if (!control) continue
    control.oninput = () => {
      file.edited = true
      file.selection = read()
      const confirm = document.querySelector<HTMLButtonElement>('#rank')
      if (confirm) confirm.disabled = true
      controls.classList.add('edited')
      panel.querySelectorAll('.range,.scroll').forEach(node => node.remove())
    }
    control.onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); update() } }
  }
  panel.append(controls)
  if (file.error) panel.append(el('p', 'warning', 'Review the file, header and table settings.'))
  if (preview && !file.edited) {
    panel.append(el('p', 'range', preview.count + ' rows · ' + (format === 'csv' ? 'records ' : 'rows ') + (selection.header + 1) + '–' +
      (selection.header + preview.count) + ' · ' + (selection.header - 1) + ' preamble rows skipped'))
    for (const message of preview.warnings) panel.append(el('p', 'warning', message))
    panel.append(table(name + ' preview', [format === 'csv' ? 'Record' : 'Row', ...preview.columns.map(column)],
      preview.sample.map(r => [String(r.record), ...r.cells.map(raw)])))
  }
  return panel
}

export function inputView(page: Page, files: Files, dispatch: Dispatch, choose: Choose, sample: () => void): HTMLElement {
  const confirm = button('Confirm tables and find matching columns', () => dispatch({ kind: 'rank' }), 'primary')
  confirm.id = 'rank'
  confirm.disabled = !page.previews.L || !page.previews.R || sides.some(s => !!files[s]?.error || files[s]?.edited)
  return el('div', '', heading('Choose files', 'Find matching columns, check problems and merge confirmed rows. Your files stay on this device.'),
    el('p', 'guidance', 'The main file sets the row order. The lookup file adds columns. Neither original file will change.'),
    el('div', 'grid', ...sides.map(side => source(side, files, page, dispatch, choose))),
    el('div', 'toolbar', !files.L && !files.R ? button('Try with sample data', sample, 'sample') : el('span', 'muted', 'Your originals stay unchanged.'), confirm))
}

export function keyView(page: Page, files: Files, dispatch: Dispatch): HTMLElement {
  const choices = page.choices!
  const labels = sides.map(s => fileName(s, files[s]))
  const counts = sides.map(s => page.previews[s]!.count)
  const units = sides.map(s => files[s]!.format === 'csv' ? 'record' : 'row')
  const names = sides.map(s => page.previews[s]!.columns.map(column))
  const selects = names.map((values, i) => select('ID column in ' + labels[i], values, -1))
  const fields = selects.map(s => s.querySelector('select')!)
  const list = el('fieldset', 'choices', el('legend', '', 'Why this pair?'),
    el('p', 'muted', 'We look first for shared IDs that occur exactly once in each file. If two choices have the same number of these IDs, we compare overlap, then repeated rows.'))
  const confirm = button('Confirm matching columns', () => dispatch({ kind: 'confirm',
    columns: [fields[0].selectedIndex, fields[1].selectedIndex] }), 'primary')
  confirm.disabled = true
  confirm.id = 'confirm'
  for (const field of fields) field.onchange = () => {
    for (const radio of list.querySelectorAll('input')) radio.checked = false
    confirm.disabled = fields.some(f => f.selectedIndex < 0)
  }
  const minimum = (s: typeof choices[number]['score']) => Math.min(s.hits[0] * counts[1], s.hits[1] * counts[0])
  for (const [index, { score: s, examples }] of choices.entries()) {
    if (index === 1) list.append(el('h3', '', 'Other possible matches'))
    const radio = el('input')
    radio.name = 'key'
    radio.type = 'radio'
    radio.onchange = () => {
      fields.forEach((field, i) => field.selectedIndex = s.columns[i])
      confirm.disabled = false
    }
    radio.id = 'suggestion-' + index
    const title = slots.map(i => labels[i] + ' · ' + names[i][s.columns[i]]).join(' ↔ ')
    const card = el('div', 'candidate', el('label', '', radio, el('strong', '', title)))
    if (!index && choices[1] && s.tiedCount === 1) {
      const next = choices[1].score
      card.append(el('p', 'lead', s.unique > next.unique ? 'This choice has more one-to-one pairs.'
        : minimum(s) > minimum(next) ? 'This choice has higher overlap in the file with lower coverage.'
        : 'This choice has fewer rows with repeated IDs.'))
    }
    card.append(el('p', '', s.unique + ' of ' + s.shared + ' shared IDs occur once in each file.'))
    for (const i of slots) card.append(el('p', 'muted', el('strong', '', labels[i] + ' · ' + names[i][s.columns[i]]),
      el('br'), s.hits[i] + ' of ' + counts[i] + ' rows share an ID with ' + labels[1-i] +
      ' (' + (100 * s.hits[i] / counts[i]).toFixed(1) + '%). ' + s.singletons[i] + ' of ' + counts[i] +
      ' rows have an eligible ID that occurs once in this file.'))
    card.append(el('p', 'muted', s.repeated + ' rows across both files have repeated eligible IDs. Hits include repeats.'))
    if (examples.length >= 2 && examples.every(pair => pair.every((row, i) =>
      raw(row.cells[s.columns[i]]) === String(row.record - page.previews[sides[i]]!.selection.header)))) {
      const warning = el('p', 'warning', 'These examples look like row numbers. If the files are sorted differently, even 100% overlap can pair the wrong records.')
      warning.id = 'order-hint-' + index
      radio.setAttribute('aria-describedby', warning.id)
      card.append(warning)
    }
    if (s.probe) card.append(el('p', 'warning', 'Possible after ' + ruleName(s.probe) + '. Confirming starts with exact values.'))
    if (s.tiedCount > 1) card.append(el('p', 'warning', 'These choices have equal evidence. ' +
      s.tiedCount + ' choices tied, including any outside the top three.'))
    if (examples.length) card.append(el('details', '', el('summary', '', 'Check example pairs'),
      table('Known record check', slots.flatMap(i => [labels[i] + ' ' + units[i], labels[i] + ' fields']),
        examples.map(pair => pair.flatMap(r => [String(r.record), r.cells.map(raw).join(' · ')])))))
    list.append(card)
  }
  if (!choices.length) list.append(el('p', 'warning', 'No shared ID evidence. Choose both columns manually.'))
  else if (!choices[0].score.unique) list.append(el('p', 'warning', 'Shared IDs repeat. No one-to-one pairs were found.'))
  return el('div', '', heading('Confirm matching columns', 'Which columns identify the same record in both files? Check a known pair against another field before you confirm.'),
    el('div', 'key-grid', list, el('div', 'panel stack', el('h2', '', 'Choose columns manually'), ...selects,
      el('p', 'muted', 'Choose a suggestion or set both columns manually. Even perfect overlap can identify the wrong records.'), confirm)))
}
