**47 tests before, 106 passing after.** Lint, both TypeScript checks and the production build passed. I committed 18 golden file pairs, the expanded test suite, browser automation and the [Stage 4 evidence](<~/joindoctor/evidence/04-test.md>).

**One bug found and fixed in `fcb1fe1`.** SheetJS decoded distinct XLSX IDs containing CRLF and LF to the same text. The regression failed before the fix. JoinDoctor now rejects affected workbooks and recommends UTF-8 CSV, even when the sequence appears outside the selected ID column.

| Criterion | Result |
|---|---|
| T01 · Key ranking | Pass · 10 of 10 correct first choices |
| T02 · Findings | Pass · All 14 scoped findings |
| T03 · Combined fixes | Pass |
| T04 · Placeholders | Pass |
| T05 · Duplicates | Pass |
| T06 · Risky cleanup | Pass |
| T07 · Row accounting and Undo | Pass |
| T08 · Input and export | Pass · All four format combinations |
| T09 · Offline production workflow | Pass · Zero network requests after readiness |
| T10 · 8 GB laptop trial | Not run · This machine has about 16 GB RAM |
| T11 · Analyst study | Not run · No participants available |

The 50,000-row pair reached the report in **2.79 seconds** in Node. Export took **5.30 seconds**, and peak process memory was **1.80 GiB**. The workbook read back successfully, but its 21.37 MB size exceeded JoinDoctor’s 12 MiB input limit. Chrome Cancel took **122 ms**.

I simulated the 200% layout with a 640 × 360 viewport and scale factor 2. Native browser zoom and the full XLSX expansion and aggregate export ceilings remain unverified. The first clean install succeeded. Windows locked `esbuild.exe` during a repeat, so I restored dependencies from cache and reran the checks successfully.