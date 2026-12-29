import { selection } from '../engine/lookup'
import { goals } from '../goals'
import { decide } from './goals'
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
      ? select('Sheet inside this Excel file · ' + compact, sheets.map(display), Math.max(0, sheets.indexOf(selection.sheet ?? '')))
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
  header.value = Number.isFinite(selection.header) ? String(selection.header) : ''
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
  return el('div', '', heading('Choose files', goals[page.goal!].role + ' Your originals stay unchanged.'),
    el('div', 'grid', ...sides.map(side => source(side, files, page, dispatch, choose))),
    el('div', 'toolbar', !files.L && !files.R ? button('Try with sample data', sample, 'sample') : el('span', 'muted', 'Your originals stay unchanged.'), confirm))
}

function compareHeaders(page: Page, labels: string[]) {
  const positions = sides.map(s => {
    const index = new Map<string,number[]>()
    page.previews[s]!.columns.forEach((name,i) => {
      if (!index.has(name)) index.set(name, [])
      index.get(name)!.push(i+1)
    })
    return index
  })
  return el('details','',el('summary','','Compare column names'),
    el('p','muted','Names only. Different headings can describe the same field.'),
    ...positions.map((index,i) => table(labels[i], ['Heading','Positions','Comparison'],
      [...index].map(([name,at]) => {
        const other = positions[1-i].get(name)
        return [name.trim() ? name : '(blank)', at.join(', '), !name.trim() ? 'Blank heading' : !other ? 'Only here' :
          other.length !== at.length ? 'Different counts · ' + other.length + ' in ' + labels[1-i] : 'Shared']
      }))))
}

export function keyView(page: Page, files: Files, dispatch: Dispatch): HTMLElement {
  const choices = page.choices!
  const labels = sides.map(s => fileName(s, files[s]))
  const counts = sides.map(s => page.previews[s]!.count)
  const units = sides.map(s => files[s]!.format === 'csv' ? 'record' : 'row')
  const names = sides.map(s => page.previews[s]!.columns.map(column))
  const selects = names.map((values, i) => select('ID column in ' + labels[i], values, page.previous?.[i] ?? -1))
  const fields = selects.map(s => s.querySelector('select')!)
  const grouped = page.goal === 'totals'
  const list = el('fieldset', 'choices', el('legend', '', 'Why this choice?'),
    el('p', 'muted', grouped ? 'Most shared IDs first, then coverage in both files, then main coverage. Repeated transactions count separately. Check broad categories such as Region.' : 'We look first for shared IDs that occur exactly once in each file. If two choices have the same number of these IDs, we compare overlap, then repeated rows.'))
  const amountLabel = select('Amount column in ' + labels[1],names[1],-1)
  const amount = amountLabel.querySelector('select')!
  amount.id = 'amount'
  amount.onchange = () => {
    validate()
    dispatch({kind:'profile',column:amount.selectedIndex},amount)
  }
  const profile = el('p','muted','Choose a different column from the lookup ID. Stored 0.25 displayed as 25% contributes 0.25.')
  profile.id = 'profile'
  const sum = el('input'), count = el('input')
  sum.type = count.type = 'radio'
  sum.name = count.name = 'calculation'
  count.id = 'count-only'
  sum.id = 'sum'
  count.checked = !!page.countOnly
  sum.checked = !count.checked
  const amountOptions = el('div','stack',amountLabel,profile,
    el('p','','Are these amounts in the same unit or currency? Separate mixed units first. Repeated transactions count separately. For grouped numbers and currency marks, preview Read formatted numbers at review.'))
  amountOptions.hidden = count.checked
  sum.onchange = count.onchange = () => {
    amountOptions.hidden = count.checked
    validate()
  }
  const calculation = el('fieldset','stack',el('legend','','Calculation'),
    el('label','rule',sum,'Sum and count'),el('label','rule',count,'Count rows only'),amountOptions)
  const bring = page.goal === 'lookup'
  const options = el('fieldset','stack',el('legend','','Columns to bring over from ' + labels[1]))
  const missing = el('textarea')
  missing.rows = 1
  missing.autocomplete = 'off'
  missing.spellcheck = false
  missing.value = page.selection?.missing ?? ''
  const order = el('p','muted')
  const checks = names[1].map((name,i) => {
    const field = el('input')
    field.type = 'checkbox'
    field.checked = !!page.selection?.fields.includes(i)
    field.onchange = () => validate()
    options.append(el('label','rule',field,name))
    return field
  })
  options.append(el('label','control','Text when no ID is found',missing),
    el('small','','One literal line. Only used for a single eligible main ID with no eligible partner. Blocked IDs and genuine blank fields stay blank.'),order)
  missing.oninput = () => validate()
  const selected = () => bring ? selection({fields:checks.flatMap((f,i) => f.checked ? [i] : []),missing:missing.value},checks.length) : undefined
  function validate() {
    const chosen = selected()
    confirm.disabled = fields.some(f => f.selectedIndex < 0) || (bring && !chosen) || (grouped && !count.checked && (amount.selectedIndex < 0 || amount.selectedIndex === fields[1].selectedIndex))
    order.textContent = chosen ? 'After all main columns · ' + chosen.fields.map(i => names[1][i]).join(' · ') :
      'Choose at least one column and keep missing text to one line of up to 32,767 characters after Excel escaping.'
  }
  const confirm = button('Confirm matching columns', () => {
    const columns = [fields[0].selectedIndex, fields[1].selectedIndex] as const
    const commit = () => dispatch({kind:'confirm', columns, selection:selected(), countOnly:grouped ? count.checked : undefined, amount:grouped && !count.checked ? amount.selectedIndex : undefined, restart: true})
    if (page.active && (page.previous?.some((c,i) => c !== columns[i]) || grouped && (page.countOnly !== count.checked || !count.checked && page.previousAmount !== amount.selectedIndex))) decide('This clears approved changes and Undo. Your files stay open.', 'Start new comparison', 'Go back', commit)
    else commit()
  }, 'primary')
  validate()
  confirm.id = 'confirm'
  for (const field of fields) field.onchange = () => {
    for (const radio of list.querySelectorAll('input')) radio.checked = false
    validate()
  }
  const minimum = (s: typeof choices[number]['score']) => Math.min(s.hits[0] * counts[1], s.hits[1] * counts[0])
  for (const [index, { score: s, examples }] of choices.entries()) {
    if (index === 1) list.append(el('h3', '', 'Other possible matches'))
    const radio = el('input')
    radio.name = 'key'
    radio.type = 'radio'
    radio.onchange = () => {
      fields.forEach((field, i) => field.selectedIndex = s.columns[i])
      validate()
    }
    radio.id = 'suggestion-' + index
    const title = slots.map(i => labels[i] + ' · ' + names[i][s.columns[i]]).join(' ↔ ')
    const card = el('div', 'candidate', el('label', '', radio, el('strong', '', title)))
    if (!grouped && !index && choices[1] && s.tiedCount === 1) {
      const next = choices[1].score
      card.append(el('p', 'lead', s.unique > next.unique ? 'This choice has more one-to-one pairs.'
        : minimum(s) > minimum(next) ? 'This choice has higher overlap in the file with lower coverage.'
        : 'This choice has fewer rows with repeated IDs.'))
    }
    card.append(el('p', '', grouped ? s.shared + ' shared eligible IDs.' : s.unique + ' of ' + s.shared + ' shared IDs occur once in each file.'))
    for (const i of slots) card.append(el('p', 'muted', el('strong', '', labels[i] + ' · ' + names[i][s.columns[i]]),
      el('br'), s.hits[i] + ' of ' + counts[i] + ' rows share an ID with ' + labels[1-i] +
      ' (' + (100 * s.hits[i] / counts[i]).toFixed(1) + '%). ' + (grouped ? s.repeatedRows![i] + ' rows with repeated IDs.' : s.singletons[i] + ' of ' + counts[i] +
      ' rows have an eligible ID that occurs once in this file.')))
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
    if (examples.length) card.append(el('details', '', el('summary', '', grouped ? 'Check example groups' : 'Check example pairs'),
      table(grouped ? 'Sample records and group sizes' : 'Known record check', slots.flatMap(i => [labels[i] + ' ' + units[i], labels[i] + ' fields']),
        examples.map((pair,j) => pair.flatMap((r,i) => [String(r.record) + (grouped ? ' · ' + s.sizes![j][i] + ' rows' : ''), r.cells.map(raw).join(' · ')])))))
    list.append(card)
  }
  if (!choices.length) list.append(el('p', 'warning', grouped ? 'No shared IDs yet. Choose both columns to review possible fixes.' : 'No shared ID evidence. Choose both columns manually.'))
  else if (!grouped && !choices[0].score.unique) list.append(el('p', 'warning', 'Shared IDs repeat. Check which file can supply one answer.'))
  return el('div', '', heading('Confirm matching columns', 'Which columns identify the same ' + (grouped ? 'group' : 'record') + ' in both files? Check a known record against another field. Even perfect overlap can be misleading.'),
    el('div', 'key-grid', list, el('div', 'panel stack', el('h2', '', 'Choose columns manually'), ...selects, bring && options, grouped && calculation, compareHeaders(page, labels),
      el('p', 'muted', grouped ? 'Repeated IDs are allowed. Different IDs that collapse during cleanup are blocked.' : goals[page.goal!].role + ' Collisions and excluded IDs are held for review.'), confirm)))
}
