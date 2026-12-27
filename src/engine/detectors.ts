import { rules } from './model'
import type { Code, Context, Finding, Group, Policy, Projection, Row, RowId, Rule, Snapshot } from './model'
import { scientific } from './keys'
import { members } from './match'
import { warning } from './suggest'

export const labels: Readonly<Record<Code, string>> = Object.freeze({
  J02: 'Trim outer spaces', J03: 'Write numbers as text', J04: 'Repeated right ID',
  J05: 'Missing ID', J06: 'Placeholder ID', J07: 'Strip leading zeros',
  J08: 'Check column choice', J09: 'Lowercase text', J10: 'Repeated left ID',
  J11: 'Replace nonbreaking spaces', J12: 'Remove invisible marks',
  J13: 'Many-to-many group', J16: 'Cleanup collision', J17: 'Scientific notation'
})

const advice: Readonly<Record<Code, readonly [string, string]>> = {
  J02: ['Removing outer ordinary spaces helps align different IDs.', 'Check whether edge spaces matter.'],
  J03: ['A stored integer and text can share a decimal spelling.', 'Confirm that the unpadded number identifies the record.'],
  J04: ['The right ID occurs more than once.', 'Check whether the other fields agree. Resolve conflicts at source.'],
  J05: ['Only whitespace, invisible marks or controls remain.', 'Supply a real ID. Blanks cannot pair.'],
  J06: ['The placeholder list also catches IDs with hidden marks or controls.', 'Edit the list only for legitimate IDs and check for repeats.'],
  J07: ['Removing zeros from digit strings helps align IDs.', 'Check fixed widths and review any collisions.'],
  J08: ['There is no exact overlap or other columns give more unique pairs.', 'Check a known record. More matches can still mean the wrong ID.'],
  J09: ['Lowercasing text helps align different IDs.', 'Check that case is insignificant in both systems.'],
  J10: ['The left ID occurs more than once.', 'Check the level of detail and keep legitimate transactions.'],
  J11: ['Replacing nonbreaking spaces helps align IDs.', 'Check for edge spaces that also need trimming.'],
  J12: ['Removing invisible marks helps align IDs.', 'Review each character. Joiners can change meaning.'],
  J13: ['Both sides repeat this ID. Every member stays in review.', 'Choose a more specific ID or reconcile the groups at source.'],
  J16: ['Distinct original IDs on one side collapse into one group.', 'Keep distinguishing characters or correct the source. This group cannot pair.'],
  J17: ['Exponent text is held. Numeric display formatting alone does not change the stored ID.', 'Request original text if digits are uncertain. Expansions are for inspection only.']
}

export function probes(policy: Policy): Policy[] {
  const result = rules.filter(r => !policy.enabled.includes(r))
    .map(rule => ({ ...policy, enabled: rules.filter(r => r === rule || policy.enabled.includes(r)) }))
  if (result.length > 1) result.push({ ...policy, enabled: [...rules] })
  return result
}

function duplicateNote(ids: readonly RowId[], index: Map<RowId, Row>, column: number): string {
  if (ids.length < 2) return ''
  const signature = (id: RowId) => JSON.stringify(index.get(id)!.cells.map((cell, i) =>
    i === column ? null : [cell.kind, cell.value, cell.formula]))
  const first = signature(ids[0])
  return ids[0][0] + ' other fields ' + (ids.every(id => signature(id) === first) ? 'agree' : 'conflict')
}

export function newRepeat(ids: readonly RowId[], previous: ReadonlyMap<RowId, Group>): boolean {
  const first = previous.get(ids[0])
  return ids.length > 1 && (!first || ids.some(id => previous.get(id) !== first))
}

type Add = (code: Code, id: RowId, note?: string) => void

function grouped(context: Context, projected: Map<RowId, Projection>, add: Add): void {
  const { tables, columns, impact, approved } = context
  const inputs = new Map(tables.flatMap(t => t.rows.map(row => [row.id, row] as const)))
  const prior = members(approved.groups)
  for (const g of impact.proposed.groups) {
    const l = g.left.length, r = g.right.length
    const ids = [...g.left, ...g.right]
    if (l > 1 || r > 1) {
      const code = l > 1 ? (r > 1 ? 'J13' : 'J10') : 'J04'
      const note = [l + ' left × ' + r + ' right = ' + l * r + ' potential pairs',
        newRepeat(g.left, prior) && 'new left repeat', newRepeat(g.right, prior) && 'new right repeat',
        duplicateNote(g.left, inputs, columns[0]), duplicateNote(g.right, inputs, columns[1])].filter(Boolean).join(' · ')
      for (const id of ids) {
        add(code, id, note)
        if (g.collision) add('J16', id, note)
      }
    }
    if (!l || !r) continue
    const entries = ids.map(id => projected.get(id)!)
    // Stop attributing steps once every member already has the same key.
    const values = entries.map(p => p.original.value)
    for (const rule of rules) {
      if (values.every(value => value === values[0])) break
      let changed = false
      entries.forEach((p, i) => {
        const step = p.steps.find(s => s.rule === rule)
        if (step) {
          changed = true
          values[i] = step.after[1]
        }
      })
      if (changed) for (const id of ids) add(rule, id)
    }
  }
}

function exclusions(snapshot: Snapshot, add: Add): number {
  const tokens = new Map<string | number, [number, number]>()
  const decimals = [new Set<string>(), new Set<string>()]
  for (const { projection: { id, key, excluded } } of snapshot.rows) {
    const side = id[0] === 'L' ? 0 : 1
    if (key && !excluded) {
      const plain = String(key[1])
      if (/^[+-]?(?:0|[1-9]\d*)(?:\.\d+)?$/.test(plain)) {
        decimals[side].add(plain.includes('.') ? plain.replace(/0+$/, '').replace(/\.$/, '') : plain)
      }
    }
    if (key && excluded?.startsWith('J06')) {
      const counts = tokens.get(key[1]) ?? [0, 0]
      counts[side]++
      tokens.set(key[1], counts)
    }
  }
  for (const { projection: { id, key, original, excluded } } of snapshot.rows) {
    if (excluded?.startsWith('J05')) add('J05', id)
    if (excluded?.startsWith('J06')) add('J06', id)
    if (excluded?.startsWith('J17') && key) {
      const expanded = scientific(String(key[1]))!
      const opposite = decimals[id[0] === 'L' ? 1 : 0]
      add('J17', id, 'Literal · ' + expanded + (opposite.has(expanded) ? ' · possible opposite value' : ''))
    }
    if (original.kind === 'number' && scientific(original.display ?? '')) {
      add('J17', id, 'Numeric display only · stored value ' + original.value)
    }
  }
  let avoided = 0
  for (const [l, r] of tokens.values()) avoided += l * r
  return avoided
}

export type Detector = (context: Context) => readonly Finding[]

export function diagnose(context: Context): readonly Finding[] {
  const { impact: { proposed }, ranking, columns } = context
  const projected = new Map(proposed.rows.map(r => [r.projection.id, r.projection]))
  const findings = new Map<Code, Map<RowId, string>>()
  const add: Add = (code, id, note = '') => {
    let notes = findings.get(code)
    if (!notes) findings.set(code, notes = new Map())
    notes.set(id, note)
  }
  const avoided = exclusions(proposed, add)
  grouped(context, projected, add)
  const check = warning(ranking, columns)
  if (check) {
    const alt = check.alternative
    const note = alt ? 'Compare columns L' + (alt.columns[0] + 1) + ' and R' + (alt.columns[1] + 1) +
      ' · ' + alt.unique + ' unique pairs' + (alt.samples.length ?
        ' · sample rows ' + alt.samples.map(pair => pair.join(' ↔ ')).join(', ') : '') : 'No shared exact IDs'
    for (const id of projected.keys()) add('J08', id, note)
  }
  return Array.from(findings, ([code, notes]) => {
    const affected: [number, number] = [0, 0]
    const distinct = [new Set<string>(), new Set<string>()]
    const rows: RowId[] = []
    for (const [id, p] of projected) {
      if (!notes.has(id)) continue
      rows.push(id)
      const i = id[0] === 'L' ? 0 : 1
      affected[i]++
      distinct[i].add(JSON.stringify([p.original.kind, p.original.value]))
    }
    const [reason, action] = advice[code]
    return { code, rows, notes, affected, distinct: [distinct[0].size, distinct[1].size],
      reason, action, avoided: code === 'J06' ? avoided : undefined,
      probe: rules.includes(code as Rule) ? proposed.policy : undefined }
  })
}
