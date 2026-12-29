# JoinDoctor

JoinDoctor checks and merges two local CSV or XLSX tables by ID columns you confirm, can look up selected columns, and can total or count rows per ID. It never guesses a partner: it explains why a row was left out, and keeps each source row accounted for in the result or audit. Before you apply a cleanup, it shows which rows the change could recover and which current matches it could put at risk.

Choose one of four goals:

| Goal | In plain words | Spreadsheet hint |
|---|---|---|
| Find unmatched rows | Check what matches and why rows do not. | Exact match check, like `MATCH` |
| Merge the two files | Choose how to keep rows from both files (four results below). | Like Power Query Merge |
| Bring over columns | Look up selected fields for each main row. | Like `VLOOKUP` / `XLOOKUP` |
| Add up values per ID | Sum amounts and count contributing rows once per ID. | Like `SUMIFS` / `COUNTIFS` |

The merge choices are:

| Result | What it keeps | Spreadsheet hint |
|---|---|---|
| Matched rows only | Confirmed pairs; lists all other rows with reasons. | Inner join |
| Keep every main-file row | Every main row, with lookup fields where safe. | Left join; like `XLOOKUP` |
| Keep every lookup-file row | Every lookup row, with main fields where safe. | Right join |
| Keep everything | Every approved pair and every unpaired row. | Full outer join |

Other tools also merge spreadsheets and some offer join choices. JoinDoctor’s reviewed difference is the row-level explanation and preview of recovered and at-risk rows before approval. The [combined review](docs/17-review.md) records what was checked and the remaining limits; this repository does not establish a broader comparison claim.

## Try it

[Open JoinDoctor](https://nishantgautam916.github.io/joindoctor/)

The [worked examples](docs/18-walkthrough-v1.2.md) use the bundled samples. The [live v1.2 release check](evidence/19-ship.md) verified every goal and all four merge results.

Choose **Merge the two files**, **Matched rows only**, then **Try with sample data**. Confirm the suggested ID columns. The [sample checks](tests/samples.test.ts) and [offline journey](tests/production.mjs) give 24 pairs at baseline, 25 with approved **Trim outer spaces**, and 24 after **Undo**.

For **Add up values per ID**, use **By ID** to sum results. The same amount can appear beside several main records. In the [sample](tests/groups.test.ts), the 28 contributions total 440 once per ID. Adding the main-row displays would give 528. An invalid amount leaves **Total** blank and **Rows added** at zero. A separate **Partial total** can show the safe sum of readable amounts. **Read formatted numbers** requires preview and approval. Check the units yourself, since it performs no currency conversion.

## Run locally

Requires Node.js and npm. From the repository directory:

```sh
npm ci
npm run dev
```

For checks and a production build:

```sh
npm test
npm run lint
npm run build
```

To exercise the built site in offline Chrome after the build:

```sh
node tests/production.mjs
```

## Findings

Pair comparisons use [14 findings](src/engine/detectors.ts). The sample may not trigger all of them.

| ID | Finding | What it identifies |
| --- | --- | --- |
| J02 | Trim outer spaces | Ordinary spaces at either end of a text ID. |
| J03 | Write numbers as text | Eligible XLSX integer and text IDs with the same decimal spelling. |
| J04 | Repeated lookup ID | Multiple lookup rows in an ID group. |
| J05 | Missing ID | Absent, visually blank or control-only IDs. |
| J06 | Placeholder ID | Values on the editable placeholder list, including hidden variants. |
| J07 | Strip leading zeros | Digit strings that become equal after zero removal; collisions are held. |
| J08 | Check column choice | No exact overlap or an alternative with more unique pairs; suggestions still need confirmation. |
| J09 | Lowercase text | IDs that differ only under JavaScript `toLowerCase()`. |
| J10 | Repeated main ID | Multiple main rows in an ID group. |
| J11 | Replace nonbreaking spaces | U+00A0 or U+202F changed to ordinary space. |
| J12 | Remove invisible marks | U+200B–U+200D, U+2060 or U+FEFF removed in an explicit proposal. |
| J13 | Many-to-many group | Both files repeat an ID. Pair comparisons block the whole group. |
| J16 | Cleanup collision | Distinct original IDs collapse on one side; the group cannot match. |
| J17 | Scientific notation | Exponent text held for review, or exponent-style numeric display noted. |

### What a blank means

| Blank or status | What it means | Reason shown by the app |
|---|---|---|
| No match | No eligible row in the other file matches under approved settings. | **No eligible row in [other file] matches this ID under the approved settings.** |
| Repeated lookup ID | A repeated lookup cannot answer one main row in a main-oriented result. | **This ID occurs more than once in [lookup file].** |
| Many-to-many | Both files repeat the ID, so there is no single safe pairing. | **This ID occurs more than once in both [main file] and [lookup file].** |
| Placeholder | The ID is on the excluded placeholder list. | **The ID is on the placeholder list.** |
| Blank ID | The ID is empty or visually blank. | **The ID is blank or contains only spaces or hidden characters.** |
| Cleanup collision | Different original IDs became the same key after cleanup. | **An approved change made different IDs look the same within a file.** |
| Withheld total | At least one amount is invalid; the complete Total is withheld. A safe partial may still appear. | **Total withheld** |

## Supported inputs and limits

JoinDoctor accepts CSV and XLSX in any combination. Choose one ID column per table. In main-oriented comparisons several main rows may share one eligible lookup row. Keeping every lookup row reverses this rule. Keeping everything allows either direction. A many-to-many key cannot supply a pair. Totals and counts allow repeated transactions. Cleanup collisions within either file block the key in every mode. See the [directional checks](tests/directional.test.ts) and [group checks](tests/groups.test.ts).

CSV fields are text. The XLSX reader uses stored types and number formats and never evaluates formulas.

- Each input file is nonempty and no larger than 12 MiB.
- A selected table has at most 50,001 records including the header, 128 columns and 400,000 cells. CSV scan limits include preamble records.
- CSV must be strict UTF-8, with or without an initial BOM; comma, semicolon and tab are supported. Quotes and record widths must be valid, record line endings consistent, and NUL characters are rejected.
- XLSX must be a standard, unencrypted, single-volume workbook with stored or deflated ZIP entries. Preflight limits are 512 ZIP entries, 40 MiB expanded data and 800,000 worksheet cell tags across the workbook. Selected data rows have a 24-million combined character limit across stored values, formula text and display text.
- XLSX includes hidden and internal blank rows through the last cell with a value, formula or error. Formatting alone does not extend the selected range. CSV logical records retain quoted newlines as one record; a genuinely empty record is counted as a blank row.
- Each [output](src/io/output.ts) is limited to 1,048,576 rows and 16,384 columns per sheet, 32,767 characters per field, 2.4 million cells and 32 million text characters across the workbook. The writer counts text after escaping control characters and literal Excel escape sequences. JoinDoctor refuses oversized output instead of truncating it.

The XLSX reader applies conservative ZIP and XML checks. It can reject otherwise usable workbooks, including some with comments in worksheet XML or unusual style references. Checks can cover unselected sheets. A values-only UTF-8 CSV with IDs stored as text is the fallback.

## Privacy and verification

The local production build bundles assets and samples and uses a worker. In the [review run](evidence/17-review.md), Chrome blocked HTTP and HTTPS after readiness. Monitoring recorded zero network attempts and zero logged failures while using the sample, uploading synthetic tables, previewing, undoing and downloading. The [check](tests/production.mjs) also inspected browser storage, reset, reload and the 20 generated packages. It found no worksheet formulas or external relationship targets in those downloads.

File data is processed in browser memory and included in the workbook only after an explicit local download. Reset or reload clears the run. The checks cannot establish what browser extensions, OS crash reporting, memory management or a synced download folder do. Save the output in a destination appropriate for its contents. Development mode was not included in the offline production check.

## Known limitations

The tool cannot establish that two identical IDs refer to the same business entity, infer a missing record's cause, or recover digits already lost by an upstream export. Key suggestions can be wrong, so check known records against another field. Unicode cleanup is deliberately narrow. Lowercasing differs from full Unicode case folding.

The 8 GB laptop trial (T10), participant study (T11), full XLSX expansion and output stress, native browser zoom and screen-reader checks remain open. Worker startup and transport failures were not injected. See [Limits and what remains unchecked](#limits-and-what-remains-unchecked) for the review's complete unverified list. The [earlier benchmark](evidence/04-test.md) describes an older build.

## How it was built

The original release followed eight planned stages. Each row links to the brief and the resulting document or evidence record.

| Stage | Prompt | Output | Model / effort | Reason from the plan |
| --- | --- | --- | --- | --- |
| 1 · Understand | [01-understand](prompts/01-understand.md) | [01-understand](docs/01-understand.md) | gpt-6.3-astra / high / live web search | Open-ended research with web search, where missing an existing tool would be costly |
| 2 · Plan | [02-plan](prompts/02-plan.md) | [02-plan](docs/02-plan.md) | gpt-6.3-astra / xhigh | Scope and architecture decisions are the most expensive to reverse |
| 3 · Build | [03-build](prompts/03-build.md) | [03-build-notes](docs/03-build-notes.md), [build evidence](evidence/03-build.md) | gpt-6.3-astra / xhigh | Preserving identity across combined fixes, exclusions and undo is the hardest design and implementation work. |
| 4 · Test | [04-test](prompts/04-test.md) | [04-test](evidence/04-test.md) | gpt-6.2-sol / high | Broad fixture generation and browser checks benefit from fast iteration against explicit expectations. |
| 5 · Review | [05-review](prompts/05-review.md) | [05-review](docs/05-review.md) | gpt-6.3-astra / xhigh | Silent false matches and data leakage require challenging the assumptions behind passing tests. |
| 6 · Document | [06-document](prompts/06-document.md) | [this README](README.md), [walkthrough](docs/06-walkthrough.md), [evidence index](evidence/README.md) | gpt-6-luna / low | This is a short translation of tested behaviour into instructions. |
| 7 · Ship | [07-ship](prompts/07-ship.md), [live verification](prompts/07b-live-verification.md) | [07-ship](docs/07-ship.md), [ship evidence](evidence/07-ship.md) | gpt-6.2-sol / medium | Hosting configuration and production verification need some troubleshooting. |
| 8 · Automate | [08-automate](prompts/08-automate.md), [privacy](prompts/08b-evidence-redaction.md), [commit references](prompts/08c-hash-references.md), [review fix](prompts/08d-codex-pr-review-fix.md) | [automation and review](docs/08-automation.md), [Codex evidence pack](evidence/CODEX_EVIDENCE_PACK.md) | gpt-6-luna / medium, gpt-6.2-sol / medium and low | The workflow encodes commands already proven in stages 4 and 7. |
| 9–18 · v1.1 and v1.2 | [Session index](docs/08-automation.md#version-11-and-12-sessions) | [Evidence index](evidence/README.md), [combined review](docs/17-review.md), [worked examples](docs/18-walkthrough-v1.2.md) | See the session index | The author expanded the product from diagnosis to merges, then to goal selection, lookups and totals. |
| 19 · Ship | [Live verification](prompts/19-ship-live-verification.md) | [Release evidence](evidence/19-ship.md) | gpt-6.2-sol / high | Compare the live build and verify sample downloads. |

The v1.1 round added merge results after the author asked for both matched-only and keep-main outputs. In v1.2, the author changed the starting screen to goal-first, requested all four join directions, then chose shared unique partners and opt-in formatted amount reading after reviewing their effects. The combined review found and fixed two blockers, one major defect and seven minor issues: unsafe worksheet XML, lost date formatting and Excel escape handling were the highest-severity findings. Its remaining uncertainties are listed below.

### Limits and what remains unchecked

Each input file is limited to 12 MiB; a selected table is limited to 50,001 records including its header, 128 columns and 400,000 cells. XLSX has additional ZIP and XML checks and may reject otherwise usable files, including unusual worksheet XML or style references and some comments; checks can include unselected sheets. CSV is strict UTF-8 and values are text. Output limits are listed above.

The reviewed production Chrome automation checked offline behavior, reset/reload, browser storage and 20 generated workbooks. Excel automation opened those workbooks read-only without repair; selected cases checked cells and filtering. Automation did not establish every dialog, visual layout or sorting case. The review left unverified: clean installation; 50,000-row and wide-input stress; maximum package and output stress; independent XML schema validation; peak worker memory; native picker and zoom; screen readers and participant study; manual Excel visual inspection and sorting; the 8 GB laptop trial; and live-site verification. The original CSV Undo byte discrepancy from the test stage remains unattributed. The Vite bundle-size warning also remains.


## Licence

JoinDoctor is licensed under the [MIT License](LICENSE). Copyright 2026 Nishant Gautam.
