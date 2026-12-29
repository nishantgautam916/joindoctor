import { goals } from '../goals'
import type { Report } from '../protocol'
import { defaults } from '../engine/model'
import { changesName, slots } from '../labels'
import { button, el, heading, type Dispatch } from './html'

function totals({ current: c }: Report) {
  const pairs = c.pairs
  const used = slots.map(i => c.exact[i]+c.cleaned[i])
  const outside = slots.map(i => c.excluded[i] + c.ambiguous[i] + c.leftOnly[i] + c.rightOnly[i])
  return { pairs, used, outside, exceptions: outside[0] + outside[1] }
}

export function reconciliation(data: Report) {
  const { used, outside } = totals(data)
  return el('div', 'balance', ...slots.map(i => el('p', '', el('strong', '', data.text.full[i]),
    ' · ' + (used[i] + outside[i]) + ' rows = ' + used[i] + ' used + ' + outside[i] + ' outside the merge')))
}

export function downloadView(data: Report, dispatch: Dispatch, back: () => void) {
  const { pairs, used, outside, exceptions } = totals(data)
  const goal = data.goal
  const merge = goal === 'audit' ? undefined : goal === 'lookup' ?
    button('Download lookup workbook', b => dispatch({kind:'export',book:'lookup'},b), 'primary') : button('Download merged workbook', b => dispatch({
    kind: 'export', book: 'merged', format: goal
  }, b), 'primary')
  const audit = button('Download audit report', b => dispatch({ kind: 'export', book: 'audit' }, b), merge ? '' : 'primary')
  if (merge) merge.id = goal === 'lookup' ? 'lookup' : 'merged'
  audit.id = 'audit'
  const previous = button('Back to review', back, 'plain')
  previous.id = 'back'
  const custom = JSON.stringify(data.approved.placeholders) !== JSON.stringify(defaults.placeholders)
  return el('div', 'downloads', heading('Download your results', 'Matching ' + data.text.selected.join(' with ')),
    el('section', 'panel stack', el('h2', '', pairs ? pairs + (pairs === 1 ? ' confirmed pair' : ' confirmed pairs')
      : goal === 'audit' ? 'No pairs were confirmed.' : 'No pairs were confirmed. All source rows are in Not merged.'),
    el('p', '', 'Approved changes · ' + changesName(data.approved) +
      (custom ? ' · Edited placeholders ' + JSON.stringify(data.approved.placeholders) : '')), reconciliation(data)),
    el('p', 'guidance', 'This workbook contains file names and original data. Save it somewhere private.'),
    el('div', 'key-grid',
      merge && el('section', 'panel stack', el('h2', '', goals[goal].title),
        el('p', '', goals[goal].role + ' Unpaired rows are listed with reasons on Not merged.' +
          (goal === 'lookup' || goal === 'matched' ? '' : ' Missing partner fields stay blank.')),
        data.sample.lookup && el('p','', 'Text when no ID is found · ' + JSON.stringify(data.sample.lookup.missing) +
          ' · Used on ' + data.sample.lookup.withText + ' eligible misses only. Blocked IDs and blank source values remain blank.'),
        el('p','preview-counts',data.sample.title + ' · ' + data.sample.count + ' rows   |   Not merged · ' + exceptions + ' rows'),
        el('details','',el('summary','','Output columns'), ...data.sample.headers.map(h => el('p','',h))), merge),
      el('section', 'panel stack', el('h2', '', 'Audit report'),
        el('p', '', 'Includes all original columns. Filter Outcome on each source sheet for unmatched rows.'),
        el('p','muted','Matched · ' + pairs + ' rows. Findings · ' + data.findingRows + ' rows including continuations.'),
        ...slots.map(i => el('p','muted',data.text.full[i] + ' · ' + (outside[i]+used[i]) + ' rows')), audit)),
    el('div', 'actions', previous))
}
