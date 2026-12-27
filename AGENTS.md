# Working on JoinDoctor

## Purpose

Help an analyst reconcile two local CSV or XLSX exports by a confirmed ID.
Before any fix, show the rows it would recover, the pairs at risk and the rows needing a decision.
Export an auditable result that accounts for every source row on both sides.

## Start here

- Read `docs/01-understand.md` for evidence and stable finding IDs, then `docs/02-plan.md` for v1 decisions.
- `prompts/` contains stage briefs. `evidence/` contains session records and verification results.
- Follow the current stage brief. Each stage gets its own Codex session.
- Keep these agreements current when the layout, scripts or contracts change.

## Layout and commands

Stage 3 introduced the local build. See `docs/03-build-notes.md` for reader limits and implementation decisions.
See `docs/05-review.md` for the stricter XLSX checks, J05/J06 eligibility and the distinction between affected rows and totals across a proposal.

- `src/engine/` holds pure TypeScript for projection, ranking, matching, simulation and findings.
- `src/io/` reads local inputs and writes the audit workbook.
- `src/worker.ts` queues jobs. `src/session.ts` owns the worker’s in-memory run, `src/details.ts` pages results and `src/protocol.ts` defines messages.
- `src/ui.ts` handles the page and downloads. `src/view/` builds the native controls and evidence tables.
- `tests/` holds Vitest tests. `tests/fixtures/` holds synthetic table builders. `public/samples/` contains the two invented CSV exports embedded at build time.
- `dist/` is generated output for GitHub Pages. Never publish the repository as the site.

| Task | Command |
| --- | --- |
| Install from the committed lockfile | `npm ci` |
| Run Vite locally | `npm run dev` |
| Run Vitest once | `npm test` |
| Lint with ESLint | `npm run lint` |
| Type-check and build | `npm run build` |
| Exercise the built site offline in Chrome | `node tests/production.mjs` |

On a low-memory machine run `npm test -- --maxWorkers=1 --no-file-parallelism` and each subsequent check separately. In PowerShell, set `$env:JOINDOCTOR_SMALL='1'` before the Chrome check to reduce the cancellation fixture to 3,000 rows per side.

Use `npm install` when creating or deliberately updating the lockfile. Commit `package-lock.json`.

## Privacy and safety

- File contents live only in volatile memory during a run. Never log, persist, upload or transmit them.
- Apply the same rule to filenames, headers, derived values, parser errors and screenshots.
- No accounts, analytics, third-party requests, remote assets, browser storage or data in URLs.
- Bundle all assets locally. The entire workflow must work with networking blocked after initial load.
- Only the user's explicit local download may save a result. Keep originals untouched.
- Reset clears the run and releases resources. Never restore file data after reload.
- Use synthetic fixtures and examples. Never add real exports or sensitive data to Git or CI.
- Render input as text. Write input-derived workbook cells as literal strings. Never run formulas or macros.

## Coding agreements

- Use strict TypeScript, named exports, small functions, explicit types at module boundaries and stable J IDs.
- Keep Papa Parse and SheetJS CE as the only runtime packages. Use native HTML and browser APIs.
- Keep `src/engine/` deterministic and free of DOM, worker APIs, I/O, parsing libraries and mutable globals.
- Pass plain data and explicit settings. Never mutate inputs or rely on clocks, random values or system locale.
- Keep original types and source row IDs. Recompute each proposal from originals in the documented order.
- Treat key suggestions as advice. Require confirmation, preview every fix and export only approved results.
- Prefer native keyboard controls, visible focus, plain explanations and explicit counts on each side.

## Row accounting

- Each source ID occurs once per snapshot. Match only eligible, unique 1:1 groups.
- For J05 and J06, also check for visually empty IDs and configured placeholders hidden by controls or Unicode default-ignorable characters. Never use the stripped check value as a match key.
- Per side, input rows = exact pairs + cleaned pairs + excluded rows + ambiguous rows + that side's only rows.
- Require reciprocal partners. Never pick a first hit, multiply rows or silently deduplicate.
- Compare proposed pairs to the last approved pairs by row IDs. Preserve the original exact baseline.
- Per side, input rows = kept + at risk + recovered + unresolved. These change labels are disjoint.
- Block partner switches and require acknowledgement before dropping pairs. Findings may overlap.
- Verify ID sets and counts before approval and export. Stop on any discrepancy or truncation.

## Adding a detector

1. Check the stage scope and taxonomy. Reuse the stable ID or document a new ID and its limits.
2. Add synthetic positive, negative and boundary tests with exact row IDs and expected partner changes.
3. Implement a pure detector in `src/engine/`. Register it in `diagnose` and update the typed finding list.
4. For a new rule, specify order and eligibility, trace changes and simulate both sides through the shared matcher.
5. Cover duplicate groups, collisions, exclusions, reverse inputs, combinations and undo. Verify both partitions.
6. Connect the explanation, affected rows and next action to the report and export. Update fixtures and docs.

## Definition of done

- [ ] The stage deliverable meets its brief. Record checks, limitations and unrun tests honestly.
- [ ] For code changes, lint, tests and type-checked production build pass from a clean install.
- [ ] For engine changes, verify both partitions, golden pairs and generated cases.
- [ ] For workflow changes, verify keyboard use, offline operation, reset and workbook read-back.
- [ ] Check the staged diff for private data, generated files and unrelated changes.
- [ ] Use `stage(n): summary` with the actual stage number, for example `stage(3): build fix previews`.
