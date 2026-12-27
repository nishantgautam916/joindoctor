# JoinDoctor build notes

Stage 3 of 8 · 27 December 2026

The local application runs from a relative Vite base. Use `npm ci`, then `npm run dev` for development. Serve only the contents of `dist/` for production checks. The [verification record](../evidence/03-build.md) separates build evidence from the remaining release trials.

Two runtime dependencies are locked. Papa Parse reads CSV fields. SheetJS CE reads workbook metadata and writes the five audit sheets. The lockfile pins [the official SheetJS 0.20.3 distribution](https://docs.sheetjs.com/docs/getting-started/installation/nodejs/) and records its SHA-512 integrity.

The engine has a separate ECMAScript-only TypeScript check. The worker owns the input buffers, parsed tables, ranking, baseline, approved policies and current proposal. The page receives source previews, counts, examples and up to 50 requested rows per page. Replacing an input clears its previous table even if the replacement is rejected. Cancel and Reset terminate the worker.

## Deviations from plan

The plan left several implementation choices open. The following choices constrain v1.

1. **Provisional budgets.** To bound work before the laptop trials, limit each input to 12 MiB, each selected table to 400,000 cells, 128 columns and 50,001 records including its header. CSV scan limits include the preamble. XLSX preflight allows up to 512 ZIP entries, 40 MiB expanded and 800,000 worksheet cell tags across the workbook. The selected XLSX data rows allow 24 million combined stored, formula and display characters. An audit allows 2.4 million cells and 32 million text characters in total, with Excel limits of 1,048,576 rows, 16,384 columns and 32,767 characters per field. The field limit also applies after escaping literal Excel escape sequences. A wide accepted input can still exceed output limits. The app refuses that download and keeps the approved result.
2. **Conservative input support.** CSV requires consistent record terminators, strict quotes and no NUL characters. This avoids silently merging records and treating UTF-16 as UTF-8. XLSX accepts standard, unencrypted single-volume packages with stored or deflated entries. The reader rejects ZIP64, duplicate entry names, binary parts, macro content and multi-cell hyperlink ranges. These checks avoid unsafe expansion and ambiguous parsing, but can reject a benign workbook with embedded objects or range links. Save a plain worksheet or CSV in that case.
3. **Asynchronous boundaries.** Inspection, reading and worker handling return promises so native streaming decompression can verify actual expansion before SheetJS parses a workbook. Deflated workbooks need browser support for `DecompressionStream('deflate-raw')`. The session and paged views are separate modules to allow Node tests without browser globals. Requests carry a sequence number and approval also carries the preview revision. The worker recalculates approved findings on export.
4. **Samples and offline startup.** The build embeds the contents of both public sample files and the worker in the initial script. This duplicates the small public CSVs and produces Vite’s large-chunk warning. It avoids fetching anything when using samples or restarting offline. The sample button accepts the two known sample ranges and opens key selection. The analyst still confirms the columns. Uploaded files always require table confirmation.
5. **Editing and audit presentation.** A placeholder occupies one line. Editing the list locks approval and download until the list is previewed or discarded, avoiding recomputation on every keystroke. Switches preview immediately. Finding references continue on another workbook row after 2,000 IDs so a single cell cannot overflow. The output uses escaped shared strings to preserve literal Excel escape syntax and XML-like text.

The six rule order, default exclusions, fourteen J codes, explicit approval, switch blocking and both accounting partitions follow the plan. No deployment or automation is included.
