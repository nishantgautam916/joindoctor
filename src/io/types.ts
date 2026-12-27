import type { Row } from '../engine/model'

export type Format = 'csv' | 'xlsx'
export type Delimiter = ',' | ';' | '\t'
export type TableSelection = { header: number, sheet?: string, delimiter?: Delimiter }
export type Preview = {
  sheets: readonly string[], selection: TableSelection, sample: readonly Row[],
  columns: readonly string[], count: number, warnings: readonly string[]
}
export type ReadError = { code: string, record?: number, column?: number, sheets?: readonly string[] }
export type ReadResult<T> = { ok: true, data: T } | { ok: false, error: ReadError }

export const maxBytes = 12 * 1024 * 1024
export const maxCells = 400000
export const maxRecords = 50001
export const maxColumns = 128

export class InputError extends Error {
  constructor(readonly detail: ReadError) { super(detail.code) }
}

export function checkSize(records: number, width: number): void {
  if (records > maxRecords || width > maxColumns || records * width > maxCells) {
    throw new InputError({ code: 'grid' })
  }
}
