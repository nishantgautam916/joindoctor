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

## Continuous integration and deployment

`.github/workflows/ci.yml` runs for every push and pull request. It installs the committed dependency tree with `npm ci`, then runs lint, the single-worker test suite, and the type-checked production build. Actions are pinned to full commit hashes, and the job has read-only repository access with npm dependency caching.

`.github/workflows/deploy.yml` is the only deployment workflow. It runs on pushes to `main` and manual runs from `main`. Its build job repeats the required checks and uploads only `dist/`. The deploy job requires that build to pass and publishes the Pages artifact. CI never deploys.

For pull requests, the author will use GitHub's **@codex review** action after the change and CI checks are ready. Resolve actionable review findings, rerun checks, and request another review when code changes materially.

## Pull request review

Codex reviewed PR #1 on GitHub via `@codex review` at `1afe5bc`. The review raised one P2 finding about failed commands reported as successful. The commit `stage(8): take nested exit status in evidence pack (Codex PR review finding)` fixes it by recording each shell exit code or `unknown` when the result is missing.

After the fix at `ea9138d`, Codex reviewed [PR #1](https://github.com/nishantgautam916/joindoctor/pull/1) again and reported "Didn't find any major issues". The pull request merged into `main` with merge commit `c957e60`.

## Weekly Codex scheduled task

The author created **JoinDoctor weekly maintenance check** in the Codex app with the exact prompt below. The trigger is **Schedule** and the repeat setting is **Weekly** on Mondays at **11:00 AM India Time**. The first scheduled run is **Monday, 4 January 2027**. The task uses the repository workspace and network access for the vendor page check.

Exact prompt:

> In the JoinDoctor repository, run `npm ci`, `npm run lint`, `npm test -- --maxWorkers=1 --no-file-parallelism`, and `npm run build`, one heavy command at a time. Inspect the pinned `xlsx` dependency in package.json and package-lock.json, then check the official SheetJS vendor release and security/advisory pages for a newer release or advisory relevant to the pinned version. Do not change dependencies or source files. Write a short dated maintenance report with the commit checked, each command and pass/fail result, vendor page URLs and check date, whether a newer release or advisory was found, and any follow-up recommendation. If a check fails, include the failing command and a concise sanitized error summary. Do not include source data, credentials, tokens, or raw user file contents.

Expected output: a short dated report containing the repository revision, four check results, SheetJS vendor links and findings, and any follow-up action.
