---
name: add-detector
description: Add a JoinDoctor detector while preserving row identity and approval invariants.
---

# Add a detector

Use this workflow for detector changes in `src/engine/`.

1. Read `AGENTS.md`, `docs/01-understand.md`, `docs/02-plan.md`, `docs/03-build-notes.md`, and `docs/05-review.md`. Keep the finding ID stable and confirm the intended finding, safety boundary, and existing simulation model.
2. Add a synthetic failing fixture pair first. State expected source row IDs, typed keys, reason, next action, and proposal effect independently of the implementation. Include positive, negative, boundary, duplicate, collision, exclusion, reverse-input, and combination cases as applicable.
3. Implement the detector in the pure engine. Keep it independent of DOM, worker, I/O, and parsing libraries. Never resolve ambiguity by input order or silently deduplicate.
4. Add the corresponding fix simulation rule only when the detector supports a proposed fix. Recompute from original rows in fixed rule order and preserve partner-switch blocking, loss acknowledgement, stale-preview checks, approval, and Undo behavior.
5. Add an invariant test asserting both snapshot and preview partitions by exact row ID sets and totals. Check reciprocal unique partners, no excluded/ambiguous matches, collision holds, side symmetry, and the expected approval/Undo result.
6. Update the analyst walkthrough with the synthetic example and verified counts. Update the README finding table and any report/export explanation so advice, preview, and approved results agree.
7. Definition of done: run `npm run lint`, `npm test`, and `npm run build`; record checks, limitations, and unrun work in `evidence/`; inspect staged changes for private input, generated output, and unrelated edits; commit as `stage(n): summary` using the actual stage number.
