# Stage 8 follow-up: fix the finding from the @codex review on pull request #1  (model: gpt-6.2-sol, effort: medium)

Stay on branch `stage-5-review`. Pull request #1 (stage-5-review into main) was reviewed by Codex on GitHub at commit `1afe5bc`. It raised one finding, priority P2, on `scripts/evidence-pack.mjs` around line 57:

"Preserve shell exit codes inside successful tool wrappers. When a shell command runs through the JavaScript `exec` wrapper, `Script completed` means the wrapper finished, not that the shell command succeeded. This fallback assigns exit 0 to every extracted command even when the nested result explicitly contains `exit_code: 1`. I reproduced this with a rollout containing `npm test` and a failed nested result: `parseRollout` reported status '0'. Consequently, the generated evidence can label failed checks as successful. Extract the corresponding nested command status, or report `unknown` when it cannot be established, rather than treating wrapper completion as shell success."

This matters: the evidence pack must never claim a command succeeded when it failed.

1. Reproduce it first with a failing test in `tests/evidence-pack.test.mjs` (a synthetic rollout where the wrapper completes but the nested command result has exit code 1, and one where no nested status exists).
2. Fix `scripts/evidence-pack.mjs`: take the nested command's own exit status when present; otherwise report `unknown`. Never infer success from wrapper completion.
3. While in the summary table code, fix two known rough spots: a follow-up row showing effort `unknown` when the session's effort is recorded in the rollout (read it properly; keep `unknown` only if truly absent), and durations that count idle wall-clock time between resumed turns (report active turn time, summed per turn, and label the column accordingly).
4. Regenerate the pack with `npm run evidence`. Report how many command statuses changed from 0 to a non-zero value or to unknown.
5. Add a short section "Pull request review" to `docs/08-automation.md` recording: PR #1, reviewed by Codex on GitHub via `@codex review` at `1afe5bc`, one P2 finding, and the commit that fixes it.
6. Run lint and tests one at a time. Commit as `stage(8): take nested exit status in evidence pack (Codex PR review finding)`, including this prompt file and the untracked `evidence/sessions/08c-hash-references.last-message.md`.

If an approval review times out, wait and retry the same command rather than ending the turn. Reply with the test count, the number of statuses that changed, and the pack size.
