Completed Stage 6 in two commits: `e15ed39` and `ee0246f`. Lint passed, all 133 tests passed, and the type-checked production build passed with the known Vite bundle-size warning.

Files written:

- `README.md`
- `AGENTS.md`
- `docs/06-walkthrough.md`
- `LICENSE`
- `evidence/README.md`
- `prompts/06-document.md`
- `evidence/sessions/05-review.last-message.md` (included in the first commit as requested)

The earlier docs had these inaccuracies or gaps:

- A sample test comment says “twelve distinct diagnosis codes,” while the test’s expected set and the actual sample run confirm 12 codes. I documented that explicitly; the product taxonomy still has 14.
- `docs/02-plan.md` describes proposed behavior that the implementation narrows, including J05/J06 eligibility checks and strict XLSX rejection limits. The updated `AGENTS.md` and README describe the implemented behavior and limits.
- The plan does not record Stage 1 or 2 model/effort and reason entries. The README marks those as unrecorded rather than guessing.
- Prompts for planned Stages 7 and 8 do not exist yet; the README identifies them as planned.

The only remaining untracked path is the pre-existing, empty `evidence/sessions/06-document.last-message.md`; I left it untouched.