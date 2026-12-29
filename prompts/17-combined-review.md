# Versions 1.1 and 1.2: combined REVIEW  (model: gpt-6.3-astra, effort: xhigh — as chosen in docs/13-v1.2-plan.md, task "16 · Combined v1.1 + v1.2 review")

Numbering note: the plan calls this task 16; prompt files are one ahead because prompt 15 carried the author's build amendments.

Why this model and effort: the failure that matters here is a plausible wrong answer — a row filled from the wrong partner, a total counted twice, a row silently lost — and finding those means reading the matching, grouping and export code against the stated invariants rather than trusting green tests. That is the strongest model's job at its highest effort. This is a fresh session on purpose, so the reviewer does not inherit the builder's assumptions.

You are on branch `v1.1-merge`. Read `AGENTS.md`, `docs/09-v1.1-plan.md` and `docs/13-v1.2-plan.md` with their Amendments, the build notes (`docs/10-…`, `docs/14-…`), and the test evidence (`evidence/11-…`, `evidence/16-…`). `prompts/12-v1.1-review.md` is the v1.1 review brief that was interrupted by the usage limit after its first commit and deliberately postponed; cover everything it asked, in its order, then the v1.2 additions below. Your first commit must include this prompt file and the untracked `evidence/sessions/16-v1.2-test.last-message.md`. You cannot push.

Review the whole diff `main..HEAD` by reading source, not summaries.

1. Everything in `prompts/12-v1.1-review.md`.
2. Join directions: for each of the four results, can any row be lost, emitted twice, or filled from a partner that is duplicate on the answering side, placeholder, blank, colliding after cleanup, or matched only through an unapproved fix? Is the full join's row order what the page says?
3. Shared lookup rows (author's decision, "relaxed"): is the "one unique answering row" test made on the approved, typed key after fixes, in every code path, including after undo and after switching goals? Could a fix that merges two lookup IDs turn a shared match into a guessed one without blocking?
4. Totals: attribution (each lookup row contributes to at most one group and exactly once), precision (decimal arithmetic, boundaries, what is written to the workbook as a number), Total withheld versus Partial total never confused on page or in the workbook, formatted-number parsing accepts nothing ambiguous and converts nothing without approval. Repeated main rows cannot lead a reader to double count without warning.
5. Goal switching and worker state: stale results, approvals carried into a goal where they mean something different, downloads that do not correspond to what is on screen, races between a cancelled and a new request.
6. The unexplained item in `evidence/16-v1.2-test.md`: one CSV Undo comparison reported different bytes once and could not be reproduced. Look for a real cause (ordering that depends on Map/Set iteration or timing, a timestamp or random value in output, state left over between runs). Either find it and fix it with a test, or record exactly what you ruled out.
7. Workbooks and privacy: formula injection in every sheet including new ones, sheet-name and file-name handling, nothing absolute or machine-specific in any generated file or evidence, zero network requests.
8. Accessibility and wording of the new screens: keyboard order, focus after goal change, contrast of the new palette (compute it), status not conveyed by colour alone, file names rather than left/right everywhere.
9. Honesty of claims: every statement in README, docs and evidence about v1.1/v1.2 is either backed by a test or command output you can point to, or reworded to say what was actually checked.

Write `docs/17-review.md`: each finding with severity (blocker / major / minor / note), evidence (file and line, or a reproducing input), and status. For every blocker and major: a failing test first, then the fix, each in its own commit `v1.2(review): summary`; rerun lint, tests and build after each (one heavy command at a time; memory is tight). Minor findings: fix if cheap, otherwise list as known limitations. Do not add features. Repository-relative links only. If an approval review times out, wait and retry the same command rather than ending the turn.

Reply with the findings by severity, what was fixed with commits, the test count, and what remains unverified.
