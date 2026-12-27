import * as XLSX from 'xlsx'
import { labels } from '../engine/detectors'
import { assertAccounted, requireValid } from '../engine/match'
import type { Cell, Key, Policy, Projection, RowId, Table } from '../engine/model'
import { outcomes, visitFindings } from '../engine/report'
import type { Run } from '../engine/report'
import { InputError } from './types'

export type Audit = Run
type Field = string | number
type Grid = Field[][]

function literal(cell: Cell): string {
  if (cell.formula !== undefined) return '=' + cell.formula
  if (cell.kind === 'error' && cell.display) return cell.display
  return String(cell.value ?? '')
}

function keyText(key?: Key): string {
  return key ? key[0] + ' ' + JSON.stringify(key[1]) : ''
}

function trace(p: Projection): string {
  return p.steps.map(s => s.rule + ' ' + keyText(s.before) + ' → ' + keyText(s.after)).join('\n')
}

function headings(table: Table): string[] {
  return table.names.map((name, i) => table.side + (i + 1) + ' · ' + name)
}

function policyText(policy: Policy): string {
  return 'Rules ' + (policy.enabled.join(', ') || 'none') + ' · placeholders ' + JSON.stringify(policy.placeholders)
}

function summary({ tables, columns, approved, baseline }: Audit): Grid {
  const b = outcomes(baseline), a = outcomes(approved)
  const rows: Grid = [['JoinDoctor', 'Left', 'Right'],
    ['Source', ...tables.map(t => t.sheet ?? ('CSV ' + JSON.stringify(t.delimiter ?? ',')))],
    ['Header record', ...tables.map(t => t.header)],
    ['Confirmed ID', ...tables.map((t, i) => headings(t)[columns[i]])],
    ['Input rows', ...tables.map(t => t.rows.length)],
    ['Baseline policy', policyText(baseline.policy)], ['Approved policy', policyText(approved.policy)],
    ['Baseline pairs', baseline.pairs.length], ['Approved pairs', approved.pairs.length],
    ['Outcome', 'Baseline left', 'Baseline right', 'Approved left', 'Approved right']]
  for (const outcome of Object.keys(a) as (keyof typeof a)[]) rows.push([outcome, ...b[outcome], ...a[outcome]])
  const sum = (counts: typeof a, i: number) => Object.values(counts).reduce((n, pair) => n + pair[i], 0)
  rows.push(['Accounted rows', sum(b, 0), sum(b, 1), sum(a, 0), sum(a, 1)])
  return rows
}

function evidence(audit: Audit, notes: Map<RowId, string>): Grid {
  const grid: Grid = [['Finding', 'Status', 'Reason', 'Suggested action', 'Left rows', 'Right rows',
    'Left distinct', 'Right distinct', 'Avoided exact pairs', 'Rules and exclusions', 'Recovered pairs across all rows',
    'At-risk pairs across all rows', 'Affected references (continued in separate rows)']]
  visitFindings(audit, ({ finding, proposal, totals }) => {
    const { code, rows, reason, action, affected, distinct, avoided } = finding
    if (!proposal) for (const [id, note] of finding.notes) {
      if (note) notes.set(id, [notes.get(id), code + ' ' + note].filter(Boolean).join('\n'))
    }
    for (let i = 0; i < rows.length; i += 2000) {
      grid.push([code + ' ' + labels[code], proposal ? 'Possible only' : 'Approved settings',
        reason, action, ...affected, ...distinct, avoided ?? '', policyText(proposal ?? audit.approved.policy),
        totals?.recovered[0] ?? '', totals?.atRisk[0] ?? '', rows.slice(i, i + 2000).join(', ')])
    }
  })
  return grid
}

function output(grids: Record<string, Grid>): Uint8Array {
  let fields = 0, characters = 0
  for (const grid of Object.values(grids)) {
    if (grid.length > 1048576) throw new InputError({ code: 'output' })
    for (const row of grid) {
      fields += row.length
      if (row.length > 16384 || fields > 2400000) throw new InputError({ code: 'output' })
      for (const field of row) if (typeof field === 'string') {
        characters += field.length
        if (field.length > 32767 || characters > 32000000) throw new InputError({ code: 'output' })
      }
    }
  }
  const book = XLSX.utils.book_new()
  for (const [name, grid] of Object.entries(grids)) {
    // XLSX escapes use _xHHHH_. Quote the underscore and use shared strings
    // to prevent a second XML decode of literal IDs and entity-like content.
    for (const row of grid) for (let i = 0; i < row.length; i++) {
      const field = row[i]
      if (typeof field !== 'string' || !field.includes('_')) continue
      const encoded = field.replace(/_(?=x[\da-f]{4}_)/gi, '_x005F_')
      if (encoded.length > 32767) throw new InputError({ code: 'output' })
      row[i] = encoded
    }
    const sheet = XLSX.utils.aoa_to_sheet(grid, { dense: true })
    XLSX.utils.book_append_sheet(book, sheet, name)
  }
  return new Uint8Array(XLSX.write(book, { bookType: 'xlsx', type: 'array', compression: true, bookSST: true }))
}

export function workbook(audit: Audit): Uint8Array {
  const { tables, approved, baseline } = audit
  assertAccounted(tables, baseline)
  assertAccounted(tables, approved)
  const notes = new Map<RowId, string>()
  const findings = evidence(audit, notes)
  const index = new Map(approved.rows.map(r => [r.projection.id, r]))
  const originals = new Map(tables.flatMap(t => t.rows.map(r => [r.id, r.cells.map(literal)] as const)))
  const matched: Grid = [['Left reference', 'Right reference', 'Outcome', ...tables.flatMap(headings)]]
  for (const [left, right] of approved.pairs) {
    matched.push([left, right, index.get(left)!.outcome, ...originals.get(left)!, ...originals.get(right)!])
  }
  const sources = tables.map(table => {
    const rows: Grid = [['Reference', 'Original type', 'Original key', 'Stored value', 'Display', 'Format',
      'Approved key', 'Trace', 'Outcome', 'Partner', 'Reason', 'Evidence', ...headings(table)]]
    for (const row of table.rows) {
      const { projection: p, outcome, partner } = index.get(row.id)!
      const c = p.original
      const reason = p.excluded ?? (outcome === 'ambiguous' ? 'Repeated ID or collision'
        : partner ? '' : 'No eligible opposite ID')
      rows.push([row.id, c.kind, literal(c), String(c.value ?? ''), c.display ?? '', c.format ?? '',
        p.excluded ? '' : keyText(p.key), trace(p), outcome, partner ?? '', reason, notes.get(row.id) ?? '',
        ...originals.get(row.id)!])
    }
    requireValid(rows.length === table.rows.length + 1)
    return rows
  })
  requireValid(matched.length === approved.pairs.length + 1)
  return output({ Summary: summary(audit), Matched: matched, Left: sources[0], Right: sources[1], Findings: findings })
}
