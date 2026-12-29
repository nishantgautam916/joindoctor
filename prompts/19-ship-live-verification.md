# Versions 1.1 and 1.2: SHIP — live verification and final evidence  (model: gpt-6.2-sol, effort: high — as chosen in docs/13-v1.2-plan.md, task "18 · Ship")

Why this model and effort: this is mechanical verification with real consequences if a step is skipped — fetching the deployed assets, driving every goal's download in a headless browser, and reading each workbook back. The fast coding model at high effort does this reliably; no design judgment is needed.

You are on `main` at merge commit `d575745` ("Merge pull request #2 from nishantgautam916/v1.1-merge"). Read `AGENTS.md`, `docs/07-ship.md`, `evidence/07-ship.md` and `docs/08-automation.md` for how the first release was verified. Commit directly on `main`; your first commit must include this prompt file and the modified `evidence/sessions/18-document.last-message.md`. You cannot push; the author pushes.

Facts for the record (from the author's GitHub page and `gh`, 29 December 2026):
- Pull request #2, 45 commits from `v1.1-merge` into `main`. The author commented `@codex review`; the Codex connector replied "Codex Review: Didn't find any major issues." for reviewed commit `6be514f`. All checks passed. Merged with a merge commit, branch kept.
- After the merge: CI run 52459345067 succeeded; Deploy JoinDoctor run 52459345003 succeeded.
- Live URL: https://nishantgautam916.github.io/joindoctor/

Do:
1. Live verification with `tests/production.mjs --live` (extend it if it does not yet cover every goal): the page, JS and CSS return 200 and their SHA-256 match a fresh local `npm run build` of this commit; from "Try with sample data", every goal and each of the four merge results reaches its download, the workbook reads back equal to the page, and the expected sample counts in the docs hold; zero network requests after readiness. If the live site and the local build differ, stop and report exactly what differs.
2. Record the results in `evidence/19-ship.md` (pass / fail / not run, with evidence) and update `docs/07-ship.md` and `docs/08-automation.md` with the v1.2 release: PR #2, the review outcome, the two workflow runs, and the rollback step.
3. Update the weekly scheduled-task prompt text recorded in `docs/08-automation.md` if it no longer describes the app (it should now check every goal). Say clearly in your reply whether the author needs to paste a new prompt into the Codex app.
4. Regenerate the evidence pack with `npm run evidence`, confirm its self-check passes, and commit it last. State its size and session count. Note in `evidence/README.md` that this session's own closing summary cannot be inside the pack it generated.
5. Run lint and tests once at the end (one heavy command at a time; memory is short).

Commit as `v1.2(ship): summary`. Repository-relative links only; no absolute paths or machine names anywhere. Reply with each check's result, the pack's size and session count, whether the scheduled-task prompt changed, and anything not verified.
