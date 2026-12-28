import { defaults } from './model'
import type { Columns, Pair, Ranking, RowId, Rule, Score, Table, Tables } from './model'
import { projector } from './keys'

type Entry = { count: number, first: RowId }
type Index = { keys: Map<string | number, Entry>, repeats: number, singletons: number }
type Sizes = readonly [number, number]

function index(table: Table, rule?: Rule): Index[] {
  const project = projector(rule ? { ...defaults, enabled: [rule] } : defaults)
  return table.names.map((_, column) => {
    const keys: Index['keys'] = new Map()
    let repeats = 0
    for (const row of table.rows) {
      const { key, excluded } = project(row.id, row.cells[column])
      if (!key || excluded) continue
      const entry = keys.get(key[1])
      if (entry) {
        repeats += entry.count === 1 ? 2 : 1
        entry.count++
      } else keys.set(key[1], { count: 1, first: row.id })
    }
    let singletons = 0
    for (const entry of keys.values()) if (entry.count === 1) singletons++
    return { keys, repeats, singletons }
  })
}

function intersect(left: Index, right: Index, columns: Columns, probe?: Rule): Score {
  let shared = 0, unique = 0
  const hits: [number, number] = [0, 0]
  const samples: Pair[] = []
  const smaller = left.keys.size <= right.keys.size ? left : right
  for (const key of smaller.keys.keys()) {
    const l = left.keys.get(key), r = right.keys.get(key)
    if (!l || !r) continue
    shared++
    hits[0] += l.count
    hits[1] += r.count
    if (l.count === 1 && r.count === 1) {
      unique++
      const record = Number(l.first.slice(2))
      if (samples.length < 5 || Number(samples[4][0].slice(2)) > record) {
        samples.push([l.first, r.first])
        samples.sort((a, b) => Number(a[0].slice(2)) - Number(b[0].slice(2)))
        if (samples.length > 5) samples.pop()
      }
    }
  }
  return { columns, singletons: [left.singletons, right.singletons], shared, unique, hits, repeated: left.repeats + right.repeats, samples, probe, tiedCount: 1 }
}

export function compareScores(a: Score, b: Score, sizes: Sizes): number {
  const minimum = (s: Score) => Math.min(s.hits[0] * sizes[1], s.hits[1] * sizes[0])
  return b.unique - a.unique || minimum(b) - minimum(a) || a.repeated - b.repeated
}

function rank(items: Score[], sizes: Sizes): Score[] {
  items.sort((a, b) => compareScores(a, b, sizes) ||
    a.columns[0] - b.columns[0] || a.columns[1] - b.columns[1])
  for (let start = 0; start < items.length;) {
    let end = start + 1
    while (end < items.length && compareScores(items[start], items[end], sizes) === 0) end++
    for (let i = start; i < end; ++i) items[i].tiedCount = end - start
    start = end
  }
  return items
}

export function suggest(tables: Tables): Ranking {
  const sizes: Sizes = [tables[0].rows.length, tables[1].rows.length]
  if (!sizes[0] || !sizes[1]) throw new Error('Empty table')
  const best = new Map<number, Score>()
  function pass(rule?: Rule) {
    const left = index(tables[0], rule), right = index(tables[1], rule)
    left.forEach((l, i) => right.forEach((r, j) => {
      const score = intersect(l, r, [i, j], rule)
      if (!score.shared || (rule && !score.unique)) return
      const id = i * right.length + j
      const previous = best.get(id)
      if (!previous || compareScores(score, previous, sizes) < 0) best.set(id, score)
    }))
  }
  pass()
  const candidates = rank([...best.values()], sizes)
  if (candidates.length) return { exact: candidates.slice(0, 3), candidates, tentative: [] }
  for (const rule of ['J02', 'J09', 'J03', 'J07'] as const) pass(rule)
  return { exact: [], candidates, tentative: rank([...best.values()], sizes).slice(0, 3) }
}

export function warning(ranking: Ranking, columns: Columns): { alternative?: Score } | undefined {
  const scores = ranking.candidates ?? ranking.exact
  const chosen = scores.find(s => s.columns.every((c, i) => c === columns[i]))
  if (!chosen) return { alternative: scores[0] }
  const alternative = scores.find(s => s.unique > chosen.unique &&
    s.hits[0] >= chosen.hits[0] && s.hits[1] >= chosen.hits[1])
  if (alternative) return { alternative }
}
