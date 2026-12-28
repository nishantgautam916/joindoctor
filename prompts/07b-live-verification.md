# Stage 7 completion: live verification, and final evidence  (model: gpt-6.2-sol, effort: medium — same as stage 7)

You are on branch `main`, which now contains the merged pull request #1 (merge commit `c957e60`). Read `docs/07-ship.md`, section "Not yet verified: live URL", and `docs/08-automation.md`. Your first commit must include this prompt file and the untracked `evidence/sessions/08d-codex-pr-review-fix.last-message.md`. You cannot push; the author pushes.

Facts as of 28 December 2026:
- The repository `nishantgautam916/joindoctor` was made public today. GitHub Pages source is "GitHub Actions". The "Deploy JoinDoctor" workflow was run manually on `main` at commit `c957e60` and succeeded (run 52247364223). Two earlier runs failed only at the publish step because Pages was not yet enabled; record that honestly.
- The site is live at https://nishantgautam916.github.io/joindoctor/
- The author created the weekly scheduled task in the Codex app: name "JoinDoctor weekly maintenance check", trigger Schedule, repeat Weekly, on Monday, 11:00 AM India Time, with the exact prompt from `docs/08-automation.md`. First scheduled run: Monday 4 January 2027.
- Pull request #1 was reviewed twice by Codex on GitHub: at `1afe5bc` (one P2 finding) and at `ea9138d` after the fix ("Didn't find any major issues"), then merged with a merge commit.

Do this:
1. Run the live checks from the release checklist against the live URL: page, script and stylesheet load over HTTPS; then `npm run build` and `node tests/production.mjs --live` (sample loads, key pair confirmed, a fix approved and undone, workbook downloaded and read back, zero network requests after readiness). If the sandbox blocks network access, say exactly what was blocked; do not mark anything verified that you did not observe.
2. Complete `docs/07-ship.md`: fill the live-URL section with what you verified and the evidence, the deployed commit, the workflow run, and the rollback revision. Update `evidence/07-ship.md` likewise.
3. In `README.md`, replace the live-site placeholder with the live URL and make sure the stage table rows for 7 and 8 are complete.
4. In `docs/08-automation.md`, record the scheduled task as created (settings above) and the second Codex review result and merge.
5. Regenerate the evidence pack with `npm run evidence`. Confirm the privacy self-check passes and the pack is under 8 MB.
6. Run lint and tests one at a time. Commit as `stage(7): verify live site and record release`, and if separate, `stage(8): record scheduled task, PR review outcome and final evidence pack`.

If an approval review times out, wait and retry the same command rather than ending the turn. Reply with each live check and its result, the evidence pack size and session count, and the test count.
