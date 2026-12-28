import { goals } from '../goals'
import { matchStatus, usage, changesName, explain, findingName, observed, outcomeName, possible, reference,
  ruleName, sideOf, slots, type Presentation } from '../labels'
import { reconciliation } from './download'
import { labels } from '../engine/detectors'
import { defaults, rules } from '../engine/model'
import type { Change, Outcome, Policy } from '../engine/model'
import type { Counts } from '../engine/report'
import type { Detail, Filter, Report, Slice, Summary } from '../protocol'
import { button, el, figures, heading, raw, table, typed, visible } from './html'
import type { Dispatch } from './html'

const changes: Record<Change, string> = { recovered: 'Recovered', atRisk: 'At risk', unresolved: 'Unresolved · Needs a decision', kept: 'Kept' }
const meaning: Record<Change, string> = {
  recovered: 'Previously unmatched rows would gain partners.',
  atRisk: 'An approved pair would break.',
  unresolved: 'Other rows still need review. Rows at risk count separately.',
  kept: 'These rows would keep all their partners.'
}
const pairCount = (n: number, label = '') => n + ' ' + (label ? label + ' ' : '') + (n === 1 ? 'pair' : 'pairs')
const both = (n: readonly number[], text: Presentation) => slots.map(i => n[i] + ' in ' + text.files[i]).join(' · ')
const pairs = (c: Counts) => c.pairs
const policyName = (p: Policy) => changesName(p) +
  (JSON.stringify(p.placeholders) === JSON.stringify(defaults.placeholders) ? '' : ' · Edited placeholders')

export function filterName(filter: Filter, data: Report): string {
  if (typeof filter === 'number') return findingName(data.summaries[filter].code, data.text.files)
  if (filter === 'all') return 'All rows'
  if (filter === 'switches') return 'Partner switches'
  return filter in changes ? changes[filter as Change] : outcomeName(filter as Outcome, data.text.files)
}

function evidence(d: Detail, text: Presentation): (string | Node)[] {
  const a = d.current, p = d.proposed ?? a, projected = p.projection, c = projected.original
  const info = [c.kind + ' ' + visible(raw(c)), c.display && c.display !== raw(c) && 'Display ' + c.display,
    c.format && 'Format ' + c.format].filter(Boolean).join('\n')
  const trace = projected.steps.map(s => ruleName(s.rule) + ' ' + typed(s.before) + ' → ' + typed(s.after)).join('\n')
  const reason = d.exception && explain(d.exception, text.files)
  if (reason && d.proposed) {
    if (d.exception?.reason === 'collision') {
      reason[0] = 'These settings would make different IDs look the same within a file.'
      reason[1] = 'Review the original IDs and revise the fixes if the difference matters.'
    }
    if (d.exception?.reason === 'miss') reason[0] = 'No eligible row in ' + reason[2] + ' would match this ID.'
  }
  const outcome = matchStatus(p,text.files,!!d.proposed)
  const detail = [d.proposed && 'Preview only', d.note, d.group, d.newExclusion && 'New exclusion',
    reason && reason[0] + ' ' + reason[1] + ' Affected file · ' + reason[2], trace].filter(Boolean).join('\n')
  return [el('details', '', el('summary', '', reference(d.row.id, text)), ...d.row.cells.map((v, i) =>
    el('p', '', text.headings[sideOf(d.row.id)][i] + ' · ' + raw(v)))), info,
    a.projection.excluded ? 'Excluded' : a.projection.key ? typed(a.projection.key) : '—', a.partner ? reference(a.partner, text) : usage(a) || '—',
    d.proposed && projected.excluded ? 'Excluded' : d.proposed && projected.key ? typed(projected.key) : '—', d.proposed?.partner ? reference(d.proposed.partner, text) : d.proposed && usage(p) || '—',
    outcome + (d.change ? '\n' + changes[d.change] : ''), detail || '—']
}

function rows(caption: string, examples: Detail[], text: Presentation): HTMLElement {
  const headers = ['Row & fields', 'Original ID', 'Approved ID', 'Old partner', 'Proposed ID', 'New partner', 'Outcome', 'Evidence & steps']
  const preview = examples.some(d => d.proposed)
  const data = examples.map(d => evidence(d, text))
  if (!preview) {
    headers.splice(4, 2)
    headers[3] = 'Partner'
    data.forEach(r => r.splice(4, 2))
  }
  return table(caption, headers, data)
}

export function showSlice(node: HTMLElement, slice: Slice, data: Report, dispatch: Dispatch, opener?: HTMLElement): void {
  const { offset, count, filter } = slice
  const range = 'Rows ' + (offset + 1) + '–' + Math.min(offset + 50, count) + ' of ' + count
  const title = el('h3', '', filterName(filter, data) + ' · ' + range)
  title.tabIndex = -1
  const move = (n: number) => dispatch({ kind: 'page', filter, offset: n }, opener)
  const prev = button('Previous', () => move(offset - 50))
  prev.id = 'prev'
  const next = button('Next', () => move(offset + 50))
  next.id = 'next'
  prev.disabled = offset === 0
  next.disabled = offset + 50 >= count
  const close = button('Close rows', () => {
    node.replaceChildren()
    const focus = opener ?? document.querySelector<HTMLButtonElement>('.changes button:enabled')
    focus?.focus()
  })
  node.replaceChildren(el('div', 'toolbar', title, close),
    rows(range, slice.rows, data.text),
    el('div', 'actions', prev, next))
  // Initial render is detached. Paging that same table has no filter opener.
  if (node.isConnected) title.focus()
}

function inspect(filter: Filter, dispatch: Dispatch, label: string, count: number, cls = '') {
  const b = button(label, opener => dispatch({ kind: 'page', filter, offset: 0 }, opener), cls)
  b.disabled = !count
  return b
}

function snapshot(report: Report, dispatch: Dispatch) {
  const { current, baseline, proposed, text } = report
  const counts = proposed ?? current
  const totals = el('div', 'metrics')
  for (const outcome of ['excluded', 'ambiguous', 'leftOnly', 'rightOnly', 'exact', 'cleaned'] as const) {
    const [l, r] = counts[outcome]
    const b = inspect(outcome, dispatch, outcomeName(outcome, text.files), l + r)
    b.id = 'filter-' + outcome
    b.append(el('strong', '',
      outcome === 'leftOnly' ? l + ' in ' + text.files[0] : outcome === 'rightOnly' ? r + ' in ' + text.files[1] : both([l, r], text)))
    totals.append(b)
  }
  return el('section', 'snapshot', el('div', 'toolbar', el('h2', '', pairCount(pairs(current), 'confirmed')),
    el('span', 'muted', pairCount(pairs(baseline), 'original') + ' · Approved changes · ' + policyName(report.approved))),
    reconciliation(report),
    inspect('all', dispatch, 'View all rows', 1),
    proposed && el('h3', '', pairCount(pairs(proposed), 'proposed')), totals,
    el('p', 'muted', 'Exact pairs were in the original match. Other pairs need a rule or placeholder change. ' +
      'For IDs with no counterpart, check export dates and filters.'))
}

function finding(s: Summary, index: number, dispatch: Dispatch, draft: boolean, text: Presentation): HTMLElement {
  const title = el('summary', '', findingName(s.code, text.files), ' ', el('span', 'code', '(' + s.code + ')'),
    el('span', 'possible', draft ? 'Preview only' : s.proposal ? possible : observed),
    s.proposal && !draft && el('span', 'possible', policyName(s.proposal)),
    el('span', 'count', both(s.affected, text)))
  const panel = el('details', 'finding', title, el('p', '', s.reason + ' ' + s.action),
    el('p', 'muted', 'Distinct original IDs · ' + both(s.distinct, text) +
      (s.avoided !== undefined ? ' · ' + s.avoided + ' avoided exact pairs' : '')))
  if (s.totals) panel.append(el('p', '', el('strong', '', 'Across all rows with these settings'),
    ' · ' + pairCount(s.totals.pairCounts.recovered, 'recovered') + ' · ' + pairCount(s.totals.pairCounts.atRisk) +
    ' at risk · Needs a decision · ' + both(s.totals.unresolved, text)))
  panel.append(rows('Examples in source order', s.examples, text), el('div', 'actions',
    inspect(index, dispatch, 'Inspect all affected rows', s.examples.length),
    s.proposal && !draft && button('Preview ' + policyName(s.proposal!), () => dispatch({ kind: 'simulate', policy: s.proposal! }), 'primary'),
    s.code === 'J06' && button('Edit placeholders', () => document.getElementById('tokens')?.focus())))
  return panel
}

export function editor(data: Pick<Report,'draft'|'approved'>, dispatch: Dispatch, amounts = false): HTMLElement {
  const policy = data.draft ?? data.approved
  const group = el('fieldset', 'editor', el('legend', '', 'Preview fixes'))
  const tokens = el('textarea')
  tokens.id = 'tokens'
  tokens.rows = 3
  tokens.value = policy.placeholders.join('\n')
  tokens.spellcheck = false
  tokens.autocomplete = 'off'
  const formatted = el('input')
  formatted.type = 'checkbox'
  formatted.id = 'formatted'
  formatted.checked = !!policy.formatted
  const simulate = () => dispatch({ kind: 'simulate', policy: {
    ...(amounts ? {formatted:formatted.checked} : {}),
    enabled: rules.filter((_, i) => fields[i].checked),
    placeholders: tokens.value.split(/\r?\n/).filter(s => s.length > 0)
  } })
  const fields = rules.map(r => {
    const input = el('input')
    input.type = 'checkbox'
    input.id = r
    input.checked = policy.enabled.includes(r)
    input.onchange = simulate
    group.append(el('label', 'rule', input, labels[r], el('span', 'code', '(' + r + ')')))
    return input
  })
  if (amounts) {
    formatted.onchange = simulate
    group.append(el('label','rule',formatted,'Read formatted numbers'),
      el('small','','Amount text only. Optional sign first, then ₹, Rs. or $ with at most one space after the mark. Use plain digits or groups like 1,200,000 or 12,00,000 without leading zeros. Use a dot for decimals. We reject 1,2 and 1.200,50 because comma decimals are ambiguous. Use one currency. No conversion.'))
  }
  const preview = button('Preview list changes', simulate)
  const notice = el('p', 'warning', 'List edited. Preview list changes to refresh these results.')
  notice.hidden = true
  tokens.oninput = () => {
    if (!tokens.dataset.dirty) dispatch({kind:'dirty'})
    tokens.dataset.dirty = 'true'
    const decisions = document.querySelector<HTMLElement>('#decisions')
    if (decisions) decisions.inert = true
    for (const b of document.querySelectorAll<HTMLButtonElement>('#apply, #continue, #undo')) b.disabled = true
    const ack = document.querySelector<HTMLInputElement>('#ack')
    if (ack) ack.checked = false
    notice.hidden = false
    preview.className = 'primary'
    document.querySelector('#status')!.textContent = 'List edited. Preview changes to refresh counts and enable approval.'
  }
  const list = el('label', 'control', 'Excluded placeholders', tokens)
  const restore = button('Restore approved list', () => {
    tokens.value = data.approved.placeholders.join('\n')
    if (data.draft) simulate()
    else dispatch({ kind: 'discard' })
  }, 'plain')
  group.append(el('p', 'muted', 'ID fixes apply to both files in this order. Joiners and case can carry meaning.'),
    list, el('span', 'muted', 'One per line. Remove 0 to allow it.'), notice, preview, restore)
  return group
}

function approval(data: Report, dispatch: Dispatch): HTMLElement {
  const totals = data.changes!, risk = totals.pairCounts.atRisk, risks = data.risks!
  const ack = el('input')
  ack.id = 'ack'
  ack.type = 'checkbox'
  const apply = button('Approve these changes', () => dispatch({ kind: 'apply', preview: data.preview!, acknowledgeLoss: ack.checked }), 'primary')
  apply.id = 'apply'
  apply.disabled = !!risk || !!data.switches
  ack.onchange = () => { apply.disabled = !ack.checked || !!data.switches }
  const filters = el('div', 'metrics changes')
  const order: Change[] = risk ? ['atRisk', 'recovered', 'unresolved', 'kept'] : ['recovered', 'atRisk', 'unresolved', 'kept']
  for (const value of order) {
    const [l, r] = totals[value]
    const b = inspect(value, dispatch, changes[value] + (value === 'unresolved' ? '' : ' · ' + pairCount(totals.pairCounts[value])),
      l + r, value === 'atRisk' && risk ? 'risk' : '')
    b.append(el('strong', '', both([l, r], data.text)), el('span', '', meaning[value]))
    filters.append(b)
  }
  return el('section', 'decision', el('h2', '', 'Review proposed changes'),
    el('p', '', 'Preview only · ' + policyName(data.draft!)),
    el('p', '', risks.newExclusions + ' newly excluded rows · ' + risks.newRepeats + ' new repeat groups · ' +
      risks.collisions + ' collision groups held for review'),
    data.switches > 0 && el('div', 'warning', 'A row would change partners. Revise the fixes before approving. ',
      inspect('switches', dispatch, 'Inspect switched rows', data.switches)),
    filters,
    !!risk && !data.switches && el('label', 'warning rule', ack, 'I agree to remove ' + pairCount(risk, 'confirmed') +
      '.'),
    el('div', 'actions', apply))
}

export function reportView(data: Report, dispatch: Dispatch, next: () => void): HTMLElement {
  const preview = !!data.draft
  const details = el('section', 'rows')
  details.id = 'rows'
  if (data.initial) showSlice(details, data.initial, data, dispatch)
  const download = button('Continue to download', next, 'primary')
  download.id = 'continue'
  download.disabled = preview
  const undo = button('Undo', () => dispatch({ kind: 'undo' }))
  undo.id = 'undo'
  undo.disabled = preview || !data.canUndo
  const lead = el('div', 'toolbar', heading(goals[data.goal].review,
    'Matching ' + data.text.selected.join(' with ') + '. Fixes change how these two columns are compared. Your original files and the values copied into the merge stay unchanged.'),
    el('div', 'actions', undo, download))
  const findings = el('section', 'findings', el('h2', '', 'Findings'),
    el('p', 'muted', data.summaries.length ? 'A row can appear in several findings. Do not add the counts or possible gains.'
      : 'No findings for these columns and settings. Review any unmatched rows above.'),
    ...data.summaries.map((s, i) => finding(s, i, dispatch, preview, data.text)))
  const sample = data.sample
  const lookup = sample.lookup
  const count = pairs(data.current)
  const outside = slots.map(i=>data.current.excluded[i]+data.current.ambiguous[i]+data.current.leftOnly[i]+data.current.rightOnly[i])
  const strip = data.goal === 'audit' ?
    figures([[outside[0], 'Unmatched · '+data.text.files[0]],[outside[1], 'Unmatched · '+data.text.files[1]],[count,'Confirmed pairs']]) :
    figures([[sample.count, sample.title+' rows'],[count,'Confirmed pairs'],[outside[0]+outside[1],'Not merged rows']])
  const body = el('div', 'results', !preview && el('section', 'output',
    el('p','lead',goals[data.goal].role),
    lookup && el('p','',lookup.paired + ' paired · ' + (lookup.withText+lookup.withoutText) + ' misses · ' +
      lookup.withText + ' with missing text · ' + lookup.blocked + ' blocked'),
    lookup && inspect('ambiguous',dispatch,'Inspect blocked IDs',data.current.ambiguous[0]+data.current.ambiguous[1]),
    table(sample.title + ' · ' + sample.count + ' rows · preview', sample.headers, sample.rows)),
    snapshot(data, dispatch), preview && approval(data, dispatch), details, findings)
  body.id = 'decisions'
  return el('div', '', lead, !preview && strip, el('div', 'report-grid', el('aside', 'panel', editor(data, dispatch),
    button('Discard draft', () => dispatch({ kind: 'discard' }), 'plain')), body))
}
