# Stage 3 of 8: BUILD  (model: gpt-6.3-astra, effort: xhigh — chosen in docs/02-plan.md section 7)

Read `AGENTS.md` and `docs/02-plan.md` in full before touching anything. They are the contract. `docs/01-understand.md` is background.

Build JoinDoctor version 1 exactly as planned:
1. Scaffold the Vite + TypeScript + Vitest project with the scripts AGENTS.md names (install, dev, test, lint, build). Commit the lockfile. Configure the Vite `base` so the built site works when served from a GitHub Pages project path (relative base).
2. Implement the pure diagnosis engine first (no DOM, no I/O): normalisation rules, the fourteen findings, key-pair suggestion, the fix simulation with recovered / at-risk / unresolved buckets, and the row-accounting invariant. Write the first contract tests alongside it, including an invariant test that every input row lands in exactly one bucket for every combination of fixes on a small fixture.
3. Then the CSV and XLSX readers, the web worker, the one-page accessible UI (file drop, key confirmation, findings with counts and example rows, fix preview with explicit approval, undo), and the XLSX export of the approved result.
4. Add two small synthetic sample files under `public/samples/` (an "ERP export" and an "app export", about 40 rows each, invented data only) that together trigger at least eight of the fourteen findings, and a "Try with sample data" button that loads them, so anyone opening the site can see it work in one click.

Rules:
- Work in small steps and commit after each coherent step using `stage(3): summary`. I expect roughly 6 to 12 commits, not one.
- Run the tests, the linter and the production build before each commit that touches code; do not commit red.
- If a dependency install or any command is blocked by the sandbox, say exactly what was blocked and stop rather than working around it.
- Do not add features that are not in the plan. If the plan is wrong or ambiguous somewhere, make the smallest reasonable decision, and record it in a new `docs/03-build-notes.md` under "Deviations from plan" with the reason.
- No real or personal data anywhere. No network requests at runtime.

When finished, reply with: what is implemented, what is not, the test count and result, the build output size, and every deviation from the plan.
