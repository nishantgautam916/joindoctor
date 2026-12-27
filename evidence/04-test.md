# JoinDoctor Stage 4 test record

27 December 2026 · Windows · Node 24.14.1 · Chrome 159.0.8154.113

The starting checkout at dce7b97 passed 47 tests in 8 files. The finished suite passed **106 tests in 11 files**. Lint, the engine-only TypeScript check, the full type check and Vite production build passed. The 563.51 kB JavaScript bundle still produced Vite’s size warning. The worker and sample data are embedded for offline operation.

The first `npm ci --offline` succeeded from the committed lockfile. A repeat near the end failed with Windows EPERM while unlinking `node_modules/@esbuild/win32-x64/esbuild.exe`. A running Vite server held the executable. I restored the removed packages with `npm install --offline --no-save` and reran all checks. npm reported cleanup warnings for locked copies of esbuild and Rollup. The manifests and lockfile have no changes. The staged checks covered synthetic inputs and source files. No generated build output was staged.

## Acceptance results

The scope follows section 6 of the [v1 plan](../docs/02-plan.md). The two outstanding trials leave release acceptance open.

| ID | Status | Evidence |
| --- | --- | --- |
| T01 | Pass | Ten labelled cases in [acceptance.test.ts](../tests/acceptance.test.ts) ranked the intended ID first, with four correct pairs each. Shared statuses and sequence numbers competed with permuted IDs. Coverage, repeat penalties, ties beyond third place, tentative ordering, duplicate-only overlap and the J08 override are covered with [diagnose.test.ts](../tests/diagnose.test.ts). |
| T02 | Pass | Fourteen scoped findings have positive file pairs, near misses and boundary checks. [Golden tests](../tests/golden.test.ts) check affected IDs, distinct counts, row outcomes, partners and traces. Reversing inputs exchanges J04 and J10. Boundary checks include meaningful joiners, non-ASCII case, numerical limits, duplicate field agreement, conflicting repeats and exponent text versus numeric display. |
| T03 | Pass | The leading space and trailing nonbreaking space in ` ab7\u00a0` versus `AB7` yielded zero matches under each single rule. J11, J02 and J09 together recovered L:2 ↔ R:2. Apply accepted one cleaned pair. Undo restored the complete zero-pair report. |
| T04 | Pass | 200 left and 300 right MISSING rows yielded 500 exclusions, 60,000 avoided pairs and zero matches. Removing only the zero token allowed a single 0 ↔ 0 pair. Undo restored the exclusion. All masks checked the default tokens, including newly exposed placeholders. |
| T05 | Pass | Two left and three right X rows produced six potential combinations, five ambiguous rows and zero pairs. |
| T06 | Pass | Zero removal on 07,7 versus 7 held all three rows and put L:3 ↔ R:2 at risk. The mixed payments case lost that pair, gained L:4 ↔ R:3 and kept L:5 ↔ R:4. The long text ID also stayed paired. The original four-row example in [match.test.ts](../tests/match.test.ts) verified an unchanged total of two pairs. |
| T07 | Pass | Both partitions held for 64 masks under each of two placeholder policies. All 128 Apply and Undo cycles restored the report and baseline workbook. Two successive approvals and two undos restored the intermediate export and original report. [Session tests](../tests/session.test.ts) rejected missing and stale loss acknowledgements and a partner switch even with acknowledgement. |
| T08 | Pass | Eighteen file pairs ran in both directions. The four mixed pairs cover CSV/CSV, CSV/XLSX, XLSX/CSV and XLSX/XLSX. Read-back checked all five sheets, source order, outcomes, partners, policy and literal values. [Hostile inputs](../tests/hostile.test.ts) and [reader tests](../tests/read.test.ts) exercised the rejection paths and limits below. |
| T09 | Pass | The production page at the local project subpath completed offline. The page and worker trace recorded zero network requests, four local Blob loads and zero console, log or runtime exception events. The sample download read back after Undo. Reset, Cancel, restart, storage checks and empty reload passed. |
| T10 | Not run | This machine has 16,605,564,928 bytes of physical RAM and an Intel Core Ultra 7 155H. The required five 25,000 × 10 runs on an 8 GB laptop were unavailable. The separate 50,000-row measurements below give no pass against that threshold. |
| T11 | Not run | No analyst participants were available for the five-person, unaided five-minute study. |

## Fixtures and invariants

[Expected results](../tests/fixtures/golden/expected.json) give each input pair its approved rules, source outcomes in record order and accepted record-number pairs. X means exact, C cleaned, E excluded, A ambiguous, L left only and R right only. The finding cases also specify affected record numbers and distinct key counts. The mixed cases use invented orders, payments, inventory and billing records. CSV line endings and significant trailing spaces are preserved in Git.

The [seeded test](../tests/generated.test.ts) ran 1,000 jobs from seed 314159. A separate quadratic enumeration evaluated the generated alphabet. It checked partners, outcomes, changes, row identity, reciprocal links, no-op previews, deterministic reruns, reversed inputs, reversed row order with IDs held fixed and input immutability. The exhaustive mask checks separately verified collision warnings, exclusions and Undo.

The hostile cases included empty and header-only files, single-column inputs, 50 duplicate headings, BOM, quoted newlines, mixed record terminators, invalid UTF-8, wrong widths, unsupported files, Unicode IDs, formula caches, errors, booleans, dates and unsafe numbers. CSV checks exercised 12 MiB, 128 columns, 400,000 cells and 50,001 records at the limit and just above. Workbook checks covered the 32,767-character limit, escaping overhead, literal `=`, `+`, `-` and `@` prefixes and no formulas or hyperlinks. The orders workbook stores the quoted CRLF as an escaped carriage return followed by LF. The test inspects the shared-string XML because SheetJS normalizes this sequence on read.

## Fixed regression

**fcb1fe1 · XLSX line endings could merge different IDs.** The new test in [read.test.ts](../tests/read.test.ts) first failed because the reader accepted a workbook with both `A\r\nB` and `A\nB`. SheetJS decoded both to LF. The [archive check](../src/io/archive.ts) now rejects the affected encoded sequences in worksheet and shared-string XML before parsing. The page directs users to UTF-8 CSV. The regression passes for both inline and shared strings. This conservative check can reject a workbook containing the sequence outside the selected ID column.

## Production workflow

Run `npm run build` followed by `node tests/production.mjs` with an optional Chrome executable path. The [browser check](../tests/production.mjs) serves only built assets on loopback under `/joindoctor/`. It uses an isolated Chrome profile, DevTools network monitoring and a temporary download folder. It blocks HTTP and HTTPS and sets Chrome offline once the initial worker is ready. The check counts local Blob URLs separately. It restores networking for the final fresh reload.

At 1280 × 720, Tab, Space and Enter selected the sample key, previewed J02, approved 23 pairs from 22, undid the change and downloaded the audit. SheetJS verified all five sheets, 22 matches, the original policy, both 40-row sources and the last pair L:41 ↔ R:41. A mixed XLSX/CSV run selected the Data sheet and approved J03. The narrow layout used 640 × 360 CSS pixels with device scale factor 2 to simulate the effective viewport at 200% zoom. Native browser zoom was not exercised. DevTools supplied the synthetic file selections. The test checked keyboard error recovery, focus return after closing rows, inert script-like text and no page-wide horizontal overflow.

Cancel during a 50,000-row report took **122 ms** from keyboard interaction to an empty, ready page in the final run. Restart worked offline. The URL stayed at the project path. Cookies, local and session storage, IndexedDB databases and Cache Storage were empty. Reload returned to empty file inputs.

## Large-input measurements

One run of [measure.mjs](../tests/measure.mjs) used `node tests/measure.mjs`. Two identical single-column CSVs each contained 50,000 unique IDs plus a header, 438,896 bytes per file. The Node session reached 50,000 exact pairs in **2,786 ms** from opening both buffers through ranking and confirmation. Audit generation took **5,303 ms** and produced 21,370,958 bytes. SheetJS read-back took **3,432 ms** and verified the last pair and both accounted totals. JoinDoctor rejected that larger audit as a new input under its separate 12 MiB ceiling.

A separate 50,000-row XLSX source measured 819,505 bytes compressed and 3,081,398 bytes expanded. Preflight and import took **301 ms**. Process peak RSS was **1,892,176 KiB** (about 1.80 GiB) across the whole run, including Vite, workbook creation, retained read-back data and XLSX generation. This is a Node process high-water mark, with no browser memory estimate or repeated-run percentile.

The full XLSX expansion and audit aggregate ceilings were not stress-tested. The 8 GB timing trial, actual 200% browser zoom and analyst study remain outstanding.
