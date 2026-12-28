import * as XLSX from 'xlsx'
import { checkArchive } from './archive'
import type { Table } from '../engine/model'
import { amount } from '../engine/amount'

const decoder = new TextDecoder('utf-8',{fatal:true})
function attr(tag: string, name: string) {
  const values = [...tag.matchAll(new RegExp('\\s'+name+'\\s*=\\s*(["\\x27])([^"\\x27]*)\\1','g'))]
  return values.length === 1 ? values[0][2] : undefined
}

// Revisit the validated local bytes only on request. Resolve by worksheet name
// and relationship ID. Ambiguous or unsupported metadata supplies no proof.
export async function numericTokens(bytes: ArrayBuffer, sheet: string, column: number) {
  const result = new Map<number,string>()
  let book = '', rels = ''
  await checkArchive(bytes,(name,data) => {
    if (name === 'xl/workbook.xml') book = decoder.decode(data)
    if (name === 'xl/_rels/workbook.xml.rels') rels = decoder.decode(data)
  })
  if (/<!--|<!DOCTYPE|<!\[CDATA\[/.test(book+rels)) return result
  const sheets = book.match(/<sheet\s[^>]*>/g) ?? []
  const matches = sheets.filter(tag => attr(tag,'name')?.replace(/&(lt|gt|quot|apos|amp);/g, (_,k:string) =>
    ({lt:'<',gt:'>',quot:'"',apos:"'",amp:'&'} as Record<string,string>)[k]) === sheet)
  if (matches.length !== 1) return result
  const id = attr(matches[0],'r:id')
  const links = (rels.match(/<Relationship\s[^>]*>/g) ?? []).filter(tag => attr(tag,'Id') === id)
  if (!id || links.length !== 1 || !attr(links[0],'Type')?.endsWith('/worksheet') ||
      attr(links[0],'TargetMode') === 'External') return result
  const target = attr(links[0],'Target')
  if (!target || /[\\#?%&]/.test(target)) return result
  const path = (target.startsWith('/') ? target.slice(1) : 'xl/'+target).toLowerCase().replace(/\/\.\//g,'/')
  const letter = XLSX.utils.encode_col(column)
  await checkArchive(bytes,(name,data) => {
    if (name !== path) return
    const xml = decoder.decode(data)
    if (/<!--|<!DOCTYPE|<!\[CDATA\[/.test(xml)) return
    for (const [,tag,body] of xml.matchAll(/(<c [^>]*?(?<!\/)>)([\s\S]*?)<\/c>/g)) {
      const address = /^([A-Z]+)(\d+)$/.exec(attr(tag,'r') ?? '')
      if (!address || address[1] !== letter || (attr(tag,'t') ?? 'n') !== 'n') continue
      const value = /^\s*<v>\s*([+\-.\deE]+)\s*<\/v>\s*$/.exec(body)
      if (value) result.set(Number(address[2]),value[1])
    }
  })
  return result
}

export async function amountColumn(table: Table, bytes: ArrayBuffer, column: number) {
  const tokens = table.sheet ? await numericTokens(bytes,table.sheet,column) : new Map<number,string>()
  const profile = { number:0, blank:0, invalid:0 }
  for (const row of table.rows) profile[amount(row.cells[column],tokens.get(row.record)).kind]++
  return { column, tokens, profile }
}
