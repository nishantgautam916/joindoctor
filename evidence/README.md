# Evidence index

- [03-build.md](03-build.md): Stage 3 implementation checks and build notes.
- [04-test.md](04-test.md): Stage 4 acceptance, fixture, browser and measurement record.
- [07-ship.md](07-ship.md) records the release rehearsal and remaining live checks.
- [10-v1.1-build.md](10-v1.1-build.md) records the v1.1 build, workbook checks and remaining trials.
- [11-v1.1-test.md](11-v1.1-test.md) records the v1.1 golden cases, workbook and Chrome checks.
- [13-v1.2-plan.md](13-v1.2-plan.md) and [14-v1.2-build.md](14-v1.2-build.md) describe checks before directional sharing.
- [15-v1.2-build-amendments.md](15-v1.2-build-amendments.md) and [16-v1.2-test.md](16-v1.2-test.md) record the amendments and subsequent test run.
- [17-review.md](17-review.md) records the combined review checks and links to the [findings](../docs/17-review.md).
- [18-walkthrough-v1.2.md](../docs/18-walkthrough-v1.2.md) gives sample-backed examples for the four v1.2 goals.
- [19-ship.md](19-ship.md) records live asset hashes, workbook checks and release limits.
- Sessions 9–19 follow. Sessions 12 and 17 each had a usage-limit interruption; prompt 15 carried the build amendments, shifting later prompt numbers by one.

| Session | Model / effort | Purpose |
|---|---|---|
| 9 · v1.1 plan | gpt-6.3-astra / high | Plan merge results. |
| 10 · v1.1 build | gpt-6.3-astra / xhigh | Implement merge formats and audit. |
| 11 · v1.1 test | gpt-6.2-sol / high | Test merge accounting and workbook safety. |
| 12 · v1.1 review | gpt-6.3-astra / xhigh | Begin review; postpone after usage-limit interruption. |
| 13 · v1.2 plan | gpt-6.3-astra / high | Plan goals, lookups and totals. |
| 14 · v1.2 build | gpt-6.3-astra / xhigh | Build v1.2 goals and joins. |
| 15 · v1.2 amendments | gpt-6.3-astra / high | Add shared partners and formatted totals. |
| 16 · v1.2 test | gpt-6.2-sol / high | Test amended v1.2 behavior. |
| 17 · combined review | gpt-6.3-astra / xhigh | Review both versions and fix findings. |
| 18 · document | gpt-6-luna / medium | Document verified behavior. |
| 19 · ship | gpt-6.2-sol / high | Verify the live release and sample downloads. |

The [evidence pack](CODEX_EVIDENCE_PACK.md) captures sessions up to generation time. Session 19's closing summary cannot be inside the pack it generated because the response comes after generation and commit. The [session records](sessions/) hold completed handoffs.

The first four commits were re-authored on 27 December 2026 to correct the author email before anything was published, which changed their hashes. Hashes quoted inside earlier session summaries refer to the same commits: for example, `0fe7269` is now `3e1f202`, `378afd1` is now `ee45398`, and `2d3610c` is now `dce7b97`.

The stage prompts in `prompts/` were drafted with the help of an AI assistant acting for the author and then executed in Codex. All code, tests, review and documents in this repository were produced in Codex sessions.

## Commit hash changes

On 27 December 2026, the author email was corrected on the first four commits. On 28 December 2026, before the first push of stage-5-review, the author's Windows user folder name was removed from older versions of four evidence files. The second rewrite changed all 19 commit hashes on the branch. The files at the branch tip stayed byte-identical.

Hashes quoted in session records and in quoted responses in the evidence pack refer to the same commits under their old identifiers. The table maps the hashes immediately before the 28 December rewrite to their replacements.

| Old | New |
|---|---|
| `31167b5` | `5ffe199` |
| `548b4bc` | `184eac1` |
| `acc5d6b` | `3a95d6f` |
| `77e5d26` | `8514fb1` |
| `ed705ce` | `4f9177d` |
| `df64fdd` | `40716f1` |
| `ee0246f` | `e300d7b` |
| `e15ed39` | `3b01654` |
| `dfd5b28` | `28bd458` |
| `8b25ee4` | `7c0de50` |
| `953c369` | `e3c0337` |
| `07c10c9` | `c967b61` |
| `3475831` | `03b0df4` |
| `a62013c` | `80622dd` |
| `4455e64` | `a108a3a` |
| `a58b5c7` | `c0f21aa` |
| `c8e1280` | `664a05c` |
| `ebecca5` | `a169d67` |
| `f9e95c4` | `e1a4260` |
