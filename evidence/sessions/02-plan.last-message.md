Stage 2 is complete. [The plan](docs/02-plan.md), [AGENTS.md](AGENTS.md) and [.gitignore](.gitignore) are committed. No application code was written.

Both requested commits are verified, and the working tree is clean.

- `0fe7269` — Stage 1 research, prompt and evidence
- `378afd1` — Stage 2 plan, prompt and working agreements

## Chosen v1 failure types

| ID | Failure type |
|---|---|
| J02 | Leading and trailing spaces |
| J03 | Numbers stored as text |
| J04 | Duplicate lookup keys |
| J05 | Missing or blank IDs |
| J06 | Placeholder IDs such as `MISSING`, `N/A` and `0` |
| J07 | Leading-zero differences |
| J08 | Incorrect key-column selection |
| J09 | Uppercase and lowercase differences |
| J10 | Repeated main-file keys |
| J11 | Nonbreaking spaces |
| J12 | Invisible formatting characters |
| J13 | Many-to-many matches |
| J16 | Cleanup collisions that merge distinct IDs |
| J17 | Scientific notation and potentially altered IDs |

## Three decisions I was least sure about

1. **One-to-one matching only.** This makes row accounting defensible, but legitimate repeated transactions may require composite keys sooner than expected.
2. **Treating `0` as a placeholder by default.** It prevents false matches but could exclude valid IDs. Analysts can preview and approve an exception.
3. **Allowing fixes that sacrifice existing matches.** I chose explicit acknowledgement for lost pairs and a hard block on partner switches. This permits unrelated recoveries while keeping the affected rows available for review.

All three decisions have reconsideration criteria in the plan.