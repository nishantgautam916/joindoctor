import type { Cell, Side, Table, Tables } from '../../src/engine/model'

type Field = Cell | string | number | null
export function cell(v: Field): Cell {
  if (v === null) return { kind: 'blank', value: v }
  if (typeof v === 'object') return v
  return { kind: typeof v === 'string' ? 'text' : 'number', value: v }
}

export function table(side: Side, values: readonly (Field | Field[])[]): Table {
  const rows = values.map((v, i) => ({
    id: `${side}:${i + 2}` as const, record: i + 2, cells: (Array.isArray(v) ? v : [v]).map(cell)
  }))
  return { side, header: 1, names: rows[0]?.cells.map((_, i) => 'Field ' + i) ?? [], rows }
}

export function tables(l: (Field | Field[])[], r: (Field | Field[])[]): Tables {
  return [table('L', l), table('R', r)]
}
