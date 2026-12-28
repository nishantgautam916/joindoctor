import type { MergeFormat } from './engine/merge'

export type Goal = 'audit' | 'totals' | 'lookup' | MergeFormat
export const goals = {
  totals: {
    title: 'Add up values per ID', hint: 'SUMIFS / COUNTIFS · one ID',
    use: 'Total payments for each invoice and see how many rows went into each total.',
    role: 'Choose the file to keep, then the file with one row per transaction.',
    review: 'Review totals by ID'
  },
  lookup: {
    title: 'Bring over columns', hint: 'VLOOKUP / XLOOKUP · optional if_not_found',
    use: 'Add just the fields you need, such as price and region, to each main row.',
    role: 'Choose the file to keep, then the file with the fields you need. Both IDs must occur once. We never pick the first row.',
    review: 'Review added columns'
  },
  audit: {
    title: 'Find unmatched rows', hint: 'Exact match check · like MATCH',
    use: 'See which rows in either file lack a confirmed match and why.',
    role: 'Both files will be checked for rows without a confirmed partner.',
    review: 'Review unmatched rows'
  },
  matched: {
    title: 'Matched rows only', hint: 'Inner join · Power Query Merge',
    use: 'Put confirmed pairs together and list the rest on a separate sheet with reasons.',
    role: 'Only confirmed pairs go together, in main file order. Both files supply the exceptions.',
    review: 'Review matched rows'
  },
  allMain: {
    title: 'Keep every main-file row', hint: 'Left join · VLOOKUP / XLOOKUP',
    use: 'Add all lookup columns and leave blanks where a match is missing or unsafe.',
    role: 'The main file sets the row order. The lookup file adds all its columns.',
    review: 'Review every main row'
  },
  allLookup: {
    title: 'Keep every lookup-file row', hint: 'Right join',
    use: 'Keep lookup order. Fill main fields only for confirmed pairs and explain every blank partner.',
    role: 'Every lookup row stays in lookup file order. Only confirmed partners supply main fields.',
    review: 'Review every lookup row'
  },
  full: {
    title: 'Keep everything from both files', hint: 'Full join',
    use: 'Keep pairs once, then show all unpaired rows with blank partner fields and reasons.',
    role: 'Confirmed pairs in main order, then unpaired main rows in main order, then unpaired lookup rows in lookup order.',
    review: 'Review rows from both files'
  }
} satisfies Record<Goal, { title: string, hint: string, use: string, role: string, review: string }>
export const joins: MergeFormat[] = ['matched', 'allMain', 'allLookup', 'full']
