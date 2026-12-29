**Combined review complete.** I found and fixed **2 blockers, 1 major defect and 7 minor issues**. All changes are committed locally on `v1.1-merge`. Nothing was pushed.

## Findings by severity

| Severity | Finding | Regression commit | Fix commit |
|---|---|---|---|
| Blocker | Ambiguous worksheet XML could create false matches or silently omit a payment. | `7f12026` | `0c99e24` |
| Blocker | Lost XLSX date formatting could turn a date serial into an eligible ID or payment. | `cfa2268` | `2ae1648` |
| Major | Excel escape handling could corrupt literal values and bypass text-length limits. | `226cb44` | `cca9f84` |

Each regression failed against the original implementation before its fix. Test-only commits temporarily marked those failures as expected. All markers have been removed.

**Minor fixes** covered nondeterministic workbook widths (`160f96d`), incorrect audit goals, misleading guidance, draft labels, malformed worker requests and keyboard focus (`209ca4e`), plus documentation and evidence corrections (`584edb3`).

## Verification

| Check | Result |
|---|---|
| Tests | **228 passed across 24 files**, up from 210 |
| Lint and type-checked build | Passed |
| Offline Chrome | Zero monitored network requests or failures |
| Excel 16.0 | All 20 downloads opened read-only without repair mode |
| Reduced measurement | 3,000 rows per side passed |
| Documentation | 307 relative links resolved |

All four join directions passed the reviewed accounting checks. Collapsing two lookup IDs blocked both existing shared matches. Undo restored the exact original partners. The sample totals reconciled to **440 by ID**, versus 528 if repeated main-row displays were incorrectly added.

## Remaining uncertainty

I reproduced a genuine CSV Undo byte difference caused by SheetJS retaining column-width information from an unrelated workbook. That path is fixed. The original test-stage discrepancy remains unattributed because its failing bytes were unavailable.

The stricter XML checks may reject otherwise usable workbooks. Maximum-size stress, clean installation, native zoom, screen readers, manual Excel inspection and sorting, browser-worker peak memory, the 8 GB laptop trial and analyst study remain unverified. The existing Vite bundle-size warning remains.

## Reports

- [Combined review](docs/17-review.md)
- [Ordered v1.1 review](docs/12-v1.1-review.md)
- [Verification evidence](evidence/17-review.md)

The interruption is documented. Final commit is `584edb3`. The only untracked file is the pre-existing empty current-session handoff.