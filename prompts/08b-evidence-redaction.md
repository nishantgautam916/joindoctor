# Stage 8 follow-up: evidence pack redaction fix  (model: gpt-6.2-sol, effort: medium)

Why a new session and a stronger model: the stage 8 session (gpt-6-luna, medium) was asked twice to make this fix and ended both turns without changing anything, with a very large accumulated context. A fresh session on gpt-6.2-sol is the proportionate step up for a small but exacting text-processing fix.

Stay on branch `stage-5-review`. Read `AGENTS.md` and `scripts/evidence-pack.mjs` with its test.

Problem: `evidence/CODEX_EVIDENCE_PACK.md` breaks the privacy rule it was built under. The Windows user folder name (the directory directly under `C:\Users\`) still appears in it about 58 times, in forms the redaction misses: URL-encoded (`file:///C:/Users/<name with %20>/...`), JSON-escaped double backslashes, forward-slash paths, and PowerShell-truncated forms such as `C:\Users\<first few characters>-...`. Raw tool output bodies are also present in places (for example a JavaScript stack trace through `node_modules/xlsx`), although they were meant to be omitted. The same absolute path appears as link targets in `evidence/sessions/04-test.last-message.md`, `07-ship.last-message.md` and `08-automate.last-message.md`.

Do all of this in this turn:
1. In `scripts/evidence-pack.mjs`, derive the home directory and the user folder name at run time and redact every encoding of them to `~`: raw, forward-slash, escaped-backslash, URL-encoded, and any `C:\Users\<prefix>` truncation (redact the whole path segment after `Users` in every slash style). Apply the redaction as a final pass over the entire output, not only per field, and make the script fail with a non-zero exit if the user folder name or its first hyphen-separated token still appears in the output.
2. Make sure command output bodies are really omitted: only command lines and exit status are kept.
3. Add tests for each encoding using a made-up user name. Never write the real folder name into any file, test, fixture or commit message; read it from the environment at run time when you need to search for it.
4. Regenerate the pack with `npm run evidence`.
5. In the three session summary files, replace absolute link targets with repository-relative ones.
6. Run lint and tests (one at a time; the machine is short on memory). Then search all tracked files for the real user folder name and for its first token, case-insensitively, and confirm zero matches.
7. Commit as `stage(8): redact user folder name in every encoding and drop tool output bodies`, including this prompt file and the already-modified `evidence/sessions/08-automate.last-message.md`.

Do not end the turn until the commit exists and the search returns zero. Reply with the before and after match counts, the pack's size and session count, and the test count.
