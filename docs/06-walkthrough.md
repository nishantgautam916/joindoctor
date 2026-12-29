# Sample walkthrough

This is the original diagnosis walkthrough. For current v1.2 examples of all four goals, see [v1.2 worked examples](18-walkthrough-v1.2.md).

The figures below come from the bundled `erp-export.csv` and `app-export.csv` run through `Session`, the same engine path used by the page. Each file has 40 data rows and four fields. Row references include the header: the first data row is `L:2` or `R:2`.

## 1. Load the sample files

Open JoinDoctor and choose **Try with sample data**. It loads the ERP file on the left and the app file on the right, then moves to ID column suggestions. No file picker is needed. Each table preview contains 40 rows and shows its field names and first records.

## 2. Confirm the ID columns

The first suggestion is `Order ID` ↔ `Reference` (column 1 on each side). It reports **22 unique pairs**, **25 shared IDs**, **27/40 left rows** and **28/40 right rows** with hits, and **9 repeated rows**. The page does not select a suggestion automatically. Select it and confirm the columns.

## 3. Read the initial report

The report starts with **22 approved pairs**. These are all exact; there are no cleaned pairs yet. The original and approved totals are the same.

| Outcome | Left | Right |
| --- | ---: | ---: |
| Exact | 22 | 22 |
| Cleaned | 0 | 0 |
| Excluded | 4 | 3 |
| Ambiguous | 5 | 6 |
| Left only | 9 | 0 |
| Right only | 0 | 9 |

The totals account for all 40 rows on each side. The set of distinct codes in this sample report is **12**: J02, J04, J05, J06, J07, J09, J10, J11, J12, J13, J16 and J17. Some codes appear more than once for different proposals. J08 is not raised for these columns.

Findings overlap. For example, a row can appear in a duplicate finding and a cleanup collision. Do not add finding row counts or their proposed gains together. Expand a finding for its explanation and examples, or use **Inspect all affected rows** to page through up to 50 at a time.

## 4. Preview a single fix

The `Trim outer spaces` (J02) finding offers a J02 preview. Choose **Preview J02**. The preview totals are:

| Change | Left | Right | Meaning |
| --- | ---: | ---: | --- |
| Kept | 22 | 22 | The same partner remains. |
| At risk | 0 | 0 | No approved pair would break. |
| Recovered | 1 | 1 | One previously unmatched pair is proposed. |
| Needs a decision | 17 | 17 | Other rows remain excluded, ambiguous or unmatched. |

The recovered pair is `L:22` ↔ `R:22`; both original IDs are `JD-3121` with an ordinary trailing space on the left. The preview projects 23 total pairs: 22 exact and one cleaned. There are zero newly excluded rows, zero new repeat groups and zero collision groups. The preview changes only the proposal.

## 5. Apply, inspect and undo

Choose **Apply preview**. The report shows 23 approved pairs, with the original baseline still at 22. The recovered pair is now cleaned relative to that baseline. **Undo** restores the 22-pair baseline and its original policy.

## 6. Download the audit

Choose **Download XLSX**. The workbook has `Summary`, `Matched`, `Left`, `Right` and `Findings` sheets. `Matched` contains one row for each approved pair. `Left` and `Right` each retain every source row once, including exclusions, ambiguous groups and unpaired records. The findings sheet describes detections and possible proposals; its totals are not additive.

## 7. Review a risk before approval

The report also offers a combined proposal with all six cleanup rules. On this sample it would recover seven pairs, but it would put one existing pair at risk: **21 kept pairs per side, 1 at-risk pair per side, 7 recovered pairs per side and 11 unresolved rows per side**. The page puts at-risk rows first and identifies the old pair. Approval is disabled until the analyst acknowledges the loss; any partner switch blocks approval entirely. Review those rows before deciding whether to continue.
