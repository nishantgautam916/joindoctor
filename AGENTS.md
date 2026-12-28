# Working on JoinDoctor

## Purpose and source of truth

JoinDoctor compares two local CSV or XLSX tables by confirmed columns. It previews recovered rows, pairs at risk, and rows needing a decision before approval. For v1.1, follow `docs/09-v1.1-plan.md` for the merged workbook and audit report. Both use the same approved pairs.

Read `docs/01-understand.md` for evidence and stable finding IDs, `docs/02-plan.md` for v1 decisions, `docs/03-build-notes.md` for implementation limits, and `docs/05-review.md` for reviewed behavior and residual risks. Follow the current stage brief in `prompts/`; record verified outcomes in `evidence/`. Each stage has its own Codex session.

## Layout and commands

- `src/engine/`: deterministic TypeScript projection, suggestions, matching, simulation and findings.
- `src/io/`: CSV/XLSX reading, archive checks and XLSX audit export.
- `src/worker.ts`, `src/session.ts`, `src/details.ts`, `src/protocol.ts`: worker, in-memory run, paged details and messages.
- `src/ui.ts`, `src/view/`: page workflow, download and native HTML controls/tables.
- `tests/`: Vitest suites, synthetic fixtures, `measure.mjs` and the production Chrome check.
- `public/samples/`: two invented CSV files embedded in the build.
- `dist/`: generated build output. Stage 7 is responsible for publishing only this directory.

| Task | Command |
| --- | --- |
| Install committed dependencies | `npm ci` |
| Run development server | `npm run dev` |
| Run tests once | `npm test` |
| Lint | `npm run lint` |
| Engine type-check, project type-check and production build | `npm run build` |
| Exercise built production site in offline Chrome | `node tests/production.mjs` |
| Measure synthetic large inputs | `node tests/measure.mjs` |

For constrained memory, run `npm test -- --maxWorkers=1 --no-file-parallelism`, then lint, build and any browser check separately. Set `$env:JOINDOCTOR_SMALL='1'` in PowerShell before the production check to use 3,000 rows per side for its cancellation case; otherwise it uses 50,000. Use `npm install` only for deliberate dependency/lockfile updates and commit the lockfile.

## Input and output limits

- Each file: nonempty and at most 12 MiB.
- Each selected table: at most 50,001 records including header, 128 columns and 400,000 cells. CSV scan limits include skipped preamble records.
- CSV: strict UTF-8 with optional initial BOM; comma, semicolon or tab; strict quotes, consistent record endings, no NUL and consistent row widths. CSV values are text.
- XLSX: standard unencrypted, single-volume workbook; stored/deflated ZIP entries; at most 512 entries, 40 MiB expanded package, 800,000 worksheet cell tags across the workbook, and 24 million combined stored/formula/display characters in the selected data rows. Unsupported or uncertain XML/value paths are rejected.
- Each download has its own budget. Enforce Excel row/column limits, 32,767 characters per field, 2.4 million total cells and 32 million total text characters. Refuse oversized output before download.
- A displayed XLSX table includes internal blank and hidden rows through its last value, error or formula cell; trailing formatting alone does not extend it. CSV counts logical records and treats a genuinely empty record as a blank row.

## Privacy and implementation agreements

- Never commit real exports or expose file contents, names, headers, derived values or parser details in logs, URLs, persistent browser storage, network requests or screenshots.
- The reviewed production build bundles assets and samples locally, blocks connections, uses a worker, and writes a result only after explicit download. Reset/cancel clears the current run; reload starts empty. These properties were checked in the production Chrome test, not asserted for browser extensions, OS crash reporting or the user's download destination.
- Treat input as text in the UI and literal strings in XLSX. Never evaluate formulas, macros or input markup. Preserve source row numbers/types and recompute proposals from originals.
- Name each selected file by basename and role (main file or lookup file) throughout the page and workbooks. Map shortened labels to the full names. Keep L/R internal and put plain explanations before stable J references. File names are private presentation data and never identify rows or determine matches.
- Keep `src/engine/` independent of DOM, worker, I/O and parsing libraries. Use native controls, visible focus, source-ordered examples and explicit counts per side.
- Suggestions are advice and require column confirmation. Proposals require preview. Partner switches block approval; dropping approved pairs needs acknowledgement. Export only the approved snapshot.

## Row accounting and detector work

- Match only eligible, unique reciprocal 1:1 groups. Never choose a first hit, multiply rows or deduplicate silently. J05/J06 eligibility also screens Unicode default-ignorable and control characters, but never indexes the stripped screening copy.
- Snapshot buckets per side are exact, cleaned, excluded, ambiguous and that side's only rows. Preview changes per side are kept, at risk, recovered and unresolved. Both partitions must match input row IDs as well as totals. Findings can overlap; their counts and proposal totals must not be summed.
- In the merged workbook, each approved pair contributes one row to Merged and consumes one source ID per file. Every remaining ID appears once in Not merged with one reason and action. Verify emitted partners and disjoint, complete ID sets per file before download. The audit retains each source row once on its own source sheet.
- Compare partners by row IDs against the last approved snapshot; preserve the original exact baseline. Block switches and stale previews. Apply only the checked proposal; Undo rebuilds from originals.
- For detector changes, keep stable J IDs; add synthetic positive, negative and boundary tests with exact row IDs; verify duplicates, collisions, exclusions, reverse inputs, combinations, both partitions, approval and Undo; update report/export explanations and docs.

## Definition of done

- Record the stage result, checks, limitations and unrun work honestly.
- Use repository-relative links in session summaries and evidence files. Never include the absolute home directory path or user folder name. Check links and scan for both before committing.
- For code changes, run lint, tests and type-checked build. For workflow changes, verify keyboard flow, offline operation, reset and workbook read-back as applicable.
- Inspect staged changes for private input, generated output and unrelated edits. Use `stage(n): summary` with the actual stage number.
