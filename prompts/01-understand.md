# Stage 1 of 8: UNDERSTAND  (model: gpt-6.3-astra, effort: high, web search: live)

You are starting a brand-new solo project in this empty repository. Do NOT write application code in this session. Your only job is to understand the problem deeply and write it down.

## The problem (in my words)
I am a business analyst. Several times a month I get two exports of "the same" records from two systems (for example an ERP export and an app export) and have to match them on an ID column with VLOOKUP / XLOOKUP / a merge. Rows silently fail to match, or match twice, and I lose an hour finding out why. Real causes I have hit:
- a placeholder like "MISSING", "N/A", "-" or "0" used as an ID on hundreds of rows, which makes them all "match" each other
- leading zeros stripped on one side (00123 vs 123)
- numbers stored as text, or long IDs turned into 1.23E+11
- trailing spaces, non-breaking spaces (char 160), zero-width characters
- upper/lower case differences, different dash or quote characters
- duplicate keys on one side, so the lookup returns only the first row or the merge multiplies rows
- I picked the wrong column as the key in the first place
Excel just shows #N/A. It never says why.

## The idea
"JoinDoctor": a tool that runs entirely in the browser (no upload to any server). I drop two CSV/XLSX files, it suggests the best key column pair, then diagnoses every reason rows will not match, with counts, example rows, and a plain-language fix for each cause, plus a downloadable cleaned/matched result.

## What to produce
Use web search to check what already exists, then write `docs/01-understand.md` containing:
1. Problem statement and who has it (2-3 concrete personas, one sentence each).
2. Existing alternatives you actually found (name, URL, what it does, what it does not do). Be honest: if something already solves this well, say so and say how JoinDoctor must differ.
3. A failure taxonomy: every distinct cause of a failed or wrong join worth detecting. For each: id, name, a tiny example (left value / right value), how to detect it deterministically, and the suggested fix. Order by how common it is.
4. Scope: what version 1 does, and an explicit non-goals list.
5. Measurable success criteria for version 1 (things a test can check).
6. Risks and open questions (for example file size limits in a browser, Excel date serials, encoding).
Keep it under 400 lines. Plain, direct language. No marketing tone.

When finished, reply with a 10-line summary of the most important findings and anything that surprised you.
