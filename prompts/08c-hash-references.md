# Stage 8 follow-up: correct commit references after a history rewrite  (model: gpt-6.2-sol, effort: low)

Mechanical documentation correction, so the fast model at low effort is enough.

Stay on branch `stage-5-review`. On 28 December 2026, before this branch was ever pushed, its 19 commits were rewritten to remove the author's Windows user folder name from older versions of four evidence files. File contents at the branch tip did not change (verified byte-identical, 149 tests passing), but every commit hash on this branch changed. `main` was not touched.

Old to new short hashes:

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

Do this:
1. In `docs/05-review.md` and `evidence/07-ship.md`, replace each old hash with its new one. These are living documents, so they should point at commits that exist.
2. Do NOT edit files under `evidence/sessions/`: they are verbatim session records. Instead add a section "Commit hash changes" to `evidence/README.md` explaining both rewrites plainly (27 December: author email corrected on the first four commits; 28 December: user folder name removed from older versions of evidence files on the review branch before first push), with the full mapping table above, and stating that hashes quoted inside session records and inside quoted responses in the evidence pack refer to the same commits under their old identifiers.
3. Regenerate the evidence pack with `npm run evidence` so its per-stage commit lists use current hashes. While there, make two readability fixes in `scripts/evidence-pack.mjs`: (a) sessions run by the `codex-auto-review` model are approval-review sub-sessions, not "unmatched": label them "approval review" and attribute each to the stage whose session was active at that time; (b) headings that occur inside quoted prompts and responses must not appear as document headings: render quoted bodies inside fenced blocks or indent them so the pack's own outline is just one heading per session plus the summary. Update the tests accordingly.
4. Run lint and tests one at a time. Search tracked files to confirm no old hash remains outside `evidence/sessions/`, the mapping table, and quoted bodies in the pack.
5. Commit as `stage(8): correct commit references after history rewrite and tidy evidence pack outline`, including this prompt file and the untracked `evidence/sessions/08b-evidence-redaction.last-message.md`.

Reply with the files changed, the pack's size, session count and number of top-level headings, and the test count.
