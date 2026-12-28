import { cellText } from './model'
import { requireValid } from './match'
import type { Entry, MergeRow, Projection } from './merge'

export type Selection = { fields: number[], missing: string }

export function selection(value: Selection | undefined, width: number): Selection | undefined {
  if (!value || !Array.isArray(value.fields) || !value.fields.length || value.fields.length > width ||
      new Set(value.fields).size !== value.fields.length ||
      !Array.from(value.fields).every(c => Number.isInteger(c) && c >= 0 && c < width) ||
      typeof value.missing !== 'string' || /[\r\n\u0085\u2028\u2029]/u.test(value.missing) ||
      value.missing.length > 32767 || value.missing.replace(/_(?=x[\da-f]{4}_)/gi, '_x005F_').length > 32767) return
  return { fields: [...value.fields].sort((a,b) => a-b), missing: value.missing }
}

export function lookupStatus({main,lookup}: MergeRow, options: Selection) {
  requireValid(main && main.result.partner === lookup?.row.id)
  return lookup ? 'paired' : main.exception?.reason !== 'miss' ? 'blocked' : options.missing ? 'withText' : 'withoutText'
}

export function lookupCounts(output: Projection, options: Selection) {
  const counts = { paired:0, blocked:0, withText:0, withoutText:0 }
  requireValid(output.merged.length === output.ledgers[0].length)
  for (const [i, row] of output.merged.entries()) {
    const status = lookupStatus(row,options)
    const main = output.ledgers[0][i]
    requireValid(main === row.main && (main.result.partner ? status === 'paired'
      : main.result.outcome === 'leftOnly' ? status === (options.missing ? 'withText' : 'withoutText') : status === 'blocked'))
    counts[status]++
  }
  return counts
}

export function lookupValues(options: Selection, entry?: Entry, fallback = false) {
  return options.fields.map(c => entry ? cellText(entry.row.cells[c]) : fallback ? options.missing : '')
}
