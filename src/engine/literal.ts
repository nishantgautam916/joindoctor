// Quote literal Excel escapes before encoding control characters. A control
// following "_x0041" would otherwise introduce the underscore that completes
// an escape. Keep LF and tab literal for wrapped text, as in the XLSX writer.
export function excelLiteral(value: string): string | undefined {
  if (value.length > 32767 || /\p{Cs}/u.test(value)) return
  const encoded = value.replace(/_(?=x[\da-f]{4}[_\p{Cc}\ufffe\uffff])/giu, '_x005F_')
    .replace(/[\p{Cc}\ufffe\uffff]/gu, c => c === '\n' || c === '\t' ? c :
      '_x' + c.charCodeAt(0).toString(16).padStart(4,'0') + '_')
  return encoded.length <= 32767 ? encoded : undefined
}
