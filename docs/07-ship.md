# Ship JoinDoctor

The release target is `https://nishantgautam916.github.io/joindoctor/`. The [workflow](../.github/workflows/deploy.yml) builds on pushes to `main` and on manual runs from `main`. Only a successful build uploads `dist/` and enables the deployment job.

## Release checklist

1. In `nishantgautam916/joindoctor`, confirm that `main` contains the reviewed release and the workflow. Record the release commit and the previous successful Pages commit from **Actions**. For the first release, record that there is no previous deployment.
2. At submission time, open **Settings → General → Danger Zone → Change repository visibility**. Make the repository public and confirm the change.
3. Open **Settings → Pages → Build and deployment**. Set **Source** to **GitHub Actions**. Save if prompted. [GitHub Pages setup](https://docs.github.com/en/pages/getting-started-with-github-pages/configuring-a-publishing-source-for-your-github-pages-site)
4. Open **Actions → Deploy JoinDoctor → Run workflow**, select `main` and run it. If a push already started the same revision after Pages was enabled, follow that run.
5. Check that install, lint, all tests, the type-checked build and Pages artifact upload succeeded. Wait for **deploy** to finish and confirm the environment URL includes `/joindoctor/`. Resolve any failed step or required environment approval before continuing.
6. Open [JoinDoctor](https://nishantgautam916.github.io/joindoctor/) in a fresh Chrome profile. Check that the page, script and stylesheet load successfully under the project path and **Try with sample data** appears. If the site is still propagating, retry with a fresh load.
7. In a local checkout of the deployed commit, run these commands in order. The smoke test uses the local build for its bundle check and the **live URL** for browser interactions. Append the Chrome executable path if Chrome is installed outside its default Windows location.

   ```powershell
   npm ci
   npm run build
   $env:JOINDOCTOR_SMALL='1'
   node tests/production.mjs --live
   ```

8. Confirm the test prints the live URL and exits successfully. It blocks HTTP and HTTPS after readiness and checks the following with the bundled sample and synthetic fixtures.

   - Load the two 40-row samples. Select and confirm **Order ID** ↔ **Reference**. Expect 22 approved pairs.
   - Preview **J02**. Expect 23 proposed pairs, one recovery and zero at risk. Apply the preview and verify 23 approved pairs. Undo to restore 22.
   - Download the workbook and read it back. Expect **Summary**, **Matched**, **Left**, **Right** and **Findings**. Check that Summary B9 is 22, B7 starts with `Rules none`, Matched has 22 pairs and both source sheets reach row 41.
   - Verify keyboard navigation, reset, cancellation and restart, and empty file selection after reload. Expect `requests: 0` and `failures: 0`. Local Blob events are counted separately.

9. Complete the live record below with the run link, commit, results and rollback revision. Replace the README placeholder with the live link after the checks pass.

## Rollback

1. Identify the last verified Pages commit in **Actions**. Check for queued or running releases and cancel any that would republish the faulty revision.
2. For a first release with no usable predecessor, use **Settings → Pages → Unpublish site** and check that the public URL stops serving the app. Correct the fault on `main` and repeat the release checks. [Unpublish a Pages site](https://docs.github.com/en/pages/getting-started-with-github-pages/unpublishing-a-github-pages-site)
3. For a later release, revert the faulty change on `main` through the usual review process. For a single ordinary commit, use `git revert <bad-commit>`. For a merge, verify the mainline parent before using `git revert -m 1 <merge-commit>`. Check the resulting app and workflow against the known good revision. Run the same install, lint, test and build checks before merging.
4. Follow the new push run to deployment. Repeat steps 5–9 and record the rollback commit and run. Rebuilding from Git avoids depending on an expired artifact.

## Local verification

See the [Stage 7 evidence](../evidence/07-ship.md) for the clean checkout, file comparison and Chrome checks. The local server uses the same project path. Pages availability, runner access to npm and the SheetJS tarball, environment permissions, HTTPS, caching and asset serving depend on the real host.

## Not yet verified: live URL

- URL to test — `https://nishantgautam916.github.io/joindoctor/`
- Date, deployed commit and Actions run — pending
- Initial load, offline smoke test, workbook read-back and request counts — pending
- Previous verified revision or first-release unpublish procedure — pending
