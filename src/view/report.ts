import { labels } from '../engine/detectors'
import { defaults, rules } from '../engine/model'
import type { Change, Outcome, Policy } from '../engine/model'
import type { Counts } from '../engine/report'
import type { Detail, Filter, Report, Slice, Summary } from '../protocol'
import { button, el, heading, raw, table, typed, visible } from './html'
import type { Dispatch } from './html'

const outcomes: Record<Outcome, string> = { exact: 'Exact', cleaned: 'Cleaned', excluded: 'Excluded',
  ambiguous: 'Ambiguous', leftOnly: 'Left only', rightOnly: 'Right only' }
const changes: Record<Change, string> = { recovered: 'Recovered', atRisk: 'At risk', unresolved: 'Needs a decision', kept: 'Kept' }
const meaning: Record<Change, string> = {
  recovered: 'Two previously unmatched rows would pair.',
  atRisk: 'An approved pair would break.',
  unresolved: 'Other rows still need review. Rows at risk count separately.',
  kept: 'Both rows would keep the same partner.'
}
const pairCount = (n: number, label = '') => n + ' ' + (label ? label + ' ' : '') + (n === 1 ? 'pair' : 'pairs')
const both = (n: readonly number[]) => n[0] + ' left · ' + n[1] + ' right'
const pairs = (c: Counts) => c.exact[0] + c.cleaned[0]
const policyName = (p: Policy) => (p.enabled.join(' + ') || 'Exact values') +
  (JSON.stringify(p.placeholders) === JSON.stringify(defaults.placeholders) ? '' : ' · Edited placeholders')

export function filterName(filter: Filter, data: Report): string {
  if (typeof filter === 'number') return labels[data.summaries[filter].code]
  if (filter === 'switches') return 'Partner switches'
  return filter in changes ? changes[filter as Change] : outcomes[filter as Outcome]
}

function evidence(d: Detail): (string | Node)[] {
  const a = d.current, p = d.proposed ?? a, projected = p.projection, c = projected.original
  const info = [c.kind + ' ' + visible(raw(c)), c.display && c.display !== raw(c) && 'Display ' + c.display,
    c.format && 'Format ' + c.format].filter(Boolean).join('\n')
  const trace = projected.steps.map(s => s.rule + ' ' + typed(s.before) + ' → ' + typed(s.after)).join('\n')
  const detail = [d.note, d.group, d.newExclusion && 'New exclusion', projected.excluded, trace].filter(Boolean).join('\n')
  return [el('details', '', el('summary', '', d.row.id), ...d.row.cells.map((v, i) =>
    el('p', '', (i + 1) + ' · ' + raw(v)))), info,
    a.projection.excluded ?? (a.projection.key ? typed(a.projection.key) : '—'), a.partner ?? '—',
    d.proposed && projected.key ? typed(projected.key) : '—', d.proposed?.partner ?? '—',
    outcomes[p.outcome] + (d.change ? '\n' + changes[d.change] : ''), detail || '—']
}

function rows(caption: string, examples: Detail[]): HTMLElement {
  const headers = ['Row & fields', 'Original ID', 'Approved ID', 'Old partner', 'Proposed ID', 'New partner', 'Outcome', 'Evidence & steps']
  const preview = examples.some(d => d.proposed)
  const data = examples.map(evidence)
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
  const next = button('Next', () => move(offset + 50))
  prev.disabled = offset === 0
  next.disabled = offset + 50 >= count
  const close = button('Close rows', () => { node.replaceChildren(); opener?.focus() })
  node.replaceChildren(el('div', 'toolbar', title, opener && close),
    rows(range, slice.rows),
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
  const { current, baseline, proposed } = report
  const counts = proposed ?? current
  const totals = el('div', 'metrics')
  for (const outcome of ['excluded', 'ambiguous', 'leftOnly', 'rightOnly', 'exact', 'cleaned'] as const) {
    const [l, r] = counts[outcome]
    const b = inspect(outcome, dispatch, outcomes[outcome], l + r)
    b.append(el('strong', '', outcome === 'exact' || outcome === 'cleaned' ? pairCount(l) :
      outcome === 'leftOnly' ? l + ' left' : outcome === 'rightOnly' ? r + ' right' : both([l, r])))
    totals.append(b)
  }
  return el('section', 'snapshot', el('div', 'toolbar', el('h2', '', pairCount(pairs(current), 'approved')),
    el('span', 'muted', pairCount(pairs(baseline), 'original') + ' · Approved settings · ' + policyName(report.approved))),
    proposed && el('h3', '', pairCount(pairs(proposed), 'proposed')), totals,
    el('p', 'muted', 'Exact pairs were in the original match. Cleaned pairs need a rule or placeholder change. ' +
      'For IDs with no counterpart, check export dates and filters.'))
}

function finding(s: Summary, index: number, dispatch: Dispatch, draft: boolean): HTMLElement {
  const title = el('summary', '', el('span', 'code', s.code), ' ', labels[s.code],
    s.proposal && !draft && el('span', 'possible', 'Possible · ' + policyName(s.proposal)),
    el('span', 'count', both(s.affected)))
  const panel = el('details', 'finding', title, el('p', '', s.reason + ' ' + s.action),
    el('p', 'muted', 'Distinct original IDs · ' + both(s.distinct) +
      (s.avoided !== undefined ? ' · ' + s.avoided + ' avoided exact pairs' : '')))
  if (s.totals) panel.append(el('p', '', el('strong', '', 'Across all rows with these settings'),
    ' · ' + pairCount(s.totals.recovered[0], 'recovered') + ' · ' + pairCount(s.totals.atRisk[0]) +
    ' at risk · Needs a decision · ' + both(s.totals.unresolved)))
  panel.append(rows('Examples in source order', s.examples), el('div', 'actions',
    inspect(index, dispatch, 'Inspect all affected rows', s.examples.length),
    s.proposal && !draft && button('Preview ' + policyName(s.proposal!), () => dispatch({ kind: 'simulate', policy: s.proposal! }), 'primary'),
    s.code === 'J06' && button('Edit placeholders', () => document.getElementById('tokens')?.focus())))
  return panel
}

function editor(data: Report, dispatch: Dispatch): HTMLElement {
  const policy = data.draft ?? data.approved
  const group = el('fieldset', 'editor', el('legend', '', 'Preview fixes'))
  const tokens = el('textarea')
  tokens.id = 'tokens'
  tokens.rows = 3
  tokens.value = policy.placeholders.join('\n')
  tokens.spellcheck = false
  tokens.autocomplete = 'off'
  const simulate = () => dispatch({ kind: 'simulate', policy: {
    enabled: rules.filter((_, i) => fields[i].checked),
    placeholders: tokens.value.split(/\r?\n/).filter(s => s.length > 0)
  } })
  const fields = rules.map(r => {
    const input = el('input')
    input.type = 'checkbox'
    input.id = r
    input.checked = policy.enabled.includes(r)
    input.onchange = simulate
    group.append(el('label', 'rule', input, labels[r], el('span', 'code', r)))
    return input
  })
  const preview = button('Preview list changes', simulate)
  const notice = el('p', 'warning', 'List edited. Preview list changes to refresh these results.')
  notice.hidden = true
  tokens.oninput = () => {
    const decisions = document.querySelector<HTMLElement>('#decisions')
    if (decisions) decisions.inert = true
    for (const b of document.querySelectorAll<HTMLButtonElement>('#apply, #download, #undo')) b.disabled = true
    const ack = document.querySelector<HTMLInputElement>('#ack')
    if (ack) ack.checked = false
    notice.hidden = false
    preview.className = 'primary'
    document.querySelector('#status')!.textContent = 'List edited. Preview changes to refresh counts and enable approval.'
  }
  const list = el('label', 'control', 'Excluded placeholders', tokens)
  group.append(el('p', 'muted', 'Both sides use this order. Joiners and case can carry meaning.'),
    list, el('span', 'muted', 'One per line. Remove 0 to allow it.'), notice, preview)
  return group
}

function approval(data: Report, dispatch: Dispatch): HTMLElement {
  const totals = data.changes!, risk = totals.atRisk[0], risks = data.risks!
  const ack = el('input')
  ack.id = 'ack'
  ack.type = 'checkbox'
  const apply = button('Apply preview', () => dispatch({ kind: 'apply', preview: data.preview!, acknowledgeLoss: ack.checked }), 'primary')
  apply.id = 'apply'
  apply.disabled = !!risk || !!data.switches
  ack.onchange = () => { apply.disabled = !ack.checked || !!data.switches }
  const filters = el('div', 'metrics changes')
  const order: Change[] = risk ? ['atRisk', 'recovered', 'unresolved', 'kept'] : ['recovered', 'atRisk', 'unresolved', 'kept']
  for (const value of order) {
    const [l, r] = totals[value]
    const b = inspect(value, dispatch, changes[value] + (value === 'unresolved' ? '' : ' · ' + pairCount(l)),
      l + r, value === 'atRisk' && risk ? 'risk' : '')
    b.append(el('strong', '', both([l, r])), el('span', '', meaning[value]))
    filters.append(b)
  }
  return el('section', 'decision', el('h2', '', 'What would change if you apply these settings?'),
    el('p', '', risks.newExclusions + ' newly excluded rows · ' + risks.newRepeats + ' new repeat groups · ' +
      risks.collisions + ' collision groups held for review'),
    data.switches > 0 && el('div', 'warning', 'Partner switches block approval. Revise the rules or source. ',
      inspect('switches', dispatch, 'Inspect ' + data.switches + ' switched rows', data.switches)),
    filters,
    !!risk && !data.switches && el('label', 'warning rule', ack, 'I agree to remove ' + pairCount(risk, 'approved') +
      ' from Matched. The rows stay in the Left and Right sheets.'),
    el('div', 'actions', apply))
}

export function reportView(data: Report, dispatch: Dispatch): HTMLElement {
  const preview = !!data.draft
  const details = el('section', 'rows')
  details.id = 'rows'
  if (data.initial) showSlice(details, data.initial, data, dispatch)
  const download = button('Download XLSX', () => dispatch({ kind: 'export', book: 'audit' }), 'primary')
  download.id = 'download'
  download.disabled = preview
  const undo = button('Undo', () => dispatch({ kind: 'undo' }))
  undo.id = 'undo'
  undo.disabled = preview || !data.canUndo
  const lead = el('div', 'toolbar', heading(preview ? 'Review proposed changes' : 'Match report',
    'The downloaded workbook contains your data. Save it somewhere private.'),
    el('div', 'actions', undo, download))
  const findings = el('section', 'findings', el('h2', '', 'Findings'),
    el('p', 'muted', data.summaries.length ? 'Rows can appear in multiple findings. Do not add the counts or possible gains.'
      : 'No findings for these columns and settings. Review any unmatched rows above.'),
    ...data.summaries.map((s, i) => finding(s, i, dispatch, preview)))
  const body = el('div', 'results', snapshot(data, dispatch), preview && approval(data, dispatch), details, findings)
  body.id = 'decisions'
  return el('div', '', lead, el('div', 'report-grid', el('aside', 'panel', editor(data, dispatch),
    button(preview ? 'Discard draft' : 'Restore approved list', () => dispatch({ kind: 'discard' }), 'plain')), body))
}
