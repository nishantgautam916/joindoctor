import * as XLSX from 'xlsx'
import type { Run } from '../../src/engine/report'
import type { Download } from '../../src/protocol'
import { workbook as write } from '../../src/io/export'

export const sources = [{ name: 'main.csv' }, { name: 'lookup.csv' }] as const
export function workbook(run: Run, download: Download = { book: 'audit' }) {
  return write(run, sources, download)
}

export const rowsOf = (sheet: XLSX.WorkSheet) =>
  XLSX.utils.sheet_to_json<(string | number)[]>(sheet, { header: 1, defval: '' })

export const measure = (sheet: XLSX.WorkSheet, label: string) => {
  const found = rowsOf(sheet).filter(r => r[0] === label).at(-1)
  if (!found) throw new Error('Missing summary measure')
  return found.slice(1)
}

export function ledgers(sheets: XLSX.WorkBook['Sheets']) {
  return { main: sheets['Main · main.csv'], lookup: sheets['Lookup · lookup.csv'] }
}
