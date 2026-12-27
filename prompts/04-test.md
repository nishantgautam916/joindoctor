# Stage 4 of 8: TEST  (model: gpt-6.2-sol, effort: high — chosen in docs/02-plan.md section 7)

Read `AGENTS.md`, `docs/02-plan.md` section 6 (verification and release criteria) and `docs/03-build-notes.md` first. Stage 3 built JoinDoctor v1 and left 47 passing tests. Your job in this session is to try to break it, and to leave behind a test suite that would catch the breakage next time.

1. Golden fixture pairs: add the fixture file pairs the plan calls for under `tests/fixtures/`, one small pair per finding (J02 to J17 as scoped) plus at least four mixed "realistic export" pairs, each with a checked-in expected result. All data invented. Cover CSV+CSV, CSV+XLSX, XLSX+CSV and XLSX+XLSX.
2. Property and invariant tests: both row partitions hold for every fix combination; applying then undoing a fix restores the exact previous state; no fix is ever reported as "safe" when it collapses distinct original IDs; placeholder IDs never produce a match.
3. Hostile inputs: empty files, header-only files, one column, 50 columns, duplicate header names, BOM, CRLF/LF mix, quoted newlines, very long cells, formula-looking cells (`=`, `+`, `-`, `@` prefixes) in the export, Unicode IDs, a 50,000-row pair for a timing check. Record the measured time and memory honestly.
4. Whole-page checks against the production build (`npm run build` then serve `dist/`): load the sample data, confirm a key pair, approve a fix, undo it, export, and read the exported workbook back. Confirm zero network requests after the page is ready. Automate this if a headless browser is available in this environment; if it is not, say so plainly and do not pretend.
5. Go through acceptance criteria T01 to T11 in the plan one by one and record pass / fail / not-run with the evidence in `evidence/04-test.md`. Criteria that need human participants (the analyst study) or specific hardware cannot be run by you: mark them "not run" with the reason. Never invent a result.
6. Every bug you find: write the failing test first, then fix it, in this session. List each bug in `evidence/04-test.md` with the commit that fixed it.

Rules: commit in small steps as `stage(4): summary`; never commit red; include in your first commit the already-present untracked files `prompts/04-test.md` and `evidence/sessions/03-build.last-message.md`. If the sandbox blocks a command, say exactly what and stop rather than working around it.

Reply with: tests before and after, each bug found and fixed, each acceptance criterion's status, and anything you could not verify.
