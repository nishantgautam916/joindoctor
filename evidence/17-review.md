# Combined review evidence

28–29 December 2026 · Local branch `v1.1-merge` · [Findings and disposition](../docs/17-review.md) · [v1.1 trace](../docs/12-v1.1-review.md)

The input was `git diff main..e1c1134` from `994a92e`, 90 changed files. `519cc05` recorded the [combined prompt](../prompts/17-combined-review.md) and [previous handoff](sessions/16-v1.2-test.last-message.md). No push, deployment or real export. Only one heavy command ran at a time. After an account-limit interruption following `cfa2268` I confirmed the pending files were the archive and table readers and the worksheet tests. I ran the checks again before committing the date fix.

## Failure first

The regression cases were run normally against the unfixed code first. To keep the separate reproduction commits runnable as required by the earlier brief, only those failing assertions used Vitest’s `test.fails` in the test-only revisions. Each fix removed those markers. Expected failures in the table are listed separately from passes. No expected-failure or skip markers remain in the final tests.

| Revision or working change | Observed result | Evidence |
| --- | --- | --- |
| Incoming `e1c1134` | 210 passed across 24 files. Lint and both TypeScript checks passed. Vite reported 640.70 kB JS, 215.10 kB gzip. | Baseline production Chrome had 0 monitored requests and failures, 20 local Blobs, Excel 16 read-only checks and a 96 ms cancellation at 3,000 rows per side. |
| `7f12026` | Four ordinary failures, 23 other worksheet tests passed. Suite with markers had 210 passes and 4 expected failures. | [Worksheet XML cases](../tests/worksheet.test.ts) with a split value, duplicate values, a commented cell and a spaced end tag. |
| `0c99e24` | 214 passed. | The four unsafe cases now fail import with a fidelity error. |
| `160f96d` | Reproduced changing widths before fixing them. The check with the width fix included another two pending literal regressions marked as expected failures, giving 215 passes and 2 expected failures. | [CSV regression](../tests/decimal-ledger.test.ts) plus the independent diagnostic below. Only the width fix and its test were committed here. |
| `226cb44` | Four ordinary failures, then 215 passes and 4 expected failures. | [Output](../tests/output.test.ts) and [missing text](../tests/lookup.test.ts). Literal next to CR, escaped length, isolated surrogate and fallback length. |
| `cca9f84` | 219 passed. | Shared encoder and budgets. |
| `cfa2268` | Five ordinary failures, 28 other worksheet tests passed. Suite with markers had 220 passes and 5 expected failures. | [Styles](../tests/worksheet.test.ts) lines 173–206. Each case produced a pair and a numeric payment. Conventional date control passed. |
| `2ae1648` | 225 passed after restart. JS 641.87 kB, 215.54 kB gzip. | Style reference and parsed style-list checks. |
| `209ca4e` | Before correction, four audit-label failures, one draft-label failure and one incomplete-action failure. The new shared-key and decimal XML cases passed. After correction all 31 focused tests passed, then **228 tests in 24 files** passed in 27.05 s. | [Directional](../tests/directional.test.ts), [groups](../tests/groups.test.ts), [session](../tests/session.test.ts), [sharing](../tests/sharing.test.ts). |

For each reproduction and fix above, lint, the one-worker suite and the type-checked production build were run sequentially. The final run used the same commands on the code committed as `209ca4e`.

```powershell
npm run lint
npm test -- --maxWorkers=1 --no-file-parallelism
npm run build
```

ESLint passed. Vitest 4.1.12 had 228 ordinary passes. Engine and project TypeScript passed. Vite 7.3.8 emitted 642,175 bytes of JavaScript (215.68 kB gzip), 11.65 kB CSS and 2.12 kB HTML. The large-script warning remains. The final script was about 1.48 kB larger than the incoming review build.

## Undo isolation

The ordinary ledger check compares complete bytes after Undo and again after an immediate save, for CSV and XLSX. I also compared the first Summary column before and after a synthetic unrelated styled read. Without that read the byte comparison returned 0. With the read the unfixed exporter differed. Specifying width 8.71484375 in that workbook changed the inferred maximum digit width, and Summary moved from 48.83203125 to 48.71484375. The [regression](../tests/decimal-ledger.test.ts) compares the entire column section and the bytes after the fix.

An additional in-memory Node diagnostic loaded the session via Vite. The main CSV contained A, A, B. The lookup CSV contained A with grouped text 1,200 and plain 1.20 and B with 0.1 and 0.2. I simulated the clock at 1 February 2001, immediately before and after the 2026 year boundary and 29 February 2032. At each time I previewed and approved formatted amounts, read the changed file, undid and saved twice. All eight comparisons to the initial 19,918-byte workbook matched, including unpacked part contents. Zero instrumented random calls during those cycles. This narrows the possibilities without identifying the missing original failure.

## Offline production and desktop read-back

```powershell
$env:JOINDOCTOR_SMALL='1'
$env:JOINDOCTOR_EXCEL='1'
node tests/production.mjs
```

[Chrome harness](../tests/production.mjs) on Chrome 159.0.8154.113, local built site, disposable profile. The app reached goal selection before HTTP and HTTPS were blocked. Page and worker monitoring then recorded **0 network requests, 20 local Blob events and 0 failures**. Calculation cancellation took **32 ms** at 3,000 rows per side. Cancelling a pending audit returned to an empty session. Reload returned to goal selection.

The run checked keyboard controls and focus, preview pagination, goal changes, dirty edits, replacement, error recovery, literal text, storage, URL handling, revocation, all sample results and comparison with downloaded rows. File assignment used browser automation. At 320 CSS pixels it emulated forced colours and reduced motion. The [contrast table](../docs/17-review.md) is a separate calculation from the CSS values.

SheetJS read the 20 downloads. The package check searched uncompressed parts for formula tags, external targets, hostname and common absolute paths. [Excel 16.0 automation](../tests/verify-excel.ps1) opened 20 read-only on Summary with repair mode off, including the nine named cases and eleven additional files. It checked XML and relationships, styles, panes and filters, with cell, sum and actual filtering checks on selected named workbooks. Alerts were suppressed. This does not establish that every possible dialog, wrapping or sorting scenario is safe.

## Reduced measurement

Ran `node tests/measure.mjs` with `JOINDOCTOR_SMALL=1` after the desktop run. [Harness](../tests/measure.mjs) observations from one local Node process follow.

| Work | Result |
| --- | --- |
| 3,000 decimal tokens | 4 ms |
| One shared group, calculation and preview | 12 ms and 16 ms |
| 3,000 groups, calculation and preview | 22 ms and 21 ms |
| 3,000 shared pairs, keep-main and keep-lookup projections | 28 ms and 22 ms |
| 3,000-pair report, audit export and read-back | 226 ms, 437 ms and 303 ms |
| Audit workbook | 1,564,628 bytes, reimport succeeded |
| Single-column XLSX preflight and import | 26 ms |
| Process peak RSS including the harness | 352,388 KiB |

## Final checks on the review files

A second sequential lint, one-worker suite and build passed with 228 tests in 27.46 s and the same emitted asset names and sizes. I checked 307 repository-relative Markdown links in 33 changed or new Markdown files against the working tree, including the heading fragment. No target was missing. Existing external URLs were outside the local check. No machine name, account folder, home directory or common absolute path pattern was found in those 33 files. A separate identity scan covered the tracked README, docs and evidence. The older generated evidence pack contains quoted redaction examples and escaped command text. I left that historical archive unchanged.

No clean installation, 50,000-row rerun, independent XML schema validation, maximum package or output stress, browser-worker peak measurement, native picker or zoom trial, screen-reader or participant test, manual Excel visual or sorting check, target laptop trial or live-site test was performed in this review.
