# Stage 3 verification

27 December 2026 · Code through `f06ad04` · synthetic inputs only

## Environment and checks

Windows 10.0.26300, Intel Core Ultra 7 155H, approximately 15 GiB available physical memory reported by Node. Node 24.14.1, npm 11.11.0, TypeScript 5.9.3, Vite 7.3.8, Vitest 4.1.12, ESLint 10.17.0, Papa Parse 5.7.2, SheetJS CE 0.20.3. The browser smoke test used an isolated headless Chrome 159.0.8154.113 session, local Playwright and openpyxl for independent workbook inspection.

| Check | Result |
| --- | --- |
| Clean `npm ci --no-audit --no-fund` | Passed with 139 packages installed |
| `npm test` | 47 passed across 8 files |
| `npm run lint` | Passed |
| `npm run build` | Both strict checks and Vite passed. The inline script exceeds the 500 kB warning threshold. |
| `git diff --check` across Stage 3 code | Passed |

All code commits followed passing test, lint and build runs. Generated output and the existing untracked session message were excluded from the commits.

## Contract evidence

- Both row partitions were checked for all 64 switch combinations with and without the default placeholder list. The tests check wrong partners, simultaneous loss and gain, blocked partner switches, stale approval, explicit loss acknowledgement and two undos.
- A separate slow enumeration checked 1,000 small generated jobs with seed 314159. Reversing input order with IDs fixed and exchanging sides preserved the expected pair identities.
- Positive coverage includes all 14 findings. The sample pair has 40 rows on each side, 22 baseline exact pairs and 12 distinct codes across the report and its probes. Tests include the 200 by 300 placeholder case, mixed causes, conflicting duplicates, ties and tentative ranking.
- All four input format combinations passed five-sheet workbook read-back. Checks include leading zeros, long text IDs, formula-like strings, literal Excel escapes, entity-like text, unsafe XLSX keys, stale results and output refusal. Errors for malformed or oversized input were exercised.

## Production smoke test

Served only `dist/` on loopback under `/joindoctor/`. After initial readiness, switched the browser context offline and counted HTTP(S) attempts until deliberate reload. At 1280 × 720, a keyboard path using Tab, Space and Enter selected samples, confirmed columns, previewed a loss, acknowledged it, applied and undid the change. Checked row drill-down, focus return, baseline download and workbook contents.

At 640 × 360, checked malformed CSV recovery, a valid CSV and XLSX pair, inert script-like content, case cleanup and a second download. The independent reader found the five sheets, correct tested pair counts and no formula or hyperlink cells. The input, report and preview also fit at 200% CSS zoom. A list edit disabled approval and download. Cancellation, reset and worker restart completed offline.

The browser observed zero HTTP(S) attempts between readiness and reload, zero console messages and zero page errors. Local and session storage were empty, no IndexedDB databases were present and the page URL was unchanged. Re-enabled networking for reload, which loaded the three static assets and started empty. No screenshots or source data were saved as evidence.

One exploratory run on this machine reached the report in 1.33 seconds with two generated 25,000 × 10 CSVs. A separate sample cancellation and restart took 0.032 seconds. These observations used the earlier Stage 3 build before final hardening and do not establish T10.

## Output

| Artifact | Bytes |
| --- | ---: |
| HTML | 1,816 |
| CSS | 7,591 |
| JavaScript including the worker, parsers and embedded samples | 563,244 |
| Two public CSV copies | 2,315 |
| All of dist | 574,966 |
| Sum of individually gzipped files | 192,008 |

## Outstanding release checks

Stage 4 still needs the full T01 labelled set, positive, near-miss and boundary matrices in both directions for each finding, the full file fixture and limit suites, broader offline and accessibility trials including actual browser zoom, and the documented T10 five-run 8 GB benchmark with peak memory, XLSX expansion and export timing. T11 requires five analysts and was not run. Independent review, analyst documentation, publication and CI belong to later stages.
