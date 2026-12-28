# JoinDoctor

JoinDoctor compares two local CSV or XLSX tables using ID columns confirmed by an analyst. It reports exact matches, exceptions and proposed cleanup, then exports an XLSX audit workbook.

When a lookup misses rows or repeats an ID, the exports alone do not say whether the cause is a blank, placeholder, type difference, spacing, case, unsafe cleanup or a genuinely absent record. JoinDoctor keeps every source row visible and accounts for it as matched, excluded, ambiguous, one-sided or still needing a decision.

Its key feature is a before-approval preview of which rows a fix recovers and which existing pairs it puts at risk. A partner switch blocks approval; dropping approved pairs requires acknowledgement.

## Try it

[Open JoinDoctor](https://nishantgautam916.github.io/joindoctor/)

Choose **Try with sample data** to load the two invented exports included with the app. The walkthrough with the sample's actual counts is in [docs/06-walkthrough.md](docs/06-walkthrough.md).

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

The product taxonomy defines 14 findings. The sample may not trigger all of them.

| ID | Finding | What it identifies |
| --- | --- | --- |
| J02 | Trim outer spaces | Ordinary spaces at either end of a text ID. |
| J03 | Write numbers as text | Eligible XLSX integer and text IDs with the same decimal spelling. |
| J04 | Repeated right ID | Multiple right rows in an ID group. |
| J05 | Missing ID | Absent, visually blank or control-only IDs. |
| J06 | Placeholder ID | Values on the editable placeholder list, including hidden variants. |
| J07 | Strip leading zeros | Digit strings that become equal after zero removal; collisions are held. |
| J08 | Check column choice | No exact overlap or an alternative with more unique pairs; suggestions still need confirmation. |
| J09 | Lowercase text | IDs that differ only under JavaScript `toLowerCase()`. |
| J10 | Repeated left ID | Multiple left rows in an ID group. |
| J11 | Replace nonbreaking spaces | U+00A0 or U+202F changed to ordinary space. |
| J12 | Remove invisible marks | U+200B–U+200D, U+2060 or U+FEFF removed in an explicit proposal. |
| J13 | Many-to-many group | Repeated IDs on both sides; all members remain ambiguous. |
| J16 | Cleanup collision | Distinct original IDs collapse on one side; the group cannot match. |
| J17 | Scientific notation | Exponent text held for review, or exponent-style numeric display noted. |

## Supported inputs and limits

JoinDoctor accepts CSV and XLSX in any combination. It uses one confirmed column per table and assumes one record per ID. CSV fields are text. XLSX number, text, date, formula and display information are kept separate; formulas are not evaluated.

- Each input file is nonempty and no larger than 12 MiB.
- A selected table has at most 50,001 records including the header, 128 columns and 400,000 cells. CSV scan limits include preamble records.
- CSV must be strict UTF-8, with or without an initial BOM; comma, semicolon and tab are supported. Quotes and record widths must be valid, record line endings consistent, and NUL characters are rejected.
- XLSX must be a standard, unencrypted, single-volume workbook with stored or deflated ZIP entries. Preflight limits are 512 ZIP entries, 40 MiB expanded data and 800,000 worksheet cell tags across the workbook. Selected data rows have a 24-million combined character limit across stored values, formula text and display text.
- XLSX includes hidden and internal blank rows through the last cell with a value, formula or error. Formatting alone does not extend the selected range. CSV logical records retain quoted newlines as one record; a genuinely empty record is counted as a blank row.
- Audit output is limited to 1,048,576 rows and 16,384 columns per sheet, 32,767 characters per field, 2.4 million cells and 32 million text characters across the workbook. JoinDoctor refuses oversized output instead of truncating it.

The XLSX reader applies conservative ZIP and XML checks. It can reject otherwise usable workbooks when it cannot establish that values and coordinates survive import. A values-only UTF-8 CSV with IDs stored as text is the fallback.

## Privacy and verification

The reviewed production build bundles its assets and samples, uses a local worker, blocks network connections and has no browser-storage path. The Stage 5 Chrome check served the built app at a project subpath, blocked HTTP and HTTPS after readiness, monitored page and worker traffic, inspected console/runtime events, checked browser storage and reload, and exercised sample, upload, preview, undo and download workflows. It recorded zero network attempts and zero logged failures. XLSX export tests inspected all five sheets and underlying XML for formulas and external links; source-derived values were written as literal strings.

File data is processed in browser memory and included in the workbook only after an explicit local download. Reset or reload clears the run. The checks cannot establish what browser extensions, OS crash reporting, memory management or a synced download folder do. Save the output in a destination appropriate for its contents. Development mode was not included in the offline production check.

## Known limitations

The tool cannot establish that two identical IDs refer to the same business entity, infer a missing record's cause, or recover digits already lost by an upstream export. Key suggestions can be wrong, so check known records against another field. In the local v1.2 build, main rows can share a single lookup answer. Keep-lookup mirrors this, and full accepts either direction. Many-to-many and cleanup collisions still need a decision in merges. Unicode cleanup is deliberately narrow; lowercasing is not full Unicode case folding.

The 8 GB laptop timing trial, full XLSX expansion/output stress at the maximum limits, native browser zoom, screen-reader behavior, Excel desktop behavior and participant study remain unverified. T10 and T11 remain unrun. The 50,000-row benchmark and memory measurement recorded in [evidence/04-test.md](evidence/04-test.md) are measurements, not those acceptance trials. Worker startup/transport recovery and two minor internal cleanup items remain in the review backlog.

## How it was built

The project was produced in eight planned stages. Prompts link to the stage briefs; output links point to the main document or evidence record.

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


## Licence

JoinDoctor is licensed under the [MIT License](LICENSE). Copyright 2026 Nishant Gautam.
