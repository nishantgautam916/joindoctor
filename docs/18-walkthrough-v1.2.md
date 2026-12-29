# v1.2 worked examples

These figures come from the bundled `erp-export.csv` and `app-export.csv` and the session, directional, group and formatted-number tests. Each file has 40 data rows. Confirm `Order ID` ↔ `Reference` before following an example.

## Find unmatched rows

At baseline the report shows **24 exact pairs** using **24 main rows** and **23 lookup rows**. Of the 25 shared IDs, 22 occur once on each side. Two main rows share one lookup row. The report shows **4 excluded main rows**, **3 excluded lookup rows**, **3 ambiguous main rows**, **5 ambiguous lookup rows** and **9 rows only on each side**. That leaves 16 main and 17 lookup rows outside the matches.

Previewing **Trim outer spaces** keeps **24** pairs, puts **0** at risk, recovers **1** pair and leaves **15 main rows** and **16 lookup rows** unresolved. `L:22` ↔ `R:22` is the recovered `JD-3121` pair. Apply reaches 25 pairs. Undo returns to 24.

## Merge the two files

On the bundled sample, **Matched rows only** emits **24 pairs**; **Keep every main-file row** keeps all **40** main rows; **Keep every lookup-file row** keeps all **40** lookup rows; and **Keep everything** emits **56 rows**: **26 pairs** and **30 unpaired rows**. The sample has **25 shared IDs** and includes one-sided repeats: main records `L:32` and `L:33` (`JD-3131`) share lookup record `R:33`. In the main-oriented results, `L:31` (`JD-3130`) has two lookup candidates, `R:31` and `R:32`, so no lookup fields are chosen and the reason is **“This ID occurs more than once in app-export.csv (lookup file).”** These counts are the sample baseline in the reviewed build notes.

The directional synthetic tests separately verify the exact output rows and reasons for all four CSV/XLSX combinations.

## Bring over columns

Select fields from the lookup table and confirm. In the bundled sample, main records `L:32` and `L:33` (`JD-3131`) both receive fields from the single lookup record `R:33`, marked **Shared lookup row**. The `JD-3130` lookup candidates are left blank as described above. The lookup result and Not merged sheet preserve the reasons for rows with no safe answer.

## Add up values per ID

The sample has **25 shared IDs** and **28 lookup contributions**. The **By ID** sheet sums them once to **440**. Repeated main rows display group results, so summing those displays gives **528** and double-counts some groups. After approved trim the By ID sum is **468**; Undo restores **440**. The Lookup rows sheet is the transaction ledger.

The bundled sample uses ordinary decimal text and therefore cannot illustrate formatted-number parsing. The dedicated test fixture exercises that setting: before opting in, totals with invalid text are withheld. The preview for **Read formatted numbers** reports **1** previously withheld group becoming complete and shows examples in lookup order, including `1,200` → `1200`, `1,20,000` → `120000`, `₹500` → `500`, `Rs. 500` → `500`, and `$1,200.50` → `1200.5`. After approval, one By ID row is **123400.6**; another remains **Total withheld**, with **Partial total 6.75** beside **Unreadable rows (N) 1**. The original result returns on Undo.

## What a blank means

| Situation | Exact explanation shown |
|---|---|
| No match | **No eligible row in [other file] matches this ID under the approved settings.** |
| Repeated lookup | **This ID occurs more than once in [lookup file].** |
| Many-to-many | **This ID occurs more than once in both [main file] and [lookup file].** |
| Placeholder | **The ID is on the placeholder list.** |
| Blank ID | **The ID is blank or contains only spaces or hidden characters.** |
| Cleanup collision | **An approved change made different IDs look the same within a file.** |
| Withheld total | **Total withheld**; Total is blank and Rows added is zero. A checked partial may be shown separately. |

Names in brackets are replaced by the chosen file basenames and roles. A missing amount is reported separately from an invalid amount; blank amounts do not increase N.
