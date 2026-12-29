# Combined v1.1 and v1.2 review

28–29 December 2026 · `v1.1-merge` · Local review only

**Two blockers and one major defect were reproduced and fixed.** All three involved spreadsheets crossing the file boundary. The matching and grouping checks could agree perfectly with a value that the XLSX reader had already changed. That is why the new regressions modify the source XML and inspect the actual download, in addition to checking the engine.

I reviewed the 90-file change from `main` at `994a92e` to incoming `e1c1134`, including the implementation, fixtures, tests, browser and Excel harnesses and historical claims. I used the [v1.1 plan](09-v1.1-plan.md) and [v1.2 plan](13-v1.2-plan.md) with their amendments. The [ordered v1.1 review](12-v1.1-review.md) covers the six checks in the [postponed brief](../prompts/12-v1.1-review.md). The sections below continue with the [combined brief](../prompts/17-combined-review.md). [Run evidence](../evidence/17-review.md) includes failed assertions, command results, measurements and limits.

**Interruption.** The first combined commit, `519cc05`, recorded prompt 17 and the test handoff. The account usage limit interrupted this review after the date regressions in `cfa2268`, with their fix in the working tree. After the reset I checked the branch, pending diff and running processes, restarted the sequential checks and committed the verified fix as `2ae1648`. I did not rely on the interrupted build. No push or deployment.

## Findings

Locations refer to the reviewed code after repairs. The examples describe the earlier failure.

| Severity | Finding and evidence | Status |
| --- | --- | --- |
| Blocker B1 | **Worksheet XML could invent a partner or omit a payment.** `<v>4<!-- note -->2</v>` paired with numeric 4. A cell inside a comment paired with 42. Two values in one cell selected the first. With `<v>42</v >` and a second amount 20, the profile counted one blank and one number. [Reproductions](../tests/worksheet.test.ts) lines 151–171. | Tests `7f12026`, fixed `0c99e24`. [Preflight](../src/io/archive.ts) lines 60–111 now checks complete scalar values and refuses markup the reader could misinterpret. |
| Blocker B2 | **A date serial could become both an ID and a payment.** A date with value 42 and style 1 was ineligible. Using `s="01"`, an unknown style 99, a line break after the equals sign of the style or format attribute, or a tab directly after `xf` yielded pair (2, 2) and one valid amount. [Reproductions and control](../tests/worksheet.test.ts) lines 173–206. | Tests `cfa2268`, fixed `2ae1648`. [Archive checks](../src/io/archive.ts) lines 148–157 and 189–196 reject unsafe spellings. [Reader](../src/io/read.ts) lines 65–75 checks the maximum referenced style against the actual parsed list. The ordinary date still opens as a date. |
| Major A1 | **The writer could change literal data or undercount text.** `_x0041` followed by CR became `Ax000d_`. Controls expanded after the budget check. An isolated UTF-16 surrogate could silently change. [Output tests](../tests/output.test.ts) lines 36–65 and [lookup tests](../tests/lookup.test.ts) lines 13–18. | Tests `226cb44`, fixed `cca9f84`. [One encoder](../src/engine/literal.ts) quotes literal escape patterns, encodes controls, checks lengths and rejects malformed UTF-16. 4,681 seven-character escapes fit exactly. One more character fails. |
| Minor M1 | **Prior reads could change download bytes.** [CSV Undo regression](../tests/decimal-ledger.test.ts) lines 123–154. Only column metrics changed in the reproduced case. | Fixed `160f96d`. The original test-stage failure cannot be attributed conclusively. See section 6. |
| Minor M2 | **Wrong goal on audit Summary.** Bring exported “Find unmatched rows”. Keep-lookup could promise lookup order on an audit whose Matched grid follows main order. [Directional tests](../tests/directional.test.ts) lines 82 and 109–112. | Fixed `209ca4e`. The [cover](../src/io/export.ts) uses the session goal and a direction-specific rule independent of sheet order. |
| Minor M3 | **Misleading repeat and missing-value guidance.** J04/J10 prefixed even blocked repeats with a shared-match message. Bring promised blank fields even when missing text was configured. Its “blocked” filter selected only ambiguous IDs. [Findings](../src/details.ts) lines 75–83, [download](../src/view/download.ts) lines 40–45, [review](../src/view/report.ts) near line 247. | Fixed `209ca4e`. Conditional repeat advice, specific fallback scope and an accurate filter name. Disabled autocomplete and spellcheck on the [missing-text field](../src/view/input.ts) lines 177–181 as on the placeholder editor. |
| Minor M4 | **Draft group IDs and collision advice sounded approved.** Preview **Strip leading zeros** on 07 and 7. The result labelled the proposed key “Approved ID”, advised Undo and exposed `atRisk`. [Loss test](../tests/groups.test.ts) lines 156–176. | Fixed `209ca4e`. [Group grids](../src/io/groupExport.ts) lines 41–91 identify proposed keys. Detail rows use readable changes and shared [preview explanations](../src/labels.ts) lines 119–126. |
| Minor M5 | **Malformed file messages could clear a run.** A rejection without a side returned an input page and lost the confirmed comparison. No normal UI path to that payload was found. [Session regression](../tests/session.test.ts) lines 21–30. | Fixed `209ca4e`. [Worker session](../src/session.ts) lines 143–151 checks the side, selection and delimiter before clearing. |
| Minor M6 | **Closing automatic group details could lose keyboard focus.** With no losses, the first change button was disabled. [Close rows](../src/view/groups.ts) line 24 tried to focus it. | Fixed `209ca4e`. Return to the opener or first enabled change. [Chrome](../tests/production.mjs) lines 696–713 and 737–744 checked heading focus after switching and focus after closing a no-loss preview. |
| Minor M7 | **Release and evidence scope was unclear.** [README](../README.md) assumed one row per ID. Earlier records described selected Excel copies as all downloads. Several saved handoffs linked from the wrong directory. | Corrected in this documentation revision. See section 9. |
| Note | **Maintenance and size.** [v1.1 craft review](12-v1.1-review.md) identifies unused detector metadata and the continuing Vite size warning. | Deferred. Neither affects the tested results. |

## 1. Original merge and audit review

The [v1.1 report](12-v1.1-review.md) follows the original brief in order, from wrong merges and explanations through workbook integrity, privacy, keyboard flow and code quality. B1, B2 and A1 affect these original paths as well as the new results.

## 2. Four join directions

I followed [key eligibility](../src/engine/keys.ts) through [the direction check](../src/engine/match.ts) lines 31–67 and [ordered projection and assertions](../src/engine/merge.ts) lines 66–166. These are the baseline results for the bundled 40 + 40 sample. Exceptions are distinct unused source records across both files. Rows retained without a partner also appear on **Not merged** for explanation.

| Result | Answer rule and order | Pairs | Result rows | Exceptions |
| --- | --- | ---: | ---: | ---: |
| Matched only | One lookup answer, filled main rows in source order | 24 | 24 | 33 |
| Keep main | Same rule, every main row once | 24 | 40 | 33 |
| Keep lookup | One main answer, every lookup row once | 24 | 40 | 33 |
| Full | One eligible answer in either direction. Pairs by main then lookup record, then unpaired main and unpaired lookup records in source order | 26 | 56 | 30 |

A used source can appear in several approved associations. The writer checks each association once and compares the set of used endpoints with the source IDs remaining after exceptions. In main order the sample uses 24 main rows and 23 distinct lookup rows. Hence 80 − 24 − 23 = 33. [Directional grids](../tests/directional.test.ts) check complete order including both directions of sharing and all unused records. [Generated downloads](../tests/download-properties.test.ts) check 64 independently shuffled jobs, six pair outputs each, before approval, after approval and after Undo. No wrong row, duplicate edge or unexplained omission surfaced after the input fixes.

## 3. One unique answer after cleanup

A number and a text spelling start as distinct keys. [Projection](../src/engine/keys.ts) checks exclusions initially and after each enabled rule. Its hidden-character screening copy never becomes the index key. A within-file collapse of distinct original typed values blocks the entire key. A genuine repeat can use the one eligible opposite row where the direction allows it. A proposed policy cannot supply a download. The [preview partition](../src/engine/simulate.ts) compares complete partner lists with the approved state and keeps the original baseline separate.

In the [new session case](../tests/sharing.test.ts), main 7, 7 initially shared lookup record 2 from lookup 7, 07. Stripping zeros threatened two edges, two main rows and one lookup row. Approval without acknowledgement failed. After acknowledgement there were zero pairs, four ambiguous records, no fallback text and no first-hit fill in any direction. Undo in Full restored exactly (2, 2) and (3, 2). [Lookup tests](../tests/lookup.test.ts) also cover selection order, a real blank and eligible singleton misses. A blocked ID does not acquire optional missing text.

## 4. Totals, partials and count-only

[Grouping](../src/engine/groups.ts) lines 19–93 assigns each eligible transaction to one key, then visits each shared group's lookup IDs once. The first main reference labels the group. [Export checks](../src/engine/groups.ts) lines 104–132 rebuild groups and compare source IDs, ordered members, counts, amounts and dispositions. [Group comparison](../src/engine/groups.ts) lines 134–170 checks complete opposite memberships even when sums coincide. The [independent ledger](../tests/decimal-ledger.test.ts) checks 53 transactions in 13 shared IDs with 17 main records in each of CSV and XLSX.

- **Precision.** [Amount conversion](../src/engine/amount.ts) uses integer millionths, at most six effective fractional places, a 15-digit bound and a decimal round trip on output. [Stored-token checks](../src/io/amounts.ts) resolve the selected worksheet and address. The display string is never a substitute. [Sheet XML and read-back](../tests/groups.test.ts) lines 51–71 checked numeric 999999999.999999, partial −999999999.999999 and 0.000001. Seven-place, over-limit, unsafe carry, negative adjustments, net zero and all-blank cases are covered in the [decimal cases](../tests/decimal-ledger.test.ts) and [group tests](../tests/groups.test.ts). Precision here describes the accepted decimals and saved numbers. Excel calculations can still involve binary rounding.
- **Withholding.** Any invalid amount leaves Total blank and Rows added zero. The separate partial requires a valid amount and a safe sum, including zero. N excludes blanks. With only blanks there is no amount to add. An eligible main row with no matching group displays zero. Exclusions and collisions remain blank. The [formatted fixture](../tests/formatted.test.ts) and Chrome checked a partial of 0.1 becoming a complete 123400.6 and a separate group retaining a partial of 6.75 beside one invalid row.
- **Approval.** Only opted-in text amounts use complete Western or Indian comma groups, a dot decimal, optional leading sign and the specified currency prefixes. `1,2` and `1.200,50` fail. `1,200` means 1200 under this setting. The app cannot infer the writer’s locale or reconcile currencies. Conversion examples and the count of newly complete groups are previewed. The 128 combinations cover the six ID switches and this amount switch. Count-only uses transaction membership regardless of amounts and omits the amount measures.
- **Repeated displays.** [The sample](../tests/groups.test.ts) lines 118–153 gives 25 shared IDs, 28 contributions and **440** on By ID. Adding main displays would give **528**, counting 16 and 72 twice. Approved trim gives 468 and Undo restores 440. The page, Summary and repeated-row status direct readers to count each group once. A reader can still ignore the warning.

## 5. Goal switching and worker state

[Session](../src/session.ts) lines 106–215 and 226–309 distinguishes request revision, current state and preview identity. Changing pair direction [rebuilds](../src/engine/merge.ts) baseline and approved projections from originals using the same confirmed columns and policy. Return-field changes require confirmation. Changing the ID columns, crossing between pairs and groups or changing calculation or amount starts a fresh history. Dirty edits, stale previews, unconfirmed choices and the wrong output type are rejected. [Session tests](../tests/session.test.ts) exercise all seven goals with zero, one and two files. The [offline journey](../tests/production.mjs) retained both sample tables and Undo on Full to Bring, preserved them on declining the reset, then cleared history on starting a new calculation.

The [worker](../src/worker.ts) serializes requests. [UI](../src/ui.ts) lines 99–125 and 293–345 checks the originating worker after file reads and before handling replies, terminates the old worker on reset and clears pending actions and URLs. I checked calculation and pending export cancellation, subsequent work and reload. I did not exhaustively schedule races or inject worker construction and transport faults. M5 covers a malformed message found during this inspection.

## 6. CSV Undo discrepancy

**A real source of differing bytes was found and fixed. The original incident remains unattributed.** The [test record](../evidence/16-v1.2-test.md) has no failing byte pair. Its normal verification read did not enable cell styles. I could not show that an intervening styled read occurred in that run.

1. I compared the [ordinary decimal exports](../tests/decimal-ledger.test.ts) before approval, after Undo and on a second save. Both CSV and XLSX passed. Source arrays determine group and ledger order. Maps are populated in source order, rule order is fixed, return positions are sorted numerically and Undo reconstructs the previous policy. I found no completion-order sort in the synchronous writer.
2. I inspected the pinned SheetJS writer, ZIP repack and date handling. I found no application timestamp or random identifier in this path. An in-memory CSV session repeated approval and Undo at four simulated dates. Eight restored exports matched all bytes and unpacked parts. Instrumentation counted zero calls to `Math.random` during those cycles.
3. Reading a different synthetic workbook with `cellStyles: true` and column width 8.71484375 changed SheetJS’s remembered maximum digit width from 6 to 7. The first Summary column changed from 48.83203125 to 48.71484375. The rows were the same. The [writer](../src/io/output.ts) line 151 now supplies `MDW: 6` for every column. The regression compares both the column XML and the full bytes. The prior numeric format isolation remains in place.

## 7. Workbook safety and privacy

The [first-pass workbook review](12-v1.1-review.md) also applies to Bring and grouped results. I followed all sheets to [one serializer](../src/io/output.ts), including Summary, Findings, source tabs, selected values, missing text, By ID and the transaction ledger. The [totals regression](../tests/groups.test.ts) uses formula-shaped IDs, an invalid formula-shaped payment, headings and path-like synthetic labels. It checks literal values, basenames and absence of cell formulas and hyperlinks in all four sheets. [Lookup](../tests/lookup.test.ts) and [directional](../tests/directional.test.ts) tests cover omitted fields and fallback text, including a real returned value identical to the fallback.

All 20 monitored downloads passed [unpacked package checks](../tests/production.mjs) lines 120–141 for common absolute paths, hostname, formula tags, external targets, styles and filter extents. [Excel](../tests/verify-excel.ps1) opened them read-only with repair mode off. The page and worker produced zero monitored network requests after readiness. The check also inspected logs, URL and history, cookies, local and session storage, IndexedDB, caches, download URL revocation, reset and reload. These checks do not cover browser extensions, the OS, the download destination, arbitrary literal paths a person puts in a source cell or every possible serializer input.

## 8. Keyboard, wording and contrast

The four goal cards and four merge choices use native buttons with text beside decorative diagrams. I checked keyboard selection, confirmation, loss acknowledgement, pagination, focus restoration, modal cancellation and switching goals. The goal change focuses the new heading. Closing automatically opened totals evidence now returns to an enabled control. The harness exercised 1280 × 720, 640 × 360 at scale factor 2 and 320 CSS pixels with forced colours and reduced motion emulated. Device scaling does not establish native zoom behavior. The page gives written statuses, counts, explicit missing-text flags, shared warnings, and named Total and Partial total columns. File roles and basenames disambiguate equal names. The small Left join and Right join hints identify operations only.

I calculated contrast from [the CSS](../src/style.css) and [workbook palette](../src/io/output.ts) lines 23–42. For each sRGB component `c` scaled to 0–1, use `c/12.92` through 0.04045 and `((c+0.055)/1.055)^2.4` above it. Relative luminance is `0.2126R + 0.7152G + 0.0722B` in linear light. The ratio is `(lighter+0.05)/(darker+0.05)`.

| Foreground | Background in the same order | Contrast to 1 |
| --- | --- | --- |
| Body 142D3E | White, canvas F4F8FA, mint E0F4EF | 14.24, 13.33, 12.45 |
| Secondary 475D6B | White, canvas | 6.89, 6.45 |
| Teal 006858 | White, canvas, mint, hover EDF6F3 | 6.73, 6.30, 5.88, 6.11 |
| White on primary and hover | 006858, 01493F | 6.73, 10.36 |
| Links and focus 064ED6 | White, canvas, mint, warning, alert | 6.84, 6.41, 5.98, 6.14, 6.02 |
| Warning and partial 945000 | FFF1D9 | 5.53 |
| Alert and risk AB2538 | FFECEE | 6.05 |
| Proposal 344E87 | EFF3FA | 7.30 |
| Lookup badge 3A5597 and icon 4363A5 | E9EFFD, F9FBFB respectively | 6.23, 5.67 |
| Control edge 71808D | White, canvas, drop F9FBFB, mint, alert | 4.06, 3.80, 3.91, 3.55, 3.57 |
| Disabled 566972 | E7EDEF, F3F6F7 | 4.85, 5.28 |

The listed text pairs clear 4.5 and active control edges clear 3. Decorative separators D5E0E2 on white give only 1.35. They do not identify controls or status. These are static calculations. They do not measure every native control state, prove focus visibility at every scroll offset or establish full accessibility.

## 9. Claims and limits

I checked historical claims against the corresponding revisions and command records. Plans describe requirements, design decisions and future trials. Their amendments take precedence. The [README](../README.md) now distinguishes the earlier walkthrough from the reviewed local branch, includes the current sample counts and scopes the Excel and offline claims.

| Claim | Basis and correction |
| --- | --- |
| v1.1 workflow, two formats and 22 baseline pairs | [Build](../evidence/10-v1.1-build.md) and [tests](../evidence/11-v1.1-test.md) at the earlier reciprocal stage. [Notes](10-v1.1-build-notes.md) identify their revision and data-sheet count scope. |
| v1.2 screen and directional behavior | [Build notes](14-v1.2-build-notes.md), [goal tests](../tests/session.test.ts), [directional cases](../tests/directional.test.ts) and [browser journey](../tests/production.mjs). The [original build](../evidence/14-v1.2-build.md) still used reciprocal matching. Its 58-row full result predates the 56-row result. |
| Excel coverage, historical handoffs | At `f07f3aa`, `fb8c496` and `7d914b5` the browser script retained only named copies for Excel. The build and [amendment records](../evidence/15-v1.2-build-amendments.md) now specify eight or nine selected copies. The [test-stage run](../evidence/16-v1.2-test.md) and this review checked all 20. Relative links in the affected handoffs now resolve from their directory. |
| Sample, precision, masks, performance and privacy | [Current command evidence](../evidence/17-review.md), [samples](../tests/samples.test.ts), [groups](../tests/groups.test.ts), [formatted cases](../tests/formatted.test.ts), [download properties](../tests/download-properties.test.ts) and [measurements](../tests/measure.mjs). Earlier timings are historical observations. |

**Remaining limits.** Conservative XML checks can reject otherwise usable files, including comments in data parts and noncanonical styles on an unselected sheet. The checks target observed reader failure modes and do not validate every OOXML spelling or custom format. The cause of the original CSV byte difference remains unproven. This review used installed dependencies, synthetic data and reduced scale. Clean installation, maximum-size stress, full browser-worker memory profiling, native 200% zoom, screen readers, manual Excel rendering and sorting, the 8 GB trial, analyst study and live verification remain unverified here.
