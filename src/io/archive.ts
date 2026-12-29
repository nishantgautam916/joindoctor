import { InputError, maxCells } from './types'

const expandedLimit = 40 * 1024 * 1024
const decoder = new TextDecoder('utf-8', { fatal: true })

function ensure(valid: unknown, code = 'archive'): asserts valid {
  if (!valid) throw new InputError({ code })
}

async function inflate(compressed: Uint8Array<ArrayBuffer>, method: number, size: number) {
  if (method === 0) {
    ensure(compressed.length === size)
    return compressed
  }
  ensure(method === 8 && typeof DecompressionStream !== 'undefined', 'expansion')
  const reader = new Blob([compressed]).stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader()
  const result = new Uint8Array(size)
  let offset = 0
  try {
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      ensure(offset + value.length <= size, 'expansion')
      result.set(value, offset)
      offset += value.length
    }
  } finally { await reader.cancel() }
  ensure(offset === size)
  return result
}

const crcTable = Uint32Array.from({ length: 256 }, (_, i) => {
  let n = i
  for (let j = 0; j < 8; j++) n = (n >>> 1) ^ ((n & 1) ? 0xedb88320 : 0)
  return n
})

function checksum(bytes: Uint8Array): number {
  let n = -1
  for (const byte of bytes) n = (n >>> 8) ^ crcTable[(n ^ byte) & 255]
  return (~n) >>> 0
}

// A safe JS integer can still be the rounded result of a fractional XML value.
// Check the decimal point against the last nonzero digit before conversion.
function verifyNumber(value: string): void {
  const match = /^[+-]?(\d+(?:\.\d*)?|\.\d+)(?:[eE]([+-]?\d+))?$/.exec(value)
  ensure(match && Number.isFinite(Number(value)), 'fidelity')
  if (!Number.isInteger(Number(value))) return
  const [, mantissa, power = '0'] = match
  const digits = mantissa.replace('.', '')
  const point = mantissa.split('.')[0].length + Number(power)
  let end = digits.length
  while (end && digits[end - 1] === '0') end--
  ensure(!end || end <= point, 'fidelity')
}

type BookChecks = { cells: number, highestIndex: number, highestStyle: number, stringCount?: number }

function verifyScalar(tag: string, body: string, checks: BookChecks): void {
  const type = /\st\s*=\s*["']([^"']*)["']/.exec(tag)?.[1] ?? 'n'
  // The str path unescapes once before UTF-8 decoding and once after it.
  // Even an escaped underscore can introduce a second Excel escape.
  if (type === 'str') {
    ensure(!/&#|&amp;(?:amp|lt|gt|quot|apos|#\w+);|_x[\da-f]{4}_/i.test(body), 'fidelity')
  }
  // ISO cells can lose their date type. Multi-cell and empty formula
  // elements can yield a plain numeric cache without f or F in SheetJS.
  ensure(type !== 'd', 'fidelity')
  if (/<(?:\w+:)?f[\s/>]/.test(body)) {
    ensure(/<f(?:\s[^<>]*)?>[^<]+<\/f>/.test(body) &&
      !/<f\s[^>]*\b(?:t|ref)\s*=/.test(body), 'fidelity')
  }
  // The reader takes the first value and parseFloat accepts a prefix. Require
  // one complete scalar whenever a value element is present, including caches.
  const starts = /<(?:\w+:)?v(?=[\s/>])/g
  let value: string | undefined
  if (starts.test(body)) {
    const scalar = /<((?:\w+:)?v)(?:\s[^<>]*?)?(?:\/>|>([^<]*)<\/\1>)/.exec(body)
    ensure(scalar && !starts.test(body), 'fidelity')
    value = scalar[2]?.trim()
  }
  if (type === 'n' && value) verifyNumber(value)
  if (type === 's' && value !== undefined) {
    ensure(/^\d+$/.test(value), 'fidelity')
    checks.highestIndex = Math.max(checks.highestIndex, Number(value))
  }
}

function verifyText(xml: string): void {
  // SheetJS uses fromCharCode for numeric XML references, losing high bits.
  for (const [, hex, decimal] of xml.matchAll(/&#(?:x([\da-f]+)|(\d+));/gi)) {
    const point = hex ? parseInt(hex, 16) : Number(decimal)
    ensure(point <= 0xffff && !(point >= 0xd800 && point <= 0xdfff), 'fidelity')
  }
  // SheetJS scans tags as text. A comment can supply a phantom cell or
  // split a number. Whitespace before a closing '>' can hide a real value.
  ensure(!/<!|<\?(?!xml\s)|<\/[^<>\s]+\s+>/.test(xml), 'fidelity')
  // Rich runs are concatenated before unescaping. An escape split across
  // distinct text nodes must not be interpreted as one encoded character.
  if (/<(?:\w+:)?r[\s>]/.test(xml)) {
    for (const [item] of xml.matchAll(/<(?:\w+:)?(si|is)(?:\s[^>]*)?>[\s\S]*?<\/(?:\w+:)?\1>/g)) {
      if (!/<(?:\w+:)?r[\s>]/.test(item)) continue
      const joined = item.replace(/<[^>]*>/g, '')
      ensure(!/_x[\da-f]{4}_|&#/i.test(joined), 'fidelity')
    }
  }
  // SheetJS folds decoded CRLF into LF, losing a distinction between IDs.
  ensure(!/(?:_x000d_|&#(?:0*13|x0*d);)(?:\n|_x000a_|&#(?:0*10|x0*a);)/i.test(xml), 'linebreak')
  ensure(!/<(?:\w+:)?[tv](?:\s[^>]*)?>[^<]*\r/.test(xml), 'linebreak')
}

// SheetJS stores cells by address. Check coordinates before overwrites or
// skipped cells can make a repeated ID appear unique.
function verifyGrid(xml: string, checks: BookChecks): void {
  let row = 0, column = 0, inRow = false, inData = false, found = false
  let open: { tag: string, start: number } | undefined
  for (const match of xml.matchAll(/<\/?(?:\w+:)?(sheetData|row|c)(?:\s[^>]*)?\/?>/g)) {
    const [tag, element] = match
    const closing = tag.startsWith('</')
    const empty = tag.endsWith('/>')
    if (element === 'sheetData') {
      ensure(!inRow && (closing ? inData : !found))
      found = true
      inData = !closing && !empty
      continue
    }
    ensure(inData)
    if (element === 'row') {
      ensure(!open && closing === inRow)
      if (!closing) {
        const next = Number(/\sr=["']([1-9]\d{0,6})["']/.exec(tag)?.[1])
        ensure(next > row && next <= 1048576)
        row = next
        column = 0
      }
      inRow = !closing && !empty
      continue
    }
    ensure(inRow)
    if (closing) {
      ensure(open)
      verifyScalar(open.tag, xml.slice(open.start, match.index), checks)
      open = undefined
      continue
    }
    // SheetJS splits cells on a literal space after c, not arbitrary XML whitespace.
    ensure(!open && /^<(?:\w+:)?c /.test(tag))
    // SheetJS indexes cell formats by the attribute string. A date with
    // s="01" silently uses General instead of the format at index 1.
    ensure(!/\st\s*= *[\t\r\n]/.test(tag), 'fidelity')
    if (/\ss\s*=/.test(tag)) {
      const style = /\ss\s*= *["'](0|[1-9]\d*)["']/.exec(tag)
      ensure(style, 'fidelity')
      checks.highestStyle = Math.max(checks.highestStyle, Number(style[1]))
    }
    if (!empty) open = { tag, start: match.index + tag.length }
    ensure(++checks.cells <= maxCells * 2, 'grid')
    const address = /\sr=["']([A-Z]{1,3})([1-9]\d{0,6})["']/.exec(tag)
    ensure(address && Number(address[2]) === row)
    let next = 0
    for (const letter of address[1]) next = next * 26 + letter.charCodeAt(0) - 64
    ensure(next > column && next <= 16384)
    column = next
  }
  ensure(found && !inData && !inRow && !open)
}

function verifySheet(xml: string, checks: BookChecks): void {
  ensure(/<(?:\w+:)?worksheet[\s>]/.test(xml) && /<\/(?:\w+:)?worksheet\s*>/.test(xml))
  // Column styles and hyperlink ranges can expand during parsing, even on empty sheets.
  for (const col of xml.matchAll(/<(?:\w+:)?col\s[^>]*\bmax=["']([^"']+)/g)) {
    ensure(/^\d+$/.test(col[1]) && Number(col[1]) <= 16384, 'grid')
  }
  for (const link of xml.matchAll(/<(?:\w+:)?hyperlink\s[^>]*\bref=["']([^"']+)/g)) {
    ensure(/^[A-Z]{1,3}\d{1,7}$/.test(link[1]), 'grid')
  }
  verifyGrid(xml, checks)
}

function verifyPart(name: string, data: Uint8Array, checks: BookChecks): void {
  // Workbook relationships can point outside xl/worksheets. Identify the
  // parts by their contents too, without keeping decompressed XML around.
  if (!name.endsWith('.xml') && data[0] !== 60 && data[0] !== 0xef) return
  const xml = decoder.decode(data)
  if ((name.startsWith('xl/worksheets/') && name.endsWith('.xml')) || /<(?:\w+:)?worksheet[\s>]/.test(xml)) {
    verifyText(xml)
    verifySheet(xml, checks)
  } else if (name === 'xl/styles.xml' || /<(?:\w+:)?styleSheet[\s>]/.test(xml)) {
    // A skipped xf shifts every later index. A skipped format can make a
    // date serial appear to be an eligible number or a valid payment.
    ensure(!/<!|<\?(?!xml\s)|<\/[^<>\s]+\s+>|<(?:\w+:)?(?:xf|numFmt)\t/.test(xml), 'fidelity')
    ensure(!/\s(?:numFmtId|formatCode)\s*= *[\t\r\n]/.test(xml), 'fidelity')
    for (const [, id] of xml.matchAll(/\snumFmtId\s*= *["']([^"']*)["']/g)) {
      ensure(/^\d+$/.test(id), 'fidelity')
    }
  } else if (name === 'xl/sharedstrings.xml' || /<(?:\w+:)?sst[\s/>]/.test(xml)) {
    verifyText(xml)
    ensure(checks.stringCount === undefined)
    // Count actual entries in the form understood by the reader. The
    // declared uniqueCount may be stale and ZIP entry order is arbitrary.
    let count = 0, open = false
    for (const [tag] of xml.matchAll(/<\/?(?:\w+:)?(?:si|sstItem)(?=[\s/>])[^>]*>/g)) {
      ensure(open === tag.startsWith('</') && !/[\s]|\/>/.test(tag), 'fidelity')
      if (open) count++
      open = !open
    }
    ensure(!open, 'fidelity')
    checks.stringCount = count
  }
}

// Bound actual expansion, not just central-directory claims. Reject ZIP64,
// encrypted, spanned and ambiguous packages before handing them to SheetJS.
export async function checkArchive(bytes: ArrayBuffer, inspect?: (name: string, data: Uint8Array) => void): Promise<number> {
  const view = new DataView(bytes)
  const u16 = (i: number) => view.getUint16(i, true)
  const u32 = (i: number) => view.getUint32(i, true)
  ensure(bytes.byteLength >= 22 && u32(0) === 0x04034b50)
  let end = bytes.byteLength - 22
  const floor = Math.max(0, end - 65535)
  while (end >= floor && u32(end) !== 0x06054b50) end--
  ensure(end >= floor && u16(end + 20) + end + 22 === bytes.byteLength && !u32(end + 4))
  const count = u16(end + 10), directory = u32(end + 16)
  ensure(count === u16(end + 8) && count <= 512 && directory + u32(end + 12) === end, 'expansion')
  const seen = new Set<string>()
  const checks: BookChecks = { cells: 0, highestIndex: -1, highestStyle: 0 }
  let cursor = directory, total = 0, standard = false
  for (let i = 0; i < count; ++i) {
    ensure(u32(cursor) === 0x02014b50)
    const offset = u32(cursor + 42), flags = u16(cursor + 8), method = u16(cursor + 10)
    const size = u32(cursor + 24), packed = u32(cursor + 20), len = u16(cursor + 28)
    const name = decoder.decode(new Uint8Array(bytes, cursor + 46, len)).toLowerCase()
    ensure(!seen.has(name) && !name.includes('..') && !name.includes('\\') && !name.startsWith('/'))
    ensure(!['meta-inf/manifest.xml', 'objectdata.xml', 'index/document.iwa'].includes(name))
    seen.add(name)
    ensure(!(flags & 1) && !/vbaproject|macrosheets|\.bin$/.test(name), 'protected')
    ensure(u32(offset) === 0x04034b50 && u16(offset + 8) === method && u16(offset + 6) === flags)
    ensure(u16(offset + 26) === len && decoder.decode(new Uint8Array(bytes, offset + 30, len)).toLowerCase() === name)
    ensure((!u32(offset + 22) || u32(offset + 22) === size) && (!u32(offset + 18) || u32(offset + 18) === packed))
    const start = offset + 30 + len + u16(offset + 28)
    total += size
    ensure(start + packed <= directory && total <= expandedLimit, 'expansion')
    // SheetJS logs disagreements with signed trailing descriptors instead
    // of throwing. Verify either form before invoking its ZIP reader.
    if (flags & 8) {
      const tail = start + packed
      const descriptor = tail + (u32(tail) === 0x08074b50 ? 4 : 0)
      ensure(descriptor + 12 <= directory && u32(descriptor) === u32(cursor + 16) &&
        u32(descriptor + 4) === packed && u32(descriptor + 8) === size)
    }
    const data = await inflate(new Uint8Array(bytes, start, packed), method, size)
    ensure(checksum(data) === u32(cursor + 16))
    if (name === '[content_types].xml') {
      const manifest = decoder.decode(data)
      ensure(!/<Override\b[^>]*(?:macroenabled|vbaproject|macrosheet)/i.test(manifest), 'protected')
      standard = manifest.includes('spreadsheetml.sheet.main+xml')
    }
    verifyPart(name, data, checks)
    inspect?.(name, data)
    cursor += 46 + len + u16(cursor + 30) + u16(cursor + 32)
  }
  ensure(cursor === end && standard && seen.has('xl/workbook.xml'))
  ensure(checks.highestIndex < (checks.stringCount ?? 0), 'fidelity')
  return checks.highestStyle
}
