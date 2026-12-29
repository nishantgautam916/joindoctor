# Ship JoinDoctor

The release target is `https://nishantgautam916.github.io/joindoctor/`. The [workflow](../.github/workflows/deploy.yml) builds on pushes to `main` and on manual runs from `main`. Only a successful build uploads `dist/` and enables the deployment job.

## Release checklist

1. In `nishantgautam916/joindoctor`, confirm that `main` contains the reviewed release and the workflow. Record the release commit and the previous successful Pages commit from **Actions**. For the first release, record that there is no previous deployment.
2. At submission time, open **Settings → General → Danger Zone → Change repository visibility**. Make the repository public and confirm the change.
3. Open **Settings → Pages → Build and deployment**. Set **Source** to **GitHub Actions**. Save if prompted. [GitHub Pages setup](https://docs.github.com/en/pages/getting-started-with-github-pages/configuring-a-publishing-source-for-your-github-pages-site)
4. Open **Actions → Deploy JoinDoctor → Run workflow**, select `main` and run it. If a push already started the same revision after Pages was enabled, follow that run.
5. Check that install, lint, all tests, the type-checked build and Pages artifact upload succeeded. Wait for **deploy** to finish and confirm the environment URL includes `/joindoctor/`. Resolve any failed step or required environment approval before continuing.
6. Open [JoinDoctor](https://nishantgautam916.github.io/joindoctor/) in a fresh Chrome profile. Check that the page, script and stylesheet load successfully under the project path and **Try with sample data** appears. If the site is still propagating, retry with a fresh load.
7. In a local checkout of the deployed commit, run these commands in order. The smoke test compares the live page and assets against the local build by SHA-256 before starting Chrome. Stop on any mismatch. Append the Chrome executable path if Chrome is installed outside its default Windows location.

   ```powershell
   npm ci
   npm run build
   $env:JOINDOCTOR_SMALL='1'
   node tests/production.mjs --live
   ```

8. Confirm the test prints the live URL and exits successfully. It blocks HTTP and HTTPS after readiness and checks the following with the bundled sample and synthetic fixtures.

   - For each goal, choose **Try with sample data** and confirm **Order ID** and **Reference** on the two 40-row tables. Compare the page and downloaded workbook with the [v1.2 sample answers](18-walkthrough-v1.2.md).
   - Check **Find unmatched rows** and its audit. Expect 24 pairs, 25 after approving **Trim outer spaces** and 24 after **Undo**. Check both 40-row ledgers.
   - Check all four merge results in order from matched only to keep everything. Expect 24, 40, 40 and 56 output rows. Check **Bring over columns** for 40 main rows, including the shared lookup and the blocked repeat.
   - Check both per-ID modes. Expect 25 shared IDs and 28 lookup rows. Sum **By ID** once per group to get 440, then 468 after trim and 440 after Undo.
   - Verify keyboard navigation, reset, cancellation and restart, and empty file selection after reload. Expect `requests: 0` and `failures: 0` during the offline exercise. Local Blob events are counted separately.

9. Complete the live record below with the run link, commit, results and rollback revision.

## Rollback

1. Identify the last verified Pages commit in **Actions**. Check for queued or running releases and cancel any that would republish the faulty revision.
2. For a first release with no usable predecessor, use **Settings → Pages → Unpublish site** and check that the public URL stops serving the app. Correct the fault on `main` and repeat the release checks. [Unpublish a Pages site](https://docs.github.com/en/pages/getting-started-with-github-pages/unpublishing-a-github-pages-site)
3. For a later release, revert the faulty change on `main` through the usual review process. For a single ordinary commit, use `git revert <bad-commit>`. For a merge, verify the mainline parent before using `git revert -m 1 <merge-commit>`. Check the resulting app and workflow against the known good revision. Run the same install, lint, test and build checks before merging.
4. Follow the new push run to deployment. Repeat steps 5–9 and record the rollback commit and run. Rebuilding from Git avoids depending on an expired artifact.

### v1.2 rollback

To roll back v1.2, verify that `d575745` has first parent `994a92e` and second parent `6be514f`. Revert the merge with `git revert -m 1 d575745` through review on `main`. Check the resulting build against the previous verified Pages release `c957e60`, then verify the new deployment.

## Local verification

See the [Stage 7 evidence](../evidence/07-ship.md) for the clean checkout, file comparison and Chrome checks. The local server uses the same project path. Pages availability, runner access to npm and the SheetJS tarball, environment permissions, HTTPS, caching and asset serving depend on the real host.

## Live verification on 29 December 2026

On 29 December 2026 the author merged PR #2 with 45 commits from `v1.1-merge` into `main` as `d575745` and kept the branch. At the author's `@codex review` request, the connector reported “Codex Review: Didn't find any major issues.” for `6be514f`. All pull request checks passed. The author reported successful post-merge CI run `52459345067` and Deploy JoinDoctor run `52459345003`.

The live page and both assets returned HTTP 200 and matched the local build by SHA-256. Chrome verified each goal and all four merge results against the downloaded workbooks. The offline exercise recorded zero network requests and zero logged failures. [Release evidence](../evidence/19-ship.md)

## Live verification on 28 December 2026

The author made the repository public and selected GitHub Actions as the Pages source. Two earlier runs failed only at publication because Pages was disabled. The manual [Deploy JoinDoctor run 52247364223](https://github.com/nishantgautam916/joindoctor/actions/runs/52247364223) succeeded on `main` at `c957e60`.

[JoinDoctor](https://nishantgautam916.github.io/joindoctor/) returned HTTP 200 over HTTPS for the page, script and stylesheet. All three matched the local build by SHA-256. Fresh Chrome displayed **Try with sample data**. The live test passed with zero network requests after readiness during the offline exercise, six local Blob events and zero logged failures. The sample went from 22 approved pairs to 23 after J02 and back to 22 after Undo. The workbook read-back and reload checks passed. See the [release evidence](../evidence/07-ship.md#live-verification-on-28-december-2026) for the timing retries and assertions.

This was the first successful deployment. There was no previous revision to restore, so rollback follows the unpublish procedure above. Use `c957e60` as the verified revision for future releases.
