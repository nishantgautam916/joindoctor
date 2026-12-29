import type { Cell } from './model'

export type Amount = { kind: 'blank' } | { kind: 'invalid', reason: string } |
  { kind: 'number', value: bigint, decimal: string }

const million = 1000000n
const invalid = (reason: string): Amount => ({kind:'invalid',reason})

export function decimal(value: bigint) {
  const magnitude = value < 0n ? -value : value
  const fraction = String(magnitude % million).padStart(6,'0').replace(/0+$/, '')
  return (value < 0n ? '-' : '') + String(magnitude / million) + (fraction ? '.' + fraction : '')
}

// Reduce insignificant digits before any BigInt conversion or exponent expansion.
function units(token: string, numeric: boolean): bigint | undefined {
  if (numeric && token.length > 1024) return
  const parsed = (numeric ? /^([+-]?)(\d+(?:\.\d*)?|\.\d+)(?:[eE]([+-]?\d+))?$/ :
    /^([+-]?)(\d+(?:\.\d+)?)$/).exec(token)
  if (!parsed) return
  const [, sign, mantissa, power = '0'] = parsed
  const exponent = Number(power)
  if (Math.abs(exponent) > 1024) return
  const digits = mantissa.replace('.', '').replace(/^0+/, '')
  if (!digits) return 0n
  let end = digits.length
  while (digits[end-1] === '0') end--
  const scale = (mantissa.split('.')[1]?.length ?? 0) - exponent - (digits.length-end)
  if (scale > 6 || end + Math.max(0,-scale) > 15) return
  return (sign === '-' ? -1n : 1n) * BigInt(digits.slice(0,end)) * 10n ** BigInt(6-scale)
}

export function checkedTotal(value: bigint): number | undefined {
  const token = decimal(value)
  const number = Number(token)
  if (units(token,false) === value && units(String(number),true) === value) return number
}

// Validate the complete token before removing a single separator. Never infer locale from a display.
function formattedDecimal(text: string) {
  const parts = /^([+-]?)(?:(?:₹|Rs\.|\$) ?)?(\d[\d,]*)(\.\d+)?$/.exec(text)
  if (!parts) return
  const [,sign,integer,fraction = ''] = parts
  if (integer.includes(',') && !/^[1-9]\d{0,2}(?:,\d{3})+$/.test(integer) &&
    !/^[1-9]\d?(?:,\d{2})+,\d{3}$/.test(integer)) return
  return sign + integer.replaceAll(',','') + fraction
}

export function amount(cell: Cell, token?: string, formatted = false): Amount {
  if (cell.formula !== undefined) return invalid('Formula amount')
  if (cell.kind === 'blank') return {kind:'blank'}
  let value: bigint | undefined
  if (cell.kind === 'text') {
    const source = String(cell.value ?? '')
    let start = 0, end = source.length
    while (start < end && /\p{White_Space}/u.test(source[start])) start++
    while (end > start && /\p{White_Space}/u.test(source[end-1])) end--
    const text = source.slice(start,end)
    if (!text) return {kind:'blank'}
    const normalized = formatted ? formattedDecimal(text) : text
    if (!normalized || !/^[+-]?\d+(?:\.\d+)?$/.test(normalized)) return invalid(formatted
      ? 'Unsupported number format. Use a decimal point and complete Western or Indian comma groups.'
      : 'Expected plain decimal text. Preview Read formatted numbers for grouped or currency amounts.')
    value = units(normalized,false)
  } else if (cell.kind === 'number') {
    if (typeof cell.value !== 'number' || !Number.isFinite(cell.value)) return invalid('Invalid number')
    value = token === undefined ? undefined : units(token,true)
    if (value === undefined || units(String(cell.value),true) !== value) return invalid('Unverified numeric precision')
  } else return invalid('Unsupported amount type · ' + cell.kind)
  if (value === undefined) return invalid('Amount outside supported precision')
  return {kind:'number',value,decimal:decimal(value)}
}
