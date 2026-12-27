import { rules } from './model'
import type { Cell, Group, Key, Policy, Projection, RowId, Rule, Step } from './model'

const invisible = /[\u200b-\u200d\u2060\ufeff]/gu
// Eligibility only. Never index a stripped value or merge IDs on this basis.
const nonprinting = /[\p{Default_Ignorable_Code_Point}\p{Cc}]/gu
const exponent = /^([+-]?)([0-9]+(?:\.[0-9]*)?|\.[0-9]+)[Ee]([+-]?)([0-9]+)$/
const edges = (s: string) => s.replace(/^\p{White_Space}+|\p{White_Space}+$/gu, '')
const token = (s: string) => edges(s).toLowerCase()

export function scientific(value: string): string | undefined {
  const match = exponent.exec(edges(value))
  if (!match) return
  const [, sign, mantissa, direction, power] = match
  const digits = mantissa.replace('.', '')
  const shift = Number(power) * (direction === '-' ? -1 : 1)
  const point = mantissa.split('.')[0].length + shift
  const length = Math.max(1, point) + Math.max(0, digits.length - point)
  if (Math.abs(shift) > 256 || length > 256) return 'Expansion exceeds 256 digits or exponent limit'
  const whole = (digits.slice(0, Math.max(0, point)).padEnd(point, '0') || '0').replace(/^0+(?=\d)/, '')
  const fraction = ('0'.repeat(Math.max(0, -point)) + digits.slice(Math.max(0, point))).replace(/0+$/, '')
  return sign + whole + (fraction ? '.' + fraction : '')
}

function transform(key: Key, rule: Rule): Key {
  if (rule === 'J03') return ['text', String(key[1])]
  if (key[0] !== 'text') return key
  const s = key[1]
  switch (rule) {
    case 'J12': return ['text', s.replace(invisible, '')]
    case 'J11': return ['text', s.replace(/[\u00a0\u202f]/gu, ' ')]
    case 'J02': return ['text', s.replace(/^ +| +$/g, '')]
    case 'J09': return ['text', s.toLowerCase()]
    case 'J07': return ['text', /^\d+$/.test(s) ? s.replace(/^0+(?=\d)/, '') : s]
  }
}

function unsafe(cell: Cell): string | undefined {
  if (cell.formula !== undefined) return 'Formula'
  if (cell.kind === 'number') {
    if (typeof cell.value !== 'number' || !Number.isSafeInteger(cell.value) ||
      Math.abs(cell.value) >= 1e15) return 'Unsafe number'
  } else if (cell.kind !== 'text' && cell.kind !== 'blank') return cell.kind
}

function exclusion(key: Key, tokens: ReadonlySet<string>): string | undefined {
  const s = String(key[1])
  const printed = s.replace(nonprinting, '')
  if (!printed.replace(/\p{White_Space}/gu, '')) return 'J05 Missing ID'
  if (tokens.has(token(s)) || (printed !== s && tokens.has(token(printed)))) return 'J06 Placeholder'
  if (key[0] === 'text' && exponent.test(edges(s))) return 'J17 Exponent text'
}

export function projector(policy: Policy): (id: RowId, cell: Cell) => Projection {
  const tokens = new Set(policy.placeholders.map(token).filter(Boolean))
  const enabled = rules.filter(rule => policy.enabled.includes(rule))
  return (id, original) => {
    const steps: Step[] = []
    const reason = unsafe(original)
    if (reason) return { id, original, steps, excluded: reason + ' · supply a values-only text ID' }
    let key: Key = original.kind === 'number' ? ['number', original.value as number]
      : ['text', String(original.value ?? '')]
    let excluded = exclusion(key, tokens)
    for (const rule of enabled) {
      if (excluded) break
      const after = transform(key, rule)
      if (after[1] === key[1]) continue
      steps.push({ rule, before: key, after })
      key = after
      excluded = exclusion(key, tokens)
    }
    return { id, original, key, excluded, steps }
  }
}

export function project(id: RowId, cell: Cell, policy: Policy): Projection {
  return projector(policy)(id, cell)
}

export function group(rows: readonly Projection[]): readonly Group[] {
  type Bucket = { key: Key, left: RowId[], right: RowId[], first: Partial<Record<'left' | 'right', Cell>>, collision: boolean }
  const buckets = new Map<string | number, Bucket>()
  for (const { id, original, key, excluded } of rows) {
    if (!key || excluded) continue
    const side = id[0] === 'L' ? 'left' : 'right'
    let bucket = buckets.get(key[1])
    if (!bucket) {
      bucket = { key, left: [], right: [], first: {}, collision: false }
      buckets.set(key[1], bucket)
    }
    const first = bucket.first[side] ??= original
    if (first.kind !== original.kind || first.value !== original.value) bucket.collision = true
    bucket[side].push(id)
  }
  return Array.from(buckets.values(), ({ key, left, right, collision }) => ({ key, left, right, collision }))
}
