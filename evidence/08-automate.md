# Stage 8 automation evidence

## Result

Added push and pull request CI, the repository `add-detector` skill, the weekly maintenance task definition, and the Codex rollout evidence pack generator with a synthetic parser test. The README stage table now links the stage prompt, automation definition, and evidence pack.

## Checks

- Workflow YAML: both `.github/workflows/ci.yml` and `.github/workflows/deploy.yml` parsed successfully with the installed Python YAML library. `actionlint` was not installed, so its checks were not run.
- Lint: `npm run lint` passed.
- Tests: `npm test -- --maxWorkers=1 --no-file-parallelism` passed, 134 tests across 13 files.
- Build: `npm run build` passed, including both TypeScript checks and Vite production build. Vite emitted its existing large-chunk advisory.
- Evidence parser: the synthetic rollout test passed as part of Vitest. `npm run evidence` generated `evidence/CODEX_EVIDENCE_PACK.md` from 18 matching sessions.

## Limits

Some rollout command calls do not expose a parseable exit code, so these are marked `unknown`. Tool output bodies are omitted. No live GitHub Actions run or deployment was performed. The weekly task definition was written but no schedule was created in the Codex app.

## Stage 8 redaction follow-up

The generator now checks the entire pack for the local folder name and its first hyphen-separated token before writing. It omits approval transcripts and records literal shell commands with their exit status. Eight statuses were unknown. The five corrected session links resolve locally.

The regenerated pack contains 23 sessions and occupies 321,688 bytes. Searches for the previous stack traces and approval transcript markers returned zero matches. The case-insensitive search across tracked files went from 8 to 0 full-name matches and from 98 to 0 first-token matches.

Lint, all 149 tests across 13 files, and the type-checked production build passed. Vite reported its existing large-chunk advisory. The browser production check was skipped because of limited memory.
