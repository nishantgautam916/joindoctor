1. **The research is complete.** The workspace approval service blocked saving `docs/01-understand.md`, so the document is included below.
2. [CSVJoin](https://www.brainai.store/csvjoin/) surprisingly already implements much of the original idea, including automatic key suggestions.
3. [JoinReady](https://joinready.pages.dev/) directly targets broken Excel lookups and hidden key differences.
4. JoinDoctor should differentiate itself through explanations, evidence and safe corrections.
5. I identified 34 distinct failure types, including several beyond your original list.
6. Placeholder IDs can create thousands of false matches while appearing perfectly valid.
7. Removing leading zeros can silently merge genuinely different identifiers.
8. Excel's scientific notation can be harmless formatting or evidence of irreversible precision loss.
9. Version 1 should prioritize exact matching, reversible cleanup and complete row accounting.
10. The proposed specification includes 11 measurable acceptance tests. No application code was written.

---

<details>
<summary><strong>docs/01-understand.md — Complete research document</strong></summary>

# JoinDoctor — Why did these records fail to match?

## 1. Problem and users

Several times a month, a business analyst spends about an hour tracking down discrepancies between two exports.

A missing lookup gives little evidence about the cause. A successful lookup can be worse.

If two payments and three invoice rows all have ID `MISSING`, a merge produces six plausible pairs. A first-match lookup quietly assigns both payments to the first invoice.

The analyst needs to pick the right ID, explain exceptions and leave with a result whose row counts they can defend.

### Personas

- A business analyst compares ERP orders with app orders and needs to separate missing orders from IDs changed during export.
- A finance analyst reconciles payments to invoices and needs to catch repeated invoice numbers before adding up receipts.
- An inventory planner joins a supplier catalogue to stock records and needs to keep distinct SKUs such as `07` and `7` separate.

## 2. Existing alternatives

Public descriptions checked on 27 December 2026. These are documented capabilities, without hands-on testing or independent privacy verification.

| Alternative | What it already does | Where the analyst still has work |
|---|---|---|
| Excel [XLOOKUP](https://support.microsoft.com/en-us/excel/functions/xlookup-function) and [VLOOKUP](https://support.microsoft.com/en-gb/excel/functions/vlookup-function) | XLOOKUP defaults to exact matching and returns the first hit. VLOOKUP allows exact or approximate search. | A returned value gives no count of competing rows. The analyst must investigate [type differences and spaces](https://support.microsoft.com/en-us/excel/how-to-correct-a-n-a-error). |
| [Power Query](https://learn.microsoft.com/en-us/power-query/merge-queries-overview) | Merges on one or several columns. Anti joins isolate records with no partner. Fuzzy matching works on text. | The analyst chooses columns, aligns types and builds checks to explain misses. A strong option for recurring jobs with known rules. |
| [CSVJoin](https://www.brainai.store/csvjoin/) | Locally suggests keys for CSV and Excel, lists pairs found through cleanup, handles repeats and exports results. | Its example automatically ignores leading zeros. The page does not describe blocking changes that collapse distinct IDs or isolating placeholder matches. |
| [JoinReady](https://joinready.pages.dev/) | Its [author describes](https://www.reddit.com/user/sheetguard/comments/1ytco1f/small_browser_tools_i_built_for_csv_cleanup_and/) local checks for nonbreaking spaces, text versus numbers and duplicates before a lookup. | The free audit covers 300 rows. Key discovery and a final joined workbook remain unconfirmed. |
| [A2Z CSV Join and Merge Planner](https://a2z.tools/csv-join-merge-planner) | Forecasts row multiplication, reports unmatched rows and measures gains from trimming or ignoring case locally. | Users choose the keys. It treats leading zeros as meaningful and takes CSV input only. |
| [PairDiff](https://pairdiff.com/) | Locally maps fields, compares CSV and Excel records, sets aside duplicate or incomplete keys and reconciles counts before export. | Focuses on changes between versions. Its documented workflow does not explain which character changes would recover each missing pair. |

### Implication for JoinDoctor

CSVJoin already solves much of the proposed workflow. PairDiff already accounts for exceptions carefully.

Browser-only processing, automatic key suggestions and downloadable results are existing capabilities.

JoinDoctor needs to answer a narrower question before the analyst approves any fix.

**Which rows would this recover, which existing matches would it put at risk, and which rows still need a human decision?**

## 3. Failure taxonomy

Ordered by estimated frequency in routine export reconciliation, most common first.

This ranking is a working hypothesis from the reported problems and support examples. No comparable frequency data was found.

Reorder using the number of affected file pairs in a future, consented sample. One placeholder repeated 500 times should count as one affected job.

### Reading the taxonomy

- Examples show left value / right value.
- `∅` means no corresponding row.
- `""` means an empty value.
- `␠` represents an ordinary space.
- Brackets identify invisible characters.
- A probe tests a change on copies of both keys.
- A formatting explanation requires different keys to become equal under the stated probe.
- A warning about a suspicious value can stand alone.
- Neither observation proves two records represent the same entity.
- Finding IDs remain stable if their ordering changes.
- **Later** marks checks outside v1.

### Common failures

| ID | Cause | Left / right | Deterministic detection | Suggested fix |
|---|---|---|---|---|
| J01 | No counterpart in export | `A42` / ∅ | An eligible key has no counterpart under exact comparison or supported probes. Check both directions. | Compare export dates, filters and record scope. Request the missing row if expected. |
| J02 | Outer spaces | `A42␠` / `A42` | Trim U+0020 at both ends and compare. | Preview trimming key edges. |
| J03 | Number stored as text | XLSX number `42` / text `42` | Equal decimal spelling but different cell types. Treat CSV fields as text. | Confirm these are IDs and compare as text. |
| J04 | Duplicate lookup key | `A` / `A,A` | Count right keys occurring more than once. Compare remaining fields to distinguish copies from conflicting records. | Verify exact copies before removing them. Resolve conflicting versions at source. |
| J05 | Missing ID | `""` / `␠` | Absent cell or nothing remaining after removing whitespace and invisible formatting marks. | Exclude from matching and obtain a real ID. |
| J06 | Placeholder as ID | `N/A` / `N/A` | Compare trimmed, case-folded text against an editable placeholder list. Count occurrences before joining. | Exclude by default. Allow legitimate values explicitly and rerun duplicate checks. |
| J07 | Leading zeros differ | `00123` / `123` | Compare digit strings after dropping leading zeros, retaining one digit for zero. | Confirm ID width. Restore padding or approve zero removal after checking collisions. |
| J08 | Wrong key selected | Customer `C9` / order `O9` | Flag zero overlap or fewer unique shared keys with no better coverage than another candidate. | Compare suggested columns against known records and confirm what each identifies. |
| J09 | Case difference | `ab7` / `AB7` | Compare using Unicode default case folding. | Ignore case only if the issuing system does. |
| J10 | Repeated main-file key | `A,A` / `A` | Count left keys with multiple rows and at most one corresponding right row. | Check whether these are separate transactions. Retain legitimate repeats at the appropriate level of detail. |

Initial placeholder candidates include `MISSING`, `N/A`, `-`, `0`, `NULL` and `#N/A`.

A frequently occurring value is suspicious but may be legitimate. Frequency alone must never establish that a value is invalid.

### Whitespace, duplication and unsafe cleanup

| ID | Cause | Left / right | Deterministic detection | Suggested fix |
|---|---|---|---|---|
| J11 | Nonbreaking space | `A[U+00A0]7` / `A␠7` | Replace U+00A0 and U+202F with ordinary spaces. Test edge trimming if needed. | Replace identified spaces. Excel [TRIM](https://support.microsoft.com/en-us/excel/functions/trim-function?ui=en-us) alone misses character 160. |
| J12 | Invisible formatting marks | `A[U+200B]7` / `A7` | Remove U+200B–U+200D, U+2060 and U+FEFF for comparison. Show code points and positions. | Remove confirmed artifacts only. Joiners can be meaningful. |
| J13 | Many-to-many match | `A,A` / `A,A,A` | Both occurrence counts exceed one. Multiply counts per key to forecast all pairs. | Find a more specific ID or aggregate each side to the intended level first. |
| J14 | Internal spaces | `A␠␠7` / `A␠7` | Test collapsing repeated internal spaces, then deleting internal spaces separately. | Standardize separators where ID rules allow it. |
| J15 | Control character | `A[TAB]7` / `A7` | Remove ASCII controls U+0000–U+001F and U+007F from parsed fields for comparison. | Correct the source or remove the named control after inspection. |
| J16 | Cleanup merges distinct IDs | `07,7` / `7` | Group by proposed key on each side. Flag groups containing several distinct original typed keys, including existing matches. | Block that group and keep the distinguishing characters. |

### Numbers, formatting and punctuation

| ID | Cause | Left / right | Deterministic detection | Suggested fix |
|---|---|---|---|---|
| J17 | Scientific notation | `1.23E+11` / `123000000000` | Recognize a complete decimal exponent token and compare its exact decimal expansion. Distinguish XLSX display formatting from literal text. | Inspect the stored value. Request original text when the export may have rounded it. |
| J18 | Lost numeric precision | Numeric `1234567890123450` / `1234567890123456` | Flag XLSX numeric integers wider than 15 digits. For text, warn when a 15-digit prefix agrees and only one suffix is all zeros. | Re-export IDs as text. Never invent missing digits or match on a prefix. |
| J19 | Numeric display padding | XLSX `123` shown as `00123` / `00123` | Compare a numeric cell's zero-mask rendering with its stored value and opposite key. | Confirm whether the displayed width defines the ID and export that representation as text. |
| J20 | Decimal suffix or sign | `+123.00` / `123` | Remove an optional leading plus and an all-zero fractional part from decimal strings, preserving integer zeros. | Confirm that the suffix and sign are formatting artifacts. |
| J21 | Different punctuation | `A–7` / `A-7`, `O’N` / `O'N` | Test dashes U+2010–U+2015 and U+2212 as hyphens. Separately map U+2018–U+201D to straight quotes. | Map just the differing punctuation after preview. |
| J22 | Missing separator | `AB-12` / `AB12` | Test removing one separator kind at a time from hyphen, slash and underscore. | Confirm that the separator is optional. |
| J23 | Region-specific numbers | `1.234,00` / `1234` | Compare strict decimal and grouping patterns under comma and dot conventions. Flag competing readings. | Confirm source locale or export ungrouped text. |

### File import and workbook failures

| ID | Cause | Left / right | Deterministic detection | Suggested fix |
|---|---|---|---|---|
| J24 | Wrong delimiter or broken CSV quoting | `A7,West` / `A7` | Flag unclosed quotes, inconsistent field counts or another delimiter yielding consistent extra columns. | Preview and select the separator or re-export a valid CSV. |
| J25 | Wrong sheet, header or repeated header | `Order ID` / `A7` | Flag duplicate or empty headings, data rows identical to the header or a selected sheet without data. | Confirm the sheet and header row. Remove embedded headers upstream. |
| J26 | Character decoding error | `CafÃ©` / `Café` | Reject invalid UTF-8 bytes. Warn on U+FFFD or when reversible Windows-1252 to UTF-8 reinterpretation yields the other key. | Re-export as UTF-8. Replacement characters may hide lost bytes. |
| J27 | Spreadsheet error or formula | XLSX error `#N/A` / text `#N/A` | Inspect cell type and formula flag separately from cached text. | Fix errors, recalculate and export values only. |
| J28 | Date coercion or different date base | Date cell `40729` / `2011-07-05` | Inspect date types, formats and workbook epoch. Compare dates for explanation. A plain integer alone is insufficient. | Re-export the original ID as text or confirm the date convention. |
| J29 | Equivalent Unicode spellings | `é` / `e[U+0301]` | Compare [Unicode NFC](https://unicode.org/faq/normalization.html) forms without dropping accents. | Use NFC if canonical spellings count as one ID. |

### Additional failures for later versions

| ID | Cause | Left / right | Deterministic detection | Suggested fix |
|---|---|---|---|---|
| J30 | Incomplete key | `7 East, 7 West` / `7 East, 7 West` | For repeated IDs, test whether another column makes tuples unique on both sides and leaves shared tuples. | Include site, year or line number in the key. |
| J31 | System prefix or suffix | `ERP-42` / `42` | Test a specified literal prefix or suffix and count recovered pairs and collisions. | Validate the namespace before stripping it or use an approved mapping. |
| J32 | Lookalike characters | Latin `A7` / Cyrillic `А7` | Compare different code points against a fixed confusables table. | Check the original record and correct transcription. |
| J33 | Typo or swapped digits | `1234` / `1324` | Flag unmatched strings one edit or adjacent swap apart for review. | Verify against the issuing system. Never pick the nearest ID automatically. |
| J34 | Wrong lookup settings | `105` / `100` | With the original formula, inspect approximate mode, wildcards, lookup range and return column. Two exports cannot establish these settings. | Check referenced columns and use exact lookup for IDs. |

### Limits of diagnosis

A real ID can be reassigned. Two systems can issue the same numbers to different entities.

Even perfect one-to-one overlap cannot detect this by itself. Check a known pair against independent evidence such as the account name.

An unexplained miss is a valid outcome. Dates, filters, deleted records and independent numbering systems remain hypotheses until verified.

## 4. Proposed v1 scope

### 4.1 Import

- Accept two files in any CSV/XLSX combination.
- Process locally after the application loads.
- Keep file contents in browser memory only.
- Preview the selected sheet and header row.
- Support comma, semicolon and tab delimiters.
- Accept UTF-8 with or without an initial byte-order mark.
- Preserve parsed CSV text and XLSX cell type, stored value and format.
- Show CSV record numbers and XLSX sheet row numbers.
- Count quoted multiline CSV records as single records.

### 4.2 Key recommendation

Assume one record per ID on each side.

Rank single-column pairs by the number of distinct eligible keys occurring exactly once on each side.

Break ties by:

1. Higher minimum coverage across the two files.
2. Fewer repeated rows.
3. Column order for display only.

Coverage means the fraction of all rows on that side with an eligible opposite key.

Show the top three candidates, counts for both files, ties and sample pairs.

If no exact keys overlap, show trim, case, numeric-text and zero-padding candidates separately as tentative suggestions.

Require the analyst to confirm or override the choice.

### 4.3 Diagnosis

Establish a baseline with exact, case-sensitive, type-aware equality.

Exclude blanks and configured placeholders.

Hold formulas, error cells, dates, literal exponents and suspected precision loss for review.

Compute findings J01–J29 on the selected columns using all rows.

Each finding must include:

- Finding ID and plain-language name.
- Number of affected rows on each side.
- Number of distinct affected keys.
- Up to five example rows.
- Original values with invisible characters exposed.
- Explanation of the detected difference.
- Suggested correction.
- Number of potentially recovered matches.
- Any ambiguity or collision introduced by the correction.

Test each formatting probe independently.

Also test a fixed sequence of invisible-mark removal, space replacement, edge trimming, NFC normalization, case folding and leading-zero removal.

Record which steps changed each value.

A row can have several findings. Count it once per finding and never sum finding counts to obtain a row total.

### 4.4 Controlled cleanup

Allow explicit approval of:

- Edge trimming.
- Nonbreaking-space replacement.
- Unicode NFC normalization.
- Case folding.
- Numeric-to-text conversion.
- Punctuation mapping.
- Leading-zero removal.

Other repairs require corrected input.

Before applying any change, preview:

- Newly recovered pairs.
- Existing pairs lost.
- Newly created duplicate keys.
- Newly created blanks or placeholders.
- Distinct original IDs that would collapse into one.
- Projected joined row counts.

Recheck exclusions after each change. Allow undo.

Never overwrite an input.

### 4.5 Matching and row accounting

Assign every source row one outcome in priority order.

| Outcome | Meaning |
|---|---|
| Excluded | Invalid, unsafe, blank or configured placeholder key. |
| Ambiguous | A repeated key or cleanup collision prevents a unique decision. |
| Exact match | A unique pair matched without cleanup. |
| Cleaned match | A unique pair matched after approved cleanup. |
| Left only | An eligible left row has no accepted partner. |
| Right only | An eligible right row has no accepted partner. |

A possible repair remains a suggestion until approved.

Preserve the baseline for comparison.

### 4.6 Download

Produce one downloadable XLSX workbook.

| Sheet | Contents |
|---|---|
| Summary | Input counts, chosen columns, applied rules and outcome totals. |
| Matched | Accepted pairs with distinguishable left and right fields. |
| Left | Every original left row, original key, approved key and outcome. |
| Right | Every original right row, original key, approved key and outcome. |
| Findings | Row references, reasons, suggested fixes and applied rules. |

Write identifiers and formula-like input as literal text.

Include unresolved rows and reconcile totals before export.

### Non-goals

- Server processing or file uploads.
- Accounts and saved sessions.
- External AI services.
- Database or ERP connectors.
- Scheduled reconciliation.
- Composite-key matching in v1.
- Fuzzy matching in v1.
- Automatic deduplication.
- Silent first-row selection.
- Aggregation or expansion of repeated keys.
- Workbook formula execution.
- Macro support.
- Legacy XLS or password-protected files.
- General spreadsheet editing.
- Reconstruction of lost information.
- Proof of business identity from matching strings.
- Guaranteed explanation of every unmatched record.

## 5. Measurable v1 success criteria

These are proposed release tests. No implementation has been measured.

| Test | Pass condition |
|---|---|
| T01 — Key recommendation | Across 10 labelled file pairs with a unique best ID and distractions such as constant status, repeated dates and unrelated row numbers, the correct pair ranks first in all 10. Equal evidence shows a tie. |
| T02 — Diagnostic coverage | One positive and one negative fixture per J01–J29 produce expected codes, exact counts, correct row references and fix text. Reversing files reverses directional counts. |
| T03 — Combined causes | `␠ab7[U+00A0]` / `AB7` shows the space and case steps, zero baseline matches and one pair after approval. Undo restores zero. |
| T04 — Placeholders | 200 left and 300 right `MISSING` rows yield 500 excluded rows, zero matches and 60,000 avoided pairs. A unique `0` on each side matches only after an explicit exception. |
| T05 — Duplicates | Two left and three right rows for `X` forecast six pairs, classify five rows as ambiguous and produce zero accepted matches for `X`. |
| T06 — Risky cleanup | Left `07,7` and right `7` start with one exact pair. Previewing zero removal flags the existing pair at risk and blocks automatic pairing of that group. |
| T07 — Row accounting | For each side, source rows equal exact pairs + approved pairs + that side's unmatched, excluded and ambiguous rows. Every source row appears once on its source sheet. |
| T08 — Input and export | All four file combinations work. Quoted commas, multiline fields, UTF-8 byte-order marks, `00123`, 18-digit text IDs and literal `=1+1` survive a round trip. No executable formulas appear in output. Invalid input produces an actionable error. |
| T09 — Privacy | With the application loaded and network blocked, import through download works. A network trace records zero requests during that flow. Reload restores no file data from browser storage. |
| T10 — Responsiveness | On a specified 8 GB laptop in current desktop Chrome, two 25,000-row × 10-column CSVs reach the report within 10 seconds in four of five runs. Cancel responds within one second. Record CPU and browser build. |
| T11 — Analyst outcome | At least four of five analysts identify a planted placeholder and duplicate, explain the resulting count and export correct pairs within five minutes without coaching. |

## 6. Risks and open questions

### Browser memory

XLSX files can expand far beyond their compressed size.

Benchmark parsing, key ranking and export separately with wide rows, long strings and repeated keys.

What byte, expanded-cell and output limits keep a low-memory laptop responsive?

Stop with a clear explanation before truncating data.

### Excel precision and formatting

Excel can [display shorter exponential representations and has 15 digits of numeric precision](https://support.microsoft.com/en-us/excel/display-numbers-in-scientific-exponential-notation).

Can the workbook reader retain stored digits, formats and error types before conversion?

Test both [Excel date systems](https://support.microsoft.com/en-us/excel/date-systems-in-excel), which differ by 1,462 days, and serial 60 in the 1900 system.

### Encoding and layout

How many real sources require Windows-1252, UTF-16, decimal commas, repeated headings or hidden rows?

A plausible preview can still be the wrong table.

Show the selected sheet and included row count.

### Business rules

- Are most joins one-to-one?
- How often are repeated transactions legitimate?
- Which sources treat zero as a real identifier?
- Are case and punctuation meaningful?
- How frequently are composite keys required?

Validate conservative defaults against real examples before adding bulk corrections.

### Privacy and export safety

Keep raw cells out of logs, persistent storage and URLs.

Test formula-like data in every output column.

[OWASP describes CSV formula risks](https://community.owasp.org/attacks/CSV_Injection) if CSV download is added later.

Downloaded workbooks still contain sensitive business data.

### Competitive risk

Compare time, missed issues and incorrect matches against CSVJoin and the analyst's current workflow using identical anonymized cases.

If existing tools perform equally well, reconsider building a separate product.

### Remaining evidence needed

Collect representative anonymized file pairs before finalizing the design.

Record the original failure, expected result, actual cause, correction and time required for each.

Use that evidence to revise the taxonomy ordering, key recommendation rules, performance targets and default placeholder list.

</details>