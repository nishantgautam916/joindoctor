import type { Report } from '../protocol'
import { defaults } from '../engine/model'
import { changesName, slots } from '../labels'
import { button, el, heading, type Dispatch } from './html'

function totals({ current: c }: Report) {
  const pairs = c.exact[0] + c.cleaned[0]
  const outside = slots.map(i => c.excluded[i] + c.ambiguous[i] + c.leftOnly[i] + c.rightOnly[i])
  return { pairs, outside, exceptions: outside[0] + outside[1] }
}

export function reconciliation(data: Report) {
  const { pairs, outside } = totals(data)
  return el('div', 'balance', ...slots.map(i => el('p', '', el('strong', '', data.text.full[i]),
    ' · ' + (pairs + outside[i]) + ' rows = ' + pairs + ' paired + ' + outside[i] + ' outside the merge')))
}

export function downloadView(data: Report, dispatch: Dispatch, back: () => void) {
  const { pairs, outside, exceptions } = totals(data)
  const matched = el('input'), all = el('input')
  const option = (input: HTMLInputElement, title: string, hint: string, count: number) => {
    input.type = 'radio'
    input.name = 'format'
    input.id = input === matched ? 'matched' : 'allMain'
    return el('label', 'format', input, el('span', '', el('strong', '', title),
      el('span', '', hint), el('span', 'preview-counts', 'Merged · ' + count + ' rows   |   Not merged · ' + exceptions + ' rows')))
  }
  const choices = el('fieldset', 'stack', el('legend', '', 'Choose a merge format'),
    option(matched, 'Matched rows only', 'Merged contains confirmed pairs. Not merged lists all unpaired rows from both files with reasons.', pairs),
    option(all, 'Keep all main-file rows', 'Keep the original main-file order. For unpaired rows, lookup fields stay blank and Status explains why. Not merged still lists all unpaired rows from both files.', pairs + outside[0]))
  matched.checked = true
  const merge = button('Download merged workbook', b => dispatch({
    kind: 'export', book: 'merged', format: all.checked ? 'allMain' : 'matched'
  }, b), 'primary')
  const audit = button('Download audit report', b => dispatch({ kind: 'export', book: 'audit' }, b))
  merge.id = 'merged'
  audit.id = 'audit'
  const previous = button('Back to review', back, 'plain')
  previous.id = 'back'
  const custom = JSON.stringify(data.approved.placeholders) !== JSON.stringify(defaults.placeholders)
  return el('div', 'downloads', heading('Download your results', 'Matching ' + data.text.selected.join(' with ')),
    el('section', 'panel stack', el('h2', '', pairs ? pairs + (pairs === 1 ? ' confirmed pair' : ' confirmed pairs')
      : 'No pairs were confirmed. All source rows are in Not merged.'),
    el('p', '', 'Approved changes · ' + changesName(data.approved) +
      (custom ? ' · Edited placeholders ' + JSON.stringify(data.approved.placeholders) : '')), reconciliation(data)),
    el('p', 'guidance', 'Both workbooks contain your file names and original data. Save them somewhere private.'),
    el('div', 'key-grid',
      el('section', 'panel stack', el('h2', '', 'Merge confirmed pairs'),
        el('p', '', 'Get confirmed pairs side by side, plus every row that did not merge and what to do next.'), choices, merge),
      el('section', 'panel stack', el('h2', '', 'Audit report'),
        el('p', '', 'See every source row, how IDs were compared and which fixes are still suggestions.'),
        el('p', 'muted', 'The Matched sheet always contains confirmed pairs only. Both workbooks copy original values as text.'), audit)),
    el('div', 'actions', previous))
}
