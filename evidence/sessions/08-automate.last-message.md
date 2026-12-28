Stage 8 is committed on `stage-5-review`. The primary commit is `acc5d6b` (`stage(8): summary`); `548b4bc` refreshes the evidence pack and adds this session’s note. The working tree is clean.

- Added verification-only CI for pushes and pull requests. Deployment remains solely in `deploy.yml`, gated on `main` and successful build checks.
- Added the detector skill at [`.agents/skills/add-detector/SKILL.md](../../.agents/skills/add-detector/SKILL.md), following the local Codex skill folder convention and `SKILL.md` format.
- Documented the weekly maintenance task, its exact prompt, expected report, and the author’s `@codex review` step in [docs/08-automation.md](../../docs/08-automation.md).
- Added the evidence generator, parser test, and `npm run evidence` script. Updated the README stage table and committed the generated pack.

Validation: both workflow files parsed as YAML; `actionlint` was unavailable. Lint passed, all 134 tests passed, and the type-checked build passed with Vite’s large-chunk advisory. No live Actions run or scheduled task was created.

The evidence pack is **3,415,069 bytes** and reports **18 sessions**. It redacts home paths and email addresses and omits tool output bodies. **38 command statuses** could not be interpreted from the rollout records and are marked unknown.