# JoinDoctor v1 plan

Stage 2 of 8 · 27 December 2026 · Decisions for the build

Before approving a fix, the analyst must be able to inspect **every row it would recover, every existing pair it could break and every row still needing a decision**. The export must explain the same counts. That is the release test for every feature.

This plan narrows the [stage 1 proposal](01-understand.md). The J numbers and T numbers refer to its taxonomy and acceptance tests. The frequency estimates are hypotheses.

## 1. Scope

Compare two CSV or XLSX tables, in any combination, using one confirmed column on each side. Assume one record per ID on each side. Make a one-page static site for GitHub Pages. Processing starts only after the local code is ready. No backend, sign-in, analytics, remote services or saved sessions.

### Fourteen findings

| ID | Failure and example | What the analyst gets |
| --- | --- | --- |
| J02 | Outer spaces, `A7␠` / `A7` | Preview removal of U+0020 at either end. Preserve internal spaces. |
| J03 | Number vs text, numeric `42` / text `42` | Preview writing eligible XLSX integers as decimal text. Keep text `042` distinct. |
| J04 | Repeated lookup ID, `A` / `A,A` | Mark all rows in the group. Show whether the other right-hand fields agree or conflict. |
| J05 | Missing ID, empty cell or only whitespace and invisible marks | Exclude and ask for a real ID. Two blanks never match. |
| J06 | Placeholder, `MISSING` / `MISSING` | Exclude by default. Show occurrences and avoided pairs. Preview a list edit, including allowing a legitimate `0`. |
| J07 | Leading zeros, `00123` / `123` | Preview stripping zeros from all-ASCII-digit text only. Keep one zero for all-zero input. Check J16 and J06 again. |
| J08 | Suspect column choice, customer ID / order ID | Show zero overlap or a stronger alternative with row samples. Require a choice even for a clear winner. |
| J09 | Case, `ab7` / `AB7` | Preview locale-independent lowercase on text. Keep originals visible for case-sensitive IDs. |
| J10 | Repeated main ID, `A,A` / `A` | Mark the group for a decision about the level of detail. Do not discard transactions. |
| J11 | Nonbreaking spaces, `A[U+00A0]7` / `A␠7` | Preview replacing U+00A0 and U+202F with U+0020. Edge trimming is separate. |
| J12 | Invisible marks, `A[U+200B]7` / `A7` | Show positions and code points. Offer explicit removal of U+200B–U+200D, U+2060 and U+FEFF with a warning about meaningful joiners. |
| J13 | Many-to-many, `A,A` / `A,A,A` | Show six potential pairs, hold all five rows and materialize no cross product. |
| J16 | Cleanup collision, `07,7` / `7` | Show each distinct original ID on the collapsing side and the existing pair at risk. Block the entire group from matching. |
| J17 | Scientific notation, `1.23E+11` / `123000000000` | Distinguish literal text from numeric display formatting. Explain possible equality and request original text if digits are uncertain. |

These cover the reported errors that can create false matches, hide a viable pair or mislead the analyst about the key. J16 applies to **every** proposed change, including type conversion and combinations.

### What waits

- **J01** — Left only and Right only already expose every unpaired eligible singleton. The exports cannot establish that a record is missing upstream. Show available probes and suggest checking dates and filters.
- **J14–J15, J21–J22, J29** — Internal spaces, controls, punctuation, separators and Unicode normalization need more evidence about meaningful distinctions. Add a probe when labelled examples show extra recoveries and its collisions are understood.
- **J18–J20, J23** — Precision heuristics, padding masks, signs, fractional suffixes and locale rules can invent IDs. Preserve long text. Hold unsafe numbers. Defer guessing lost digits or intended formatting.
- **J24–J28** — Keep basic input validation, sheet/header confirmation and unsafe cell exclusions. Diagnosing a broken export, repairing encodings, interpreting formula results or converting date systems is a separate job.
- **J30–J34** — Composite keys, prefix rules, lookalikes, typos and lookup settings need business context or the original lookup. No fuzzy matches, formula evaluation, automatic deduplication, aggregation or first-hit lookup.

## 2. What a simulation promises

### Input identity and eligibility

A row ID is the side and its original one-based source record number within the confirmed table's file or sheet. CSV numbers count logical records including the header. Embedded newlines stay in one record. XLSX numbers are sheet row numbers. Selecting a different table starts a new run.

Count every data record after the chosen header, including repeats and blank IDs. A final CSV line terminator creates no extra row. A genuinely empty record becomes a row of blank cells across the header width. Reject other width mismatches. For XLSX use the rectangle through the last cell containing a value, error or formula. Include internal blank rows and hidden rows, disclose them in preview and ignore trailing formatting alone. Show the included range, preamble skipped and counts before confirmation. Never silently filter or truncate.

Preserve original cell type, value, format and display separately. An original key is a tagged pair of type and value. Compare strings exactly, including spaces, case and leading zeros. CSV fields are always text. XLSX numeric keys must be finite safe integers with at most 15 decimal digits excluding the sign. Use their stored numeric value, ignoring display padding. Never parse text as a floating-point number.

Apply the following exclusions before indexing and after **each** enabled transformation. Exclusions persist through the rest of that run. Recompute from originals for every proposal.

1. Hold formulas even with a cache, errors, dates including date-formatted numbers, booleans and unsupported or unsafe numbers. Give the reason and ask for a values-only text ID. No executing formulas or reconstructing lost digits.
2. For the blank check only, remove Unicode White_Space and the J12 marks. An absent or now empty value is J05.
3. For J06 membership only, strip surrounding Unicode White_Space and lowercase both tokens and values. Use decimal spelling for numbers. Defaults are `missing`, `n/a`, `-`, `0`, `null` and `#n/a`. Ignore empty list entries. Frequency never establishes invalidity. For avoided exact pairs, sum left count × right count per identical typed key at exclusion. Keep spelling variants separate even if they trigger the same token.
4. Hold full exponent text, even on both sides. Recognize an optional sign, decimal mantissa with at least one ASCII digit and at most one dot, `e` or `E`, optional sign and one or more digits, after edge whitespace removal. Shift the decimal point as text for explanation only. Compare the unpadded expansion with the opposite canonical decimal text or stored integer, preserving sign and ignoring fractional trailing zeros. Never match by expansion. Cap absolute exponent and expanded digits at 256 each, otherwise show a warning without expanding. An exponent in a numeric cell's display alone warrants a note. Its stored integer still goes through the safety checks.

### Rules and grouping

A proposal is a complete set of switches plus the placeholder list. Apply to **both** sides in fixed order, independent of click order.

1. Convert eligible numeric keys to unpadded decimal text (J03).
2. Remove the named invisible marks (J12).
3. Replace nonbreaking spaces (J11).
4. Trim ordinary edge spaces (J02).
5. Lowercase with JavaScript `toLowerCase()` (J09). This deliberately leaves `Straße` and `STRASSE` distinct. Full Unicode case folding and locale tailoring wait.
6. Strip leading zeros on digit strings (J07).

All steps after conversion act only on text. Trace before and after values for every step that changed a row. Show spaces, invisible code points and their one-based code point positions without changing the evidence.

Group eligible rows by final typed key. For each group count left `l`, right `r` and distinct original typed keys **separately on each side**. A collapse needs at least two distinct originals on one side. Different originals across the two sides alone are often exactly the intended recovery.

- Report J13 when both counts exceed one, otherwise J04 when `r > 1` or J10 when `l > 1`. This includes repeats without any opposite row. Compare non-key cells by original type and value, including formula text where present. Forecast `l × r` pairs per group using counts.
- Report J16 additionally for a collapse. Mark a proposed repeat as new on a side if its members did not all belong to the same eligible group on that side in A. Never resolve ambiguity by input order.
- Test each single change independently against the approved settings, then the full fixed sequence and the analyst's chosen combination. For a formatting finding, two different keys must become equal in a shared group. Include both sides and trace the steps that changed either key. Record a combined finding under each contributing rule. Show new exclusions and collisions even without a counterpart.
- Each finding gives its ID, reason, next action, distinct affected typed keys and de-duplicated row counts per side. Show up to five examples in source order and a way to inspect all rows. J08 is a column warning with both tables in scope. Link fixable findings to their own simulation totals. Findings can overlap. Never add their counts or predicted gains together.

### Two separate partitions

Keep the immutable exact baseline **B** (default exclusions, no switches), the last approved snapshot **A** (initially B) and the proposed snapshot **P**. Match identity is the ordered pair of original row IDs. Renaming a key while keeping its partner preserves the pair.

**Snapshot outcomes.** In B every eligible 1:1 group is Exact. Assign exactly one outcome per input row in each snapshot, in this order.

| Bucket | Decision |
| --- | --- |
| Excluded | An eligibility check failed. Keep the reason. |
| Ambiguous | Either side repeats or J16 fires. Include every eligible member, even a singleton opposite a duplicate. |
| Exact | The group is 1:1 and the same row pair belongs to B. This includes kept pairs whose spelling changed together. |
| Cleaned | The group is 1:1 and the pair is absent from B, including pairs admitted by a placeholder exception. In P these are hypothetical. |
| Left only / Right only | One eligible row on that side and none opposite. |

For each side `s` the invariant is

`N_s = exact pairs + cleaned pairs + excluded_s + ambiguous_s + only_s`.

Check actual row ID sets as well as counts. The buckets are disjoint and their union equals the input IDs on that side. Every matched row has exactly one reciprocal partner. A pair counts once on each side and once in Matched. Fail closed on any discrepancy.

**Preview of P against A.** Each source row also has one change label. Use the following priority and compare row IDs, never just aggregate counts.

| Change | Exact test |
| --- | --- |
| Kept | Both ends of a pair in A and P with the same partner. |
| At risk | Both ends of each pair in A absent from P. Include exclusions, collisions, loss of a partner and switches to a different partner. |
| Recovered | Both ends of a pair in P for which **neither** row had a partner in A. |
| Unresolved | All remaining rows. These include ongoing exclusions, ambiguous groups, unpaired rows and a previously unpaired row proposed as someone's replacement. |

On each side `N_s = kept_s + atRisk_s + recovered_s + unresolved_s`. An at-risk row ending in Ambiguous appears once in each of the two different views. It is never counted again in Unresolved. Display pair and row units explicitly.

Show all old and proposed partners. If a row would switch partners, block Apply for that proposal and point to the affected rows. The analyst can undo, revise the rules or correct the source. Never count a switch as a recovery. When there are no switches, `pairs(P) = pairs(A) − at-risk pairs + recovered pairs`.

With no switches, any loss requires a separate acknowledgement of the number of pairs moving to review, even if more pairs are recovered. This lets unrelated recoveries through while the affected rows stay excluded, ambiguous or unmatched. Never accept a collision group. Disable Apply on a stale preview or a failed check. Apply promotes precisely the previewed P. Undo restores the preceding A, including its placeholder list. Keep rule history in memory and rebuild from original rows. Changing input or key resets B, A, P and history.

**Example.** Left rows L2 `07`, L3 `7`, L4 `003`, L5 `X`. Right rows R2 `7`, R3 `3`, R4 `X`. Only zero removal is proposed.

| Change | Row IDs | Proposed outcome |
| --- | --- | --- |
| Kept | L5 ↔ R4 | Exact |
| At risk | L3 ↔ R2 | Both ambiguous because L2 also becomes `7` |
| Recovered | L4 ↔ R3 | Cleaned |
| Unresolved | L2 | Ambiguous |

Both snapshots have two pairs. A net change of zero would hide one loss and one gain. P accounts for all four left rows and three right rows. With acknowledgement, only the `X` and `3` groups enter Matched.

## 3. Suggesting the key

Use every data row. Suggestions never change matching rules. Use the same eligibility and grouping functions as diagnosis.

1. Index every column by zero-based position. For each eligible typed key `k` store its count and first row reference. Use defaults and exact values first. Retain total row counts `N_L` and `N_R` including exclusions. Reject an empty table before ranking.
2. For every left/right column pair, intersect the smaller map with the larger. Let `S` be the shared keys. Compute `U` as the number of keys in S with both counts equal to one. Set `H_L` and `H_R` to the sums of each side's counts over S, including duplicates. Coverage on side `s` is `H_s / N_s`. Set `D` to the number of rows whose own key repeats on their side, summed across both columns, including unshared repeats. Count all occurrences, including the first.
3. Rank by descending U, descending minimum of the two coverages, then ascending D. Compare fractions by cross multiplication before display rounding. Equal values on all three metrics are ties. Order ties by left then right column index for display only. Ignore column names. Show up to three candidates with nonempty S. Include shared key count, U, both coverages, D, tie counts including any beyond third place and up to five 1:1 examples ordered by left source row. Allow any column pair manually.
4. If **every** pair has empty S, run four separate passes with only J02, J09, J03 or J07 enabled, in that order. Rebuild maps and exclusions, so collisions cannot count toward U. Retain only candidates with U positive. Keep each column pair's highest-ranked pass, preferring the earlier rule on an exact tie. Rank these by the same metrics and column order. Label the top three tentative with the required probe. With none, ask for manual selection. If overlap exists but all U are zero, report duplicate-only overlap and no unique evidence.
5. J08 fires for a chosen pair with empty exact S or if another exact candidate has strictly higher U and at least as much coverage on **each** side. Show the strongest such alternative. A tie alone is inconclusive. Require explicit confirmation or override in every case. Confirming a tentative pair still starts with B.

For example, `[A,B,B,C]` vs `[A,B,B,D]` has U = 1, both coverages 3/4 and D = 4. It loses to two unique shared keys even at lower coverage. Precompute D per column. Process one pass at a time. For C column pairs, allow time per pass for the input cells, C map intersections (each linear in the smaller map) and an O(C log C) ranking sort. Never enumerate row combinations.

## 4. Architecture and contracts

Use strict TypeScript, Vite, Vitest and native HTML controls. One page, a worker and a small set of explicit states do not justify a UI framework. Use npm with a committed lockfile. Add ESLint and its TypeScript support as development tools for lint and import boundaries. Only two runtime packages are planned.

- [Papa Parse](https://www.papaparse.com/docs) (`papaparse`) handles CSV quoting, embedded line breaks, delimiters and parse errors. Read local decoded strings as arrays with automatic typing and header conversion off. Validate widths ourselves.
- [SheetJS Community Edition](https://docs.sheetjs.com/docs/csf/cell/) (`xlsx`) exposes cell type, value, display, format and formula metadata. Its [writer](https://docs.sheetjs.com/docs/api/write-options/) can also build the audit workbook in memory, so we need no separate writer. Pin a reviewed [official distribution](https://docs.sheetjs.com/docs/getting-started/installation/nodejs/) with integrity in the lockfile at build time. Test numeric fidelity before relying on it.

Bundle everything locally, including worker code, styles, fonts if any and parsers. Configure Vite's base for the Pages project path. Load all required assets before enabling file selection. No runtime CDN, remote fonts, telemetry, service worker, browser database, URL state or console dumps. File names, headers, values, derived data and errors containing input stay out of logs, storage and network traffic. Only a user-requested local download may persist a result.

### Public boundaries

Type sketches only. Paths below are relative to the planned `src/`. Treat inputs and returned records as immutable values. Row IDs compare by value and are unique within a run, for example `L:17`. Compare keys structurally using type and value, never object identity or concatenation with an unescaped delimiter.

```ts
// engine/model.ts
type Side = "L" | "R"
type RowId = string
type Cell = {
  kind: "text" | "number" | "blank" | "date" | "error" | "boolean" | "unsupported"
  value: string | number | boolean | null
  display?: string
  format?: string
  formula?: string
}
type Row = { id: RowId, record: number, cells: readonly Cell[] }
type Table = { side: Side, sheet?: string, header: number, names: readonly string[], rows: readonly Row[] }
type Tables = readonly [Table, Table]
type Columns = readonly [number, number]
type Pair = readonly [RowId, RowId]  // left, right
type Key = readonly ["text", string] | readonly ["number", number]
type Rule = "J03" | "J12" | "J11" | "J02" | "J09" | "J07"
type Code = Rule | "J04" | "J05" | "J06" | "J08" | "J10" | "J13" | "J16" | "J17"
type Policy = { enabled: readonly Rule[], placeholders: readonly string[] }
type Step = { rule: Rule, before: Key, after: Key }
type Projection = { id: RowId, original: Cell, key?: Key, excluded?: string, steps: readonly Step[] }
type Group = { key: Key, left: readonly RowId[], right: readonly RowId[], collision: boolean }
type Outcome = "excluded" | "ambiguous" | "exact" | "cleaned" | "leftOnly" | "rightOnly"
type ResultRow = { projection: Projection, outcome: Outcome, partner?: RowId }
type Snapshot = { policy: Policy, rows: readonly ResultRow[], groups: readonly Group[], pairs: readonly Pair[] }
type Change = "kept" | "atRisk" | "recovered" | "unresolved"
type Impact = { proposed: Snapshot, changes: ReadonlyMap<RowId, Change>, switches: readonly RowId[] }
type Score = { columns: Columns, shared: number, unique: number, hits: readonly [number, number], repeated: number,
               probe?: Rule, samples: readonly Pair[], tiedCount: number }
type Ranking = { exact: readonly Score[], tentative: readonly Score[] }
type Finding = { code: Code, rows: readonly RowId[], reason: string, action: string, probe?: Policy }
type Context = { tables: Tables, columns: Columns, ranking: Ranking, baseline: Snapshot,
                 approved: Snapshot, impact: Impact }
```

```ts
// engine/keys.ts
declare function project(id: RowId, cell: Cell, policy: Policy): Projection
declare function group(rows: readonly Projection[]): readonly Group[]

// engine/suggest.ts
declare function suggest(tables: Tables): Ranking
declare function compareScores(a: Score, b: Score, sizes: readonly [number, number]): number

// engine/match.ts
declare function baseline(tables: Tables, columns: Columns): Snapshot
declare function evaluate(tables: Tables, columns: Columns, base: Snapshot, policy: Policy): Snapshot
declare function assertAccounted(tables: Tables, snapshot: Snapshot): void

// engine/simulate.ts
declare function simulate(tables: Tables, columns: Columns, base: Snapshot,
                          approved: Snapshot, proposal: Policy): Impact
declare function compare(approved: Snapshot, proposed: Snapshot): Impact
declare function assertImpact(approved: Snapshot, impact: Impact): void

// engine/detectors.ts
type Detector = (context: Context) => readonly Finding[]
declare function diagnose(context: Context): readonly Finding[]
```

The engine uses only ordinary data and deterministic functions. No DOM, worker globals, I/O, parser imports, clocks, locale defaults, mutation of arguments or hidden session state. Compile it against ECMAScript types without DOM globals and test under Node. A later CLI supplies the same Tables. The worker owns state and runs independent simulations sequentially, retaining counts and recomputing details on demand. Detectors describe evidence. Only the matcher assigns outcomes.

```ts
// io/read.ts
type Format = "csv" | "xlsx"
type TableSelection = { header: number, sheet?: string, delimiter?: "," | ";" | "\t" }
type Preview = { sheets: readonly string[], selection: TableSelection, sample: readonly Row[],
                 columns: readonly string[], count: number, warnings: readonly string[] }
type ReadError = { code: string, record?: number, column?: number }
type ReadResult<T> = { ok: true, data: T } | { ok: false, error: ReadError }
declare function inspect(bytes: ArrayBuffer, format: Format, side: Side, selection?: TableSelection): ReadResult<Preview>
declare function readTable(bytes: ArrayBuffer, format: Format, side: Side, selection: TableSelection): ReadResult<Table>

// io/export.ts
type Audit = { tables: Tables, columns: Columns, baseline: Snapshot, approved: Snapshot,
               findings: readonly Finding[] }
declare function workbook(audit: Audit): Uint8Array

// worker.ts and ui.ts
type View = "input" | "keys" | "report" | "preview" | "busy" | "error"
type Action = { kind: "open", side: Side, format: Format, bytes: ArrayBuffer }
            | { kind: "select", side: Side, selection: TableSelection }
            | { kind: "confirm", columns: Columns } | { kind: "simulate", policy: Policy }
            | { kind: "apply", acknowledgeLoss: boolean } | { kind: "undo" | "discard" | "export" }
            | { kind: "page", filter: Change | Outcome | Code, offset: number }
type RequestData = { revision: number, action: Action }
type Detail = { row: Row, current: ResultRow, proposed?: ResultRow, change?: Change }
type Summary = { code: Code, reason: string, action: string, affected: readonly [number, number],
                 distinct: readonly [number, number], examples: readonly Detail[], probe?: Policy,
                 changes?: Readonly<Record<Change, readonly [number, number]>> }
type Decision = { approved: Policy, draft?: Policy, canUndo: boolean, switches: number, lostPairs: number }
type Choice = { score: Score, examples: readonly (readonly [Row, Row])[] }
type Page = { view: View, totals: Readonly<Record<string, number>>, details: readonly Detail[],
              summaries?: readonly Summary[], decision?: Decision,
              previews?: readonly Preview[], choices?: readonly Choice[], error?: ReadError }
type Reply = { revision: number, data: Page | Uint8Array }
declare function handle(request: RequestData): Reply
declare function render(root: HTMLElement, page: Page, dispatch: (action: Action) => void): void
declare function download(bytes: Uint8Array): void
```

### From drop to download

1. **UI → worker.** Validate file kinds and size budgets, then transfer buffers to a dedicated worker. Reject legacy XLS, macro-enabled, encrypted and malformed inputs. Check workbook expansion and dimensions before allocating large grids. Fail with a useful limit message if safety cannot be established.
2. **Reader → tables.** Decode strict UTF-8 with optional initial BOM. Offer comma, semicolon or tab. Reject broken quoting and inconsistent data widths with source coordinates. Show the actual selected sheet, header, column positions and included row counts. Disambiguate repeated or blank headings by position. Preserve all source columns. Use fixed, sanitized error messages.
3. **Tables → engine.** Rank keys, confirm the columns, build B and start A at B. Index once per evaluation. Run diagnostics and proposals from originals. Validate snapshot and preview partitions. Page details in blocks of 50. Return summaries and visible rows to the UI, keeping full tables in the worker.
4. **Preview → decision.** Bind requests and loss acknowledgements to the exact revision. Invalidate pending previews and clear acknowledgements on any edit. Ignore stale replies and reject stale approvals in the worker. Keep a history of approved policies for Undo. Cancel or Reset terminates the worker, clears the run, file inputs and rendered values, releases buffers and returns to file selection. Keep worker code available offline for restart.
5. **Approved result → workbook.** Recheck A, recalculate findings for the approved settings and export a fresh XLSX. No draft affects it. Summary shows table choices, policy, baseline vs approved counts and reconciliation. Matched has one row per accepted pair, both references and side-prefixed fields. Left and Right each contain every source row once in source order, original fields, key type, original and approved keys, rule trace, outcome, partner and reason. Findings lists IDs, affected row references, explanations, suggested actions and approval status. Distinguish possible fixes from changes actually made.
6. **Workbook → local file.** Write all input-derived values, including headings, IDs and formula-like content, as literal strings. Copy no live formulas, links or macros. Refuse an over-limit workbook before truncating any field, row or sheet. Create a local Blob on Download, revoke its URL after use and warn that the saved workbook contains the data.

## 5. One page on a laptop

Target a 1280 × 720 viewport at normal zoom. Keep a compact step indicator, current table names and counts, local-processing statement and Reset at the top. Collapse completed sections into editable summaries. Stack the two sides at narrow widths or high zoom. Keep horizontal scrolling inside a labelled table region.

- **Input.** Two labelled file pickers also accept drops. Show progress and Cancel, then side-by-side sheet, delimiter and header controls with a few records. Confirm the included ranges. A failed read focuses an error summary linked to the offending control. Keep the other valid selection.
- **Keys.** Show ranked radio choices, counts, ties, tentative status and example values next to both column selectors. Prompt the analyst to check a known record against another field. Confirming the pair opens the exact report.
- **Report.** Show approved pair totals and counts per side. Start with exclusions, duplicates and misses. Each finding expands to a reason, suggested action and examples. Select a finding or outcome to inspect every affected row by page. Keep a direct way back to the column choice.
- **Preview.** Checkboxes and a placeholder editor change only the draft. Show a pending state while recomputing. Put Recovered, At risk, Unresolved and Kept counts directly above the table, with separate left and right counts. Each is a filter. Show original and proposed values, changed characters, old and proposed partners, duplicate counts and exclusion reasons. Put losses first whenever present. Disable Apply until the latest preview is ready and any loss is acknowledged. Explain blocked switches. Offer Discard draft.
- **Approved.** Show the new totals beside the preserved baseline and offer Undo. Disable download while a draft is pending. Allow export of the baseline without any changes. A failed export keeps the approved report available.

Use native buttons, fieldsets, checkboxes, radio groups and labelled selects. Give tables captions and scoped headers. Provide visible focus, logical Tab order, Enter/Space activation and a keyboard path for every drop and drill-down. On step changes focus the new heading. Return focus to the opener when closing details. Announce settled counts and busy states through a polite live region, with errors announced immediately. Never rely on colour, hover, dragging or a mouse.

## 6. Verification and release criteria

Use synthetic data only, with expected row IDs and pairs written independently of the matcher. A passing count alone cannot detect a wrong partner.

### Unit and contract tests

- For each of the **14** table entries, add a positive, near-miss negative and boundary case in Vitest. Assert the precise code, affected IDs on each side, distinct keys, reason, next action, traces and proposed changes where applicable. T02 now covers this selected set. Reverse the tables and exchange J04/J10 where appropriate.
- Test J02/J11/J12 separately and in combination, including internal ordinary spaces, narrow nonbreaking spaces, meaningful joiners, an initial file BOM and an embedded U+FEFF. Test case-sensitive IDs, non-ASCII case and the limits of lowercasing.
- Test numeric cell vs text vs padded text, 15- and 16-digit numbers, long text, exponent display vs literal, fractional mantissas, malformed tokens and extreme exponents. Include formula caches, errors, booleans and date-formatted cells as exclusion tests.
- Test each placeholder, edits to the list, a frequent legitimate ID, whitespace-only cells and `00` becoming a blocked `0`. Check identical and conflicting duplicates, repeats without a partner, and collisions caused by case, type conversion and combined rules.
- T01 uses ten labelled pairs with distractors and a unique best ID. Require ten correct first choices. Test each tie-break separately, ties across third place, equal header names, one-sided coverage, only duplicates, zero overlap, tentative pass ordering, J08 overrides and the worked ranking example.

### Golden file pairs

Keep small input pairs and human-readable expected results under `tests/fixtures/`. Check the workbook's parsed cells, row order, outcomes and approved policy. ZIP byte order is irrelevant.

| Case | Expected observation |
| --- | --- |
| T03 mixed fixes | `␠ab7[U+00A0]` / `AB7` needs replacement, trim and case. Each alone yields zero. Preview recovers one pair, Apply accepts it and Undo restores zero. |
| T04 placeholders | 200 × 300 `MISSING` gives 500 exclusions, 60,000 avoided pairs and zero accepted. A separate `0` / `0` is recoverable only after a list change. |
| T05 repeats | Two vs three `X` rows give six potential combinations, five ambiguous rows and no accepted pair. |
| T06 losses | `07,7` / `7` puts the original `7` pair at risk and leaves `07` unresolved. The mixed example in section 2 checks a hidden loss at constant pair count. |
| T07 multiple approvals | Left `ab` against right `AB` and `ab␠` pairs with the first under case alone. Replacing case with trim would switch to the second. Expect two at-risk rows, one unresolved, zero recovered and Apply blocked. Also test two approvals, a stale acknowledgement and two undos. Reconcile both partitions at each step. |
| T08 formats | Run CSV/CSV, CSV/XLSX, XLSX/CSV and XLSX/XLSX. Include alternate separators, BOM, quotes, multiline text, empty records, selected sheets, leading zeros, 18-digit text and `=1+1`. Check all five output sheets, literal strings and no formulas or hyperlinks on read-back. Reject invalid UTF-8, broken widths, unsupported files and excess limits explicitly. |

### Properties and whole-page checks

- Run at least 1,000 reproducible small generated cases with a seeded generator in tests. Vary duplicates, nulls, typed keys, punctuation, invisible characters, table lengths and policies. Keep the seed for a failure. Compare small cases to an independent slow enumeration of eligible 1:1 groups.
- Assert both partitions by ID and count, reciprocal links, no reuse, no excluded or ambiguous matches, no accepted collisions, correct pair delta without switches and no fabricated row. Check deterministic reruns, no input mutation, order independence with IDs held fixed, side symmetry, no-op previews and undo. Never include real file data in failure output.
- T09 tests the production build. After assets are ready, block the network, monitor attempted requests and complete both parsing paths, preview, undo, cancellation, restart and export. Require zero requests and no file data in logs, URLs or persistent storage. Reload must start empty. Exercise script-like headers and cells as inert text.
- T10 uses a documented 8 GB laptop and records CPU and Chrome build. Time two 25,000 × 10 CSVs from selection through the report, excluding user think time. Require ≤10 seconds in four of five runs and Cancel within one second. Also measure XLSX expansion, peak memory and export time. Test just below and above the chosen limits.
- Test keyboard-only completion and recovery from errors at laptop size and 200% zoom. T11 uses five analysts with synthetic files. At least four must identify a planted placeholder and duplicate, explain the counts and export correct pairs within five minutes unaided.

**Done for v1** means clean install, lint, strict type check, Vitest and production build pass, T01–T11 meet the revised scope, the Pages build works at the project subpath and review has no open correctness, privacy or accessibility blockers. Record environment, outcomes and any unrun checks in `evidence/`. A deployment or an unrun analyst study cannot establish acceptance. No measurement is claimed in this plan.

## 7. Remaining Codex sessions

One task and one session per stage. Keep fixes and their verification in the session that finds the problem. Use `stage(n): summary` for commits.

| Stage | Deliverable | Model | Effort | Reason |
| --- | --- | --- | --- | --- |
| 3 · Build | Scaffold scripts and lockfile, implement the pure engine and its first contract tests, then connect both readers, the worker, accessible preview and approved XLSX export. | gpt-6.3-astra | xhigh | Preserving identity across combined fixes, exclusions and undo is the hardest design and implementation work. |
| 4 · Test | Implement the fixture and property suites, exercise the built site, record T01–T11 evidence or outstanding trials and fix regressions. | gpt-6.2-sol | high | Broad fixture generation and browser checks benefit from fast iteration against explicit expectations. |
| 5 · Review | Independently trace ranking, loss detection, unsafe cells, privacy, limits and keyboard flow. Record findings by severity, correct blockers and rerun affected checks. | gpt-6.3-astra | xhigh | Silent false matches and data leakage require challenging the assumptions behind passing tests. |
| 6 · Document | Write the README and analyst walkthrough using verified examples, limits, privacy boundaries, export columns and local commands. Reconcile AGENTS.md with reality. | gpt-6-luna | low | This is a short translation of tested behaviour into instructions. |
| 7 · Ship | Build from a clean checkout, publish only `dist/` to GitHub Pages, verify the project path and repeat the offline and download smoke tests. Record the URL and rollback revision. | gpt-6.2-sol | medium | Hosting configuration and production verification need some troubleshooting. |
| 8 · Automate | Add GitHub Actions for clean install, lint, tests and build on pushes and pull requests, then deploy the verified artifact only from main. Exercise a failing check and a successful run. | gpt-6-luna | medium | The workflow encodes commands already proven in stages 4 and 7. |

## 8. Risks and when to change course

| Decision at risk | Evidence that changes it | Response |
| --- | --- | --- |
| One column and one row per ID | At least three of the first ten labelled jobs require site, year or line number to disambiguate legitimate repeats. | Prioritize a second key in a later version. Keep ambiguous groups out of Matched. |
| Exact-first ranking | A status or row-number column wins any unique-best T01 case, or analysts repeatedly pick a plausible wrong key. | Inspect the failed examples, retest scoring and show stronger warnings. Keep manual confirmation. |
| Defaults and approval | Analysts routinely restore `0`, or any analyst approves a loss without understanding which pair disappeared. | Revisit the placeholder defaults or block loss-making proposals until reviewed. Repeat T11. |
| XLSX fidelity and memory | The reader conflates a cached formula, date, long number or displayed value with a safe ID, or expansion cannot be bounded on the test laptop. | Reject affected inputs with a text re-export path. Reconsider the reader within the two-package budget before claiming XLSX support. |
| Full scans and workbook limits | T10 fails or a supported input cannot be exported intact. | Profile stages separately, bound working sets and publish tested file, cell and output limits. Never sample final counts or truncate output. |
| Local-only operation | A production run attempts any request after readiness or persists source data. | Stop release, remove the cause and rerun both formats offline. |
| Value to the analyst | T11 fails or analysts cannot explain the difference between a recovered row and a risky match. | Simplify the preview and retest the same planted cases before expanding the taxonomy. |
