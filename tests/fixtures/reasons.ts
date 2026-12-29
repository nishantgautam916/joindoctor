// Independent expectations from section 3. Each side's string lists only its
// unpaired rows, in source order. l/r/c refer to the original fixture sides.
const copy: Record<string, [string, string]> = {
  f: ['The ID is a formula.', 'Check the result and export the ID as plain text.'],
  x: ['The ID cell contains a spreadsheet error.', 'Correct the error and export the ID as plain text.'],
  t: ['The ID is stored as a date.', 'Check the original ID and export it as text.'],
  v: ['The ID is a true or false value.', 'Choose the ID column or supply a text ID.'],
  n: ['The number cannot be used safely as an ID.', 'Get the original digits as text from the source system.'],
  u: ['This type of ID needs review.', 'Export a values-only text ID and try again.'],
  b: ['The ID is blank or contains only spaces or hidden characters.', 'Supply a real ID in the source file.'],
  p: ['The ID is on the placeholder list.', 'Supply a real ID or review the placeholder list if this value is valid.'],
  e: ['The ID is written in scientific notation.', 'Verify the original digits and export them as text.'],
  c: ['An approved change made different IDs look the same within a file.', 'Review the original IDs and undo the change if the difference matters.'],
  d: ['This ID occurs more than once in both {file}.', 'Choose a more specific ID or reconcile the repeated records in both files.'],
  l: ['This ID occurs more than once in {file}.', 'Check the repeated rows in {file} and choose an ID that identifies one record.'],
  m: ['No eligible row in {file} matches this ID under the approved settings.', 'Check the matching columns, export dates and filters, then review possible fixes.']
}

export const files = ['main.csv (main file)', 'lookup.csv (lookup file)']
export function reason(code: string, slot: number, reverse: boolean) {
  const affected = code === 'd' || code === 'C' ? files.join(' and ')
    : code === 'm' ? files[1 - slot]
    : 'lrc'.includes(code) ? files[Number((code === 'r') !== reverse)]
    : files[slot]
  const [why, action] = copy[code === 'r' ? 'l' : code.toLowerCase()]
  return [why.replace('{file}', affected), action.replace('{file}', affected), affected]
}
