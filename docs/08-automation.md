# Stage 8 automation

## Version 1.1 and 1.2 sessions

The later sessions continued the local branch. Two sessions were interrupted by usage limits: the v1.1 review (session 12) was postponed so the combined review could cover both versions, and the combined review (session 17) resumed after its interruption. The v1.2 plan labels the document task 17; prompt 15 was used for the author's build amendments, so prompt/session numbering after that point is one higher.

| Session | Model / effort | Purpose |
|---|---|---|
| 9 · v1.1 plan | gpt-6.3-astra / high | Plan the move from diagnosis to merge results. |
| 10 · v1.1 build | gpt-6.3-astra / xhigh | Implement both v1.1 merge formats and audit. |
| 11 · v1.1 test | gpt-6.2-sol / high | Test merge accounting, formats and workbook safety. |
| 12 · v1.1 review | gpt-6.3-astra / xhigh | Begin independent review; postponed after usage-limit interruption. |
| 13 · v1.2 plan | gpt-6.3-astra / high | Plan goal-first flow, lookups and per-ID totals. |
| 14 · v1.2 build | gpt-6.3-astra / xhigh | Build the v1.2 goals and first join behavior. |
| 15 · v1.2 build amendments | gpt-6.3-astra / high | Add shared partners, partial totals and formatted-number opt-in. |
| 16 · v1.2 test | gpt-6.2-sol / high | Test the amended v1.2 behavior. |
| 17 · combined review | gpt-6.3-astra / xhigh | Review v1.1 and v1.2 together and fix findings. |
| 18 · document | gpt-6-luna / medium | Rewrite public documentation from verified behavior. |
| 19 · ship | gpt-6.2-sol / high | Verify the deployed v1.2 build and sample downloads. |

## Continuous integration and deployment

`.github/workflows/ci.yml` runs for every push and pull request. It installs the committed dependency tree with `npm ci`, then runs lint, the single-worker test suite, and the type-checked production build. Actions are pinned to full commit hashes, and the job has read-only repository access with npm dependency caching.

`.github/workflows/deploy.yml` is the only deployment workflow. It runs on pushes to `main` and manual runs from `main`. Its build job repeats the required checks and uploads only `dist/`. The deploy job requires that build to pass and publishes the Pages artifact. CI never deploys.

For pull requests, the author will use GitHub's **@codex review** action after the change and CI checks are ready. Resolve actionable review findings, rerun checks, and request another review when code changes materially.

## Pull request review

Codex reviewed PR #1 on GitHub via `@codex review` at `1afe5bc`. The review raised one P2 finding about failed commands reported as successful. The commit `stage(8): take nested exit status in evidence pack (Codex PR review finding)` fixes it by recording each shell exit code or `unknown` when the result is missing.

After the fix at `ea9138d`, Codex reviewed [PR #1](https://github.com/nishantgautam916/joindoctor/pull/1) again and reported "Didn't find any major issues". The pull request merged into `main` with merge commit `c957e60`.

## PR #2 and the v1.2 release

On 29 December 2026 the author merged PR #2 with 45 commits from `v1.1-merge` into `main` as `d575745` and kept the branch. At the author's `@codex review` request, the connector reported “Codex Review: Didn't find any major issues.” for `6be514f`. All pull request checks passed. The author reported successful post-merge CI run `52459345067` and Deploy JoinDoctor run `52459345003`. [Release evidence](../evidence/19-ship.md)

To roll back v1.2, verify that `d575745` has first parent `994a92e` and second parent `6be514f`. Revert the merge with `git revert -m 1 d575745` through review on `main`. Check the resulting build against the previous verified Pages release `c957e60`, then verify the new deployment. [Rollback procedure](07-ship.md#rollback)

## Weekly Codex scheduled task

The author created **JoinDoctor weekly maintenance check** in the Codex app for Mondays at **11:00 AM India Time**, starting **4 January 2027**. The task uses the repository workspace and network access for the vendor check.

The original prompt covered installation, lint, unit tests, build and SheetJS. The author needs to replace it in the Codex app with the prompt below to add the local browser check for all goals. The [release check](07-ship.md#live-verification-on-29-december-2026) uses `--live` for the deployed site.

### Replacement prompt

> In the JoinDoctor repository, run `npm ci`, `npm run lint`, `npm test -- --maxWorkers=1 --no-file-parallelism`, and `npm run build` one heavy command at a time. After a successful build, set `$env:JOINDOCTOR_SMALL='1'` in PowerShell and run `node tests/production.mjs` against the local build. Use Try with sample data to check Find unmatched rows, all four Merge the two files results, Bring over columns, and Add up values per ID in both Sum and count and Count rows only. Verify each download against the page, the sample counts in docs/18-walkthrough-v1.2.md, and zero network requests during the offline exercise. Inspect the pinned `xlsx` dependency in package.json and package-lock.json, then check the official SheetJS vendor release and security/advisory pages for a newer release or advisory relevant to the pinned version. Do not change dependencies or source files. Write a short dated maintenance report with the commit checked, each command and its pass, fail or not-run result, each goal and workbook result, vendor page URLs and check date, whether a newer release or advisory was found, and any follow-up recommendation. If a check fails, include the failing command and a concise sanitized error summary. Exclude source data, credentials, tokens, raw user file contents, absolute paths and machine names.
