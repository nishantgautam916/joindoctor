## Stage 3 complete

JoinDoctor v1 is implemented in **12 local commits**, ending at `2d3610c`.

### Implemented

- Vite, strict TypeScript, Vitest, ESLint and committed lockfile.
- All 14 findings, six normalization rules, key suggestions and both row-accounting invariants.
- CSV and XLSX readers, dedicated web worker and keyboard-accessible UI.
- Fix previews, loss acknowledgement, partner-switch blocking, approval and undo.
- Five-sheet XLSX audit export.
- Two synthetic 40-row samples triggering **12 distinct findings**, with one-click loading.

### Verification

| Check | Result |
|---|---|
| Clean installation | Passed |
| Vitest | **47/47 passed** |
| All 64 fix combinations | Passed |
| 1,000 generated cases | Passed |
| ESLint | Passed |
| TypeScript and production build | Passed |
| Offline browser workflow | Passed, zero HTTP attempts after readiness |
| Workbook read-back | Passed for all four input combinations |

**Production output:** 574,966 bytes, or 192,008 bytes individually gzipped.

### Deviations from plan

1. Introduced provisional input, workbook expansion and export limits pending performance trials.
2. Rejected certain ambiguous CSV dialects and complex XLSX packages for safety.
3. Used asynchronous reader and worker interfaces for bounded decompression.
4. Embedded samples and worker code for offline availability. This produces a Vite bundle-size warning.
5. Used an explicit placeholder-list preview and split lengthy finding references across workbook rows.

All decisions and exact limits are recorded in [docs/03-build-notes.md](docs/03-build-notes.md).

### Remaining work

The full Stage 4 acceptance suite, documented 8 GB laptop benchmark, five-analyst study, independent review, deployment and CI remain outstanding.

Verification evidence is in [evidence/03-build.md](evidence/03-build.md). The pre-existing untracked session message remains untouched.

Run locally with `npm run dev`.