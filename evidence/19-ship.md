# Session 19 ? v1.2 live verification

On 29 December 2026 the author merged PR #2 with 45 commits from `v1.1-merge` into `main` as `d575745` and kept the branch. At the author's `@codex review` request, the connector reported ?Codex Review: Didn't find any major issues.? for `6be514f`. All pull request checks passed. The author reported successful post-merge CI run `52459345067` and Deploy JoinDoctor run `52459345003`.

The local history confirmed the 45 commits and both merge parents. The [release procedure](../docs/07-ship.md#v12-rollback) records how to revert the merge and compare the result with the previous verified Pages build at `c957e60`.

## Build and deployed assets

**Pass.** I ran `npm run build` with the installed dependencies after committing the [prompt](../prompts/19-ship-live-verification.md) and the [documentation handoff](sessions/18-document.last-message.md). The build inputs matched `d575745`. Both TypeScript checks and Vite passed. Vite warned that the JavaScript chunk exceeded 500 kB.

I fetched the live page and the linked assets over HTTPS and compared the bytes with the fresh build. The [production check](../tests/production.mjs) now compares SHA-256 before launching Chrome. Each digest below matched locally and live.

| File | HTTP | Bytes | SHA-256 |
| --- | ---: | ---: | --- |
| Page (`index.html`) | 200 | 2,116 | `6571062318f3c932c6900eb760c0c646b09eef0900297f91d0714d8ef5467f49` |
| `assets/index-DZgqBj15.js` | 200 | 642,175 | `5739d2e4a64e156750a49c7872527fe52c40d9a780c298b59062e7a58cde4b17` |
| `assets/index-RQ0jMTJ_.css` | 200 | 11,653 | `0ee6424cf4cec32e5b98ed3ef2d8d89439f304ab7c13945a81a963027ed3d2ae` |

## Live browser and workbooks

**Pass.** With `JOINDOCTOR_SMALL=1`, `node tests/production.mjs --live` exited 0 in fresh headless Chrome 159.0.8154.113. After readiness, the test blocked HTTP and HTTPS and emulated offline operation. It recorded **0 network requests, 20 local Blob events, 21 completed downloads and 0 logged failures**. It restored network access for the final uncached reload.

Each sample journey used **Try with sample data** and confirmed **Order ID** and **Reference** for 40 rows per file. SheetJS read each download back. The checks compared visible previews, counts and source balances with workbook cells. The matched-only journey also compared all 80 displayed source records with the audit ledgers. Package checks covered formulas, external relationships, styles, frozen headers and filters.

| Goal or result | Verified page and workbook results |
| --- | --- |
| Find unmatched rows | 24 pairs, 16 unmatched main rows, 17 unmatched lookup rows. Each source ledger held 40 records. |
| Matched rows only | 24 pairs and 33 exceptions. Trim gave 25 pairs and 31 exceptions. Undo restored 24 and 33. |
| Keep every main-file row | 40 rows, 24 pairs and 33 exceptions. |
| Keep every lookup-file row | 40 rows, 24 pairs and 33 exceptions. |
| Keep everything | 56 rows, comprising 26 pairs and 30 unpaired rows. |
| Bring over columns | 40 rows, 24 pairs and 33 exceptions. Main records 32 and 33 shared lookup record 33. Record 31 had blank lookup fields. |
| Sum and count | 25 IDs, 28 contributions and zero withheld groups. By ID totaled 440. Repeated main displays totaled 528. Trim gave 26 IDs, 29 contributions and 468. Undo restored 25, 28 and 440. |
| Count rows only | 25 IDs, 28 counted lookup rows and four repeated main rows. |

**Corrected sample expectations.** The [walkthrough](../docs/18-walkthrough-v1.2.md) carried forward the first release's 22 single-occurrence pairs. The current audit allows a shared lookup row. It showed 24 exact main rows and 23 exact lookup rows. Excluded counts were 4 and 3, ambiguous counts 3 and 5, and nine rows on each side had no eligible partner. Trim kept 24 pairs, recovered one, put zero at risk and left 15 and 16 unresolved. Apply reached 25 and Undo restored 24.

**Pass.** Keyboard navigation, storage checks, reset, cancellation with 3,000 rows per side, restart and reload to empty goal selection passed. The test also exercised synthetic XLSX and CSV inputs, formatted amounts and partial totals, forced colours, reduced motion and a 320 CSS pixel viewport.

## Final checks and limitations

- **Pass** for `npm run lint` after declaring the two globals used by the new asset check. `npm test -- --maxWorkers=1 --no-file-parallelism` initially passed 228 tests across 24 files.
- **Earlier failed checks** involved the new assertions. The shell altered a text separator, the preview expectation counted unresolved rows before recovery, and the Summary comparison included a padded blank cell. The successful run used corrected assertions. The final lint edit bound the same global objects explicitly.
- **Not run** for a fresh dependency install, native Excel inspection, screen-reader testing, native zoom, 50,000-row cancellation, performance measurements and an actual rollback. The GitHub review and run statuses came from the author.
- The [weekly replacement prompt](../docs/08-automation.md#replacement-prompt) adds the local production browser check. The author needs to paste it into the scheduled task in Codex. The task itself was not run or edited here.
- **Evidence pack**. The first `npm run evidence` stopped before writing. A quoted search pattern contained the account folder prefix before its first space. I added redaction for that prefix and retained the rejection check for any remaining identifier. Lint passed again and the suite passed **229 tests across 24 files**, including the new regression test.
- The [evidence pack](CODEX_EVIDENCE_PACK.md) is generated and checked after this record so it can include the release commit. The generator reports its byte and session counts. [Evidence index](README.md)
