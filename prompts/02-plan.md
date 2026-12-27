# Stage 2 of 8: PLAN  (model: gpt-6.3-astra, effort: xhigh)

Read `docs/01-understand.md` first. It is your own research from stage 1. Do NOT write application code in this session. Decide, then write the plan down.

## Decisions I have already made
- The product is JoinDoctor, and its one differentiator (from section 2 of the research) is: before any fix is applied, show which rows it would recover, which existing matches it would put at risk, and which rows still need a human decision. Everything in version 1 must serve that.
- Runs 100% in the browser as a static site. No server, no accounts, no analytics, no data leaves the machine. It will be hosted on GitHub Pages.
- Keep the stack small and boring: TypeScript, Vite, Vitest. A CSV parser and an XLSX reader are the only runtime dependencies you may add; justify each. No UI framework unless you can argue it pays for itself.
- The diagnosis engine must be pure functions with no DOM access, so it can be unit-tested and reused from a CLI later.
- The project will be built in eight stages (Understand, Plan, Build, Test, Review, Document, Ship, Automate), each in its own Codex session, each with a deliberately chosen model and reasoning effort.

## What to produce
1. `docs/02-plan.md`:
   - Version 1 scope: pick the 10 to 14 failure types from the taxonomy that matter most, and say why the rest wait. Include placeholder IDs, leading zeros (with collision risk), whitespace/invisible characters, case, text-vs-number, scientific notation, and duplicate keys.
   - The "fix simulation" model: exact definition of recovered / at-risk / unresolved, and the row-accounting invariant that must always hold (every input row lands in exactly one bucket).
   - Architecture: modules, their public function signatures and data types (written as TypeScript type sketches), and the data flow from file drop to exported result.
   - Key-pair suggestion algorithm, described precisely enough to implement and test.
   - UI flow: the screens/states, in words. One page, usable on a laptop, keyboard accessible.
   - Test strategy: unit tests per detector, golden fixture pairs, property-style invariant checks, and what "done" means.
   - A task list for stages 3 to 8. For each task give: stage, deliverable, the Codex model and reasoning effort you recommend, and a one-line reason. Use cheaper/faster models and lower effort where the work is mechanical, and reserve the strongest model and high effort for the diagnosis engine and the review. Available models: gpt-6.3-astra (most capable), gpt-6.2-sol (fast general coding), gpt-6-luna (fast, cheap, easy tasks). Efforts: low, medium, high, xhigh.
   - Risks and what would make you change the plan.
2. `AGENTS.md` at the repo root: durable working agreements for any agent working here. Include: project purpose in three lines, repo layout, commands (install, dev, test, lint, build), coding conventions, the privacy rule (file contents never logged, stored or sent anywhere), the engine-purity rule, the row-accounting invariant, how to add a new detector (steps), commit message convention (`stage(n): summary`), and a "definition of done" checklist. Keep it under 120 lines; it must stay accurate, so do not describe things that will not exist.
3. `.gitignore` suitable for a Vite + TypeScript project.

Then commit everything in the repository (including the existing `docs/01-understand.md`, `prompts/` and `evidence/` files) as two commits: first `stage(1): understand - problem research and failure taxonomy` containing docs/01-understand.md, prompts/01-understand.md and evidence/; second `stage(2): plan - scope, architecture, AGENTS.md` containing the rest.

Reply with: the chosen v1 failure types (one line each), and the three decisions you were least sure about.
