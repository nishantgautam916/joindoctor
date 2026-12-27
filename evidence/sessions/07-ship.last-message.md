**Stage 7 passed locally.** The release is committed on `stage-5-review` through `77e5d26`. The live URL remains unverified, and the README still has its placeholder.

- A clean clone outside the workspace passed `npm ci`, lint, all 133 tests and the type-checked build. All five files in `dist/` matched the workspace byte for byte after I pinned the HTML and sample CSVs to LF.
- Chrome passed the `/joindoctor/` rehearsal in both builds. It confirmed **Order ID ↔ Reference**, applied J02 to move from 22 to 23 approved pairs, undid it back to 22 and read back all five workbook sheets. After readiness, both runs recorded **zero network requests and zero failures**. The cancellation check used 3,000 rows per side.
- The workflow pins the official actions to commit hashes, limits permissions by job and publishes only `dist/` after every check succeeds on `main`. I also corrected the walkthrough’s column order and field count. [Rehearsal evidence](<~/joindoctor/evidence/07-ship.md>)

**To go live**

1. Create `nishantgautam916/joindoctor` privately and put the reviewed commits on `main`.
2. At submission, make the repository public. Under **Settings → Pages → Build and deployment**, select **GitHub Actions** as the source.
3. Under **Actions → Deploy JoinDoctor → Run workflow**, select `main`. Confirm the build and deployment succeed.
4. Open `https://nishantgautam916.github.io/joindoctor/` and verify the page, script and stylesheet load. From a checkout of the deployed commit, run `npm ci`, `npm run build`, then `node tests/production.mjs --live`. Expect the same sample, workbook and offline results.
5. Record the deployment and rollback revision, then replace the README placeholder. [Release and rollback checklist](<~/joindoctor/docs/07-ship.md>)

The Linux runner and Pages host could still fail on dependency downloads, Actions or environment permissions, HTTPS propagation, cached assets or project-path serving. The live smoke test will check the published site once it’s available.