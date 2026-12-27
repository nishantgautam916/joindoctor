# Stage 5 of 8: REVIEW  (model: gpt-6.3-astra, effort: xhigh — chosen in docs/02-plan.md section 7)

You are the independent reviewer. You did not write this code; do not trust the passing tests or the earlier stage reports. Read `AGENTS.md` and `docs/02-plan.md`, then read the source itself.

First create and switch to a new git branch `stage-5-review`. All commits from this session go on that branch (it will become a pull request). Your first commit must include the already-present untracked files `prompts/05-review.md` and `evidence/sessions/04-test.last-message.md`.

Review, in this order of importance:
1. Silent wrong answers. Trace by hand, in the code, how a row moves from input to its final bucket. Look for any path where a pair is reported as matched that a careful analyst would not accept, where a fix is shown as safe but merges distinct original IDs, where a placeholder or blank can match, or where the recovered / at-risk / unresolved counts could disagree with the exported workbook. Try to construct concrete counter-example inputs and run them.
2. Privacy. Prove from the code and the built output that file contents are never logged, stored (localStorage, IndexedDB, cache, URL, history) or sent anywhere, and that the production build makes no network request after load. Check third-party code paths too.
3. Export safety. Formula injection in every exported column, sheet-name and cell-length limits, and that read-back equals what the page showed.
4. Key suggestion. Find inputs where the ranking picks a plausible but wrong column, and judge whether the page warns clearly enough.
5. Accessibility and clarity. Keyboard-only walk-through, focus order, labels, contrast, and above all wording: would a business analyst who has never seen the tool understand "recovered", "at risk" and "needs a decision" on first read? Rewrite any label or message that needs it.
6. Engineering craft. Dead code, duplicated logic, unclear names, missing error handling at the file-reading boundary, dependency risk (the XLSX library is installed from a vendor URL: assess that and say what you would do).

Write `docs/05-review.md`: every finding with severity (blocker / major / minor / note), the evidence (file and line, or the counter-example input), and its status. Fix every blocker and major in this session: failing test first, then the fix, one commit per finding as `stage(5): summary`. Leave minors as a listed backlog unless trivial. Rerun the full test suite, lint and build before each commit; never commit red. If you find nothing serious in an area, say what you checked and how hard you tried, rather than inventing findings.

Reply with: the count of findings by severity, each blocker and major in one line with its fix commit, what you checked and found sound, and the residual risks you would tell a user about.
