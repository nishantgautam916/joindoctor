# Stage 7 of 8: SHIP  (model: gpt-6.2-sol, effort: medium — chosen in docs/02-plan.md section 7)

Stay on branch `stage-5-review`. Read `AGENTS.md` and `docs/02-plan.md` section 7. Your first commit must include the already-present untracked files `prompts/07-ship.md` and `evidence/sessions/06-document.last-message.md`.

Situation: the GitHub repository will be `nishantgautam916/joindoctor`. It will be created private and made public only at submission time, so GitHub Pages cannot be live yet. The site will be served at `https://nishantgautam916.github.io/joindoctor/`. You cannot push or create repositories from this session; do not try. Prepare everything so that going live is one switch, and prove locally that it will work.

1. Add `.github/workflows/deploy.yml`: on push to `main` (and manual dispatch), do a clean `npm ci`, lint, test, build, then publish only `dist/` to GitHub Pages using the official Pages actions with least-privilege permissions and pinned action versions. Deployment must not run if any check fails.
2. Release rehearsal from a clean checkout: clone this repository's current branch into a temporary folder outside the workspace if the sandbox allows it (otherwise use `git worktree` inside it and say so), run `npm ci`, lint, test and build there, and confirm the result matches a build here.
3. Sub-path rehearsal: serve the built `dist/` under the path `/joindoctor/` on a local port (as Pages will) and run the existing production smoke test against that URL: sample data loads, key confirmed, a fix approved and undone, workbook downloaded and read back, zero network requests after readiness. Fix anything that only breaks under a sub-path.
4. Write `docs/07-ship.md`: the release procedure as a numbered checklist a person can follow (make repository public, enable Pages with source "GitHub Actions", run the deploy workflow, the exact checks to repeat on the live URL), the rollback procedure, what you verified locally with the evidence, and a clearly marked section "Not yet verified: live URL" to be completed after the repository is public.
5. In `README.md`, replace the two "Not recorded" model/effort cells for stages 1 and 2 with the real values, taken from the header line of `prompts/01-understand.md` and `prompts/02-plan.md` (stage 1: gpt-6.3-astra, high, live web search; stage 2: gpt-6.3-astra, xhigh). For the reason column write: stage 1 "Open-ended research with web search, where missing an existing tool would be costly"; stage 2 "Scope and architecture decisions are the most expensive to reverse". Add the stage 7 row details. Leave the live-site line as the placeholder.

The machine is short on memory: run heavy commands one at a time. Commit as `stage(7): summary`; never commit red.

Reply with what was rehearsed and its result, the exact remaining steps to go live, and anything that could still fail on the real Pages host.
