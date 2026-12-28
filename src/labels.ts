import { labels } from './engine/detectors'
import type { Exception, Reason, Slot } from './engine/merge'
import type { Code, Outcome, Policy, RowId, Rule } from './engine/model'

export type SourceInfo = { name: string, sample?: boolean }
export type Sources = readonly [SourceInfo, SourceInfo]
export const roles = ['main file', 'lookup file'] as const
export const slots = [0, 1] as const
export const sideOf = (id: RowId): Slot => id[0] === 'L' ? 0 : 1
export const basename = (name: string) => name.split(/[\\/]/).at(-1) || 'file'

function shorten(name: string, limit: number) {
  if (name.length <= limit) return name
  const left = Math.floor(limit / 2), right = limit - left - 1
  return name.slice(0, left).replace(/[\uD800-\uDBFF]$/, '') + '…' +
    name.slice(-right).replace(/^[\uDC00-\uDFFF]/, '')
}

export function display(name: string) {
  return name.replace(/[\p{Cc}\p{Bidi_Control}]/gu, c => '[U+' + c.charCodeAt(0).toString(16).toUpperCase().padStart(4, '0') + ']')
}

export function fileLabel(source: SourceInfo, slot: Slot, full = false) {
  const raw = basename(source.name)
  const name = display(full ? raw : shorten(raw, 40))
  const isolated = /[\p{Script=Hebrew}\p{Script=Arabic}\u0700-\u08ff\ufb1d-\ufeff]/u.test(name) ? '\u2068' + name + '\u2069' : name
  return isolated + ' (' + roles[slot] + ')'
}

export function tabName(source: SourceInfo, slot: Slot) {
  const prefix = slot ? 'Lookup · ' : 'Main · '
  const clean = basename(source.name).trim().replace(/_(?=x[\da-f]{4}_)/gi, '-')
    .replace(/[^\p{L}\p{M}\p{N} ._-]/gu, '-') || 'file'
  return prefix + shorten(clean, 31 - prefix.length)
}

export const columnName = (name: string, i: number) => (i + 1) + ' · ' + (name.trim() ? name : '(blank)')
export const fieldName = (label: string, name: string, i: number) => label + ' · ' + columnName(name, i)
export const ruleName = (rule: Rule) => labels[rule] + ' (' + rule + ')'
export const changesName = (p: Policy) => p.enabled.map(ruleName).join(' + ') || 'Exact values only'
export const policyText = (p: Policy) => changesName(p) + ' · Excluded placeholders ' + JSON.stringify(p.placeholders)
export const observed = 'Found in the approved result'
export const possible = 'What could change if you apply this fix'
export const matchLabels = { exact: 'Exact match', cleaned: 'Matched after approved changes' }

export function outcomeName(outcome: Outcome, files: readonly string[]) {
  return { ...matchLabels, excluded: 'Excluded', ambiguous: 'Needs review',
    leftOnly: 'No match in ' + files[1], rightOnly: 'No match in ' + files[0] }[outcome]
}

export function findingName(code: Code, files: readonly string[]) {
  if (code === 'J04' || code === 'J10' || code === 'J13') {
    return 'Repeated ID in ' + (code === 'J13' ? files.join(' and ') : files[code === 'J04' ? 1 : 0])
  }
  return labels[code]
}

const copy: Record<Exclude<Reason, 'repeat' | 'both' | 'miss'>, [string, string]> = {
  formula: ['The ID is a formula.', 'Check the result and export the ID as plain text.'],
  error: ['The ID cell contains a spreadsheet error.', 'Correct the error and export the ID as plain text.'],
  date: ['The ID is stored as a date.', 'Check the original ID and export it as text.'],
  boolean: ['The ID is a true or false value.', 'Choose the ID column or supply a text ID.'],
  unsafe: ['The number cannot be used safely as an ID.', 'Get the original digits as text from the source system.'],
  unsupported: ['This type of ID needs review.', 'Export a values-only text ID and try again.'],
  blank: ['The ID is blank or contains only spaces or hidden characters.', 'Supply a real ID in the source file.'],
  placeholder: ['The ID is on the placeholder list.', 'Supply a real ID or review the placeholder list if this value is valid.'],
  exponent: ['The ID is written in scientific notation.', 'Verify the original digits and export them as text.'],
  collision: ['An approved change made different IDs look the same within a file.', 'Review the original IDs and undo the change if the difference matters.']
}

export function explain(exception: Exception, files: readonly string[]): [string, string, string] {
  const affected = exception.affected.map(i => files[i]).join(' and ')
  switch (exception.reason) {
    case 'both': return ['This ID occurs more than once in both ' + affected + '.',
      'Choose a more specific ID or reconcile the repeated records in both files.', affected]
    case 'repeat': return ['This ID occurs more than once in ' + affected + '.',
      'Check the repeated rows in ' + affected + ' and choose an ID that identifies one record.', affected]
    case 'miss': return ['No eligible row in ' + affected + ' matches this ID under the approved settings.',
      'Check the matching columns, export dates and filters, then review possible fixes.', affected]
    default: return [...copy[exception.reason], affected]
  }
}
