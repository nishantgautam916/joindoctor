# Stage 7 release rehearsal

## Clean checkout

The release candidate was `4f9177d68bf80ad3c258bc1d5202e140a161e715` on `stage-5-review`. I used `git clone --no-local --single-branch --branch stage-5-review` from the local repository into Windows temporary storage outside the workspace. Git status was clean before installation and after the checks. Both temporary clones were removed after comparison.

The first clone at `40716f1` passed the checks but differed from the workspace build. Windows checkout converted the HTML and both sample CSVs to CRLF. This also changed the JavaScript hash because Vite embeds both CSVs. I pinned those inputs to LF in `.gitattributes`, rebuilt in the workspace and repeated the rehearsal from a new clone.

Windows, Node 24.14.1, npm 11.11.0 and Vite 7.3.8. Commands ran one at a time.

1. `npm ci` in the new clone installed 139 packages. npm reported zero vulnerabilities.
2. `npm run lint` passed in the workspace and clone.
3. `npm test -- --maxWorkers=1 --no-file-parallelism` passed all 133 tests across 12 files in each.
4. `npm run build` passed both TypeScript checks and the production build in each. Vite warned about the 564.62 kB JavaScript chunk, which includes the worker and parsers. The gzip estimate was 188.65 kB.
5. I compared the complete relative file lists and raw bytes under both `dist/` directories. All five files matched. The HTML used relative script and stylesheet paths.

| File | Bytes | SHA-256 |
| --- | ---: | --- |
| `assets/index-eU7mOxx_.js` | 564621 | `282c800080630266b9f7b31bc408950f3fbe42ac5412239ea0a1c28c1ef092d9` |
| `assets/index-RXhf1K5w.css` | 7579 | `db02c3c5e4151eaa0da5d7dc4a002e724c3d4e8478922a92dc7fc7910cea0d34` |
| `index.html` | 2069 | `9a043ece32276bff0ff95d05bc0a65908fc466f81f3d73cd1b52f5cdf5eba816` |
| `samples/app-export.csv` | 1161 | `92cefa0792d3e1c9beab01fc17527b45e012403e316ef4974a167fb1e6e9bb32` |
| `samples/erp-export.csv` | 1154 | `62d6ae27c5207a62832bc1f3bc056e0b9452b305ee9c0ce29454cf6d879e0e51` |

## Browser rehearsal

I ran `node tests/production.mjs` in both locations with `JOINDOCTOR_SMALL=1` for the 3,000-row-per-side cancellation case. Chrome 159.0.8154.113 used a fresh profile. The workspace served `http://127.0.0.1:49693/joindoctor/` and the clean clone served `http://127.0.0.1:60564/joindoctor/`.

Both runs passed. After the sample button was ready, the test blocked HTTP and HTTPS and emulated offline conditions. Each run recorded **zero network requests, six local Blob events and zero logged failures** during the offline exercise.

- Keyboard selection confirmed Order ID on the left and Reference on the right. The sample showed 22 approved pairs. J02 proposed 23 with one recovered and zero at risk. Apply reached 23 and Undo restored 22.
- The downloaded workbook opened with all five sheets. Summary showed 22 pairs and no rules. Matched ended at row 23 and both source sheets reached row 41. Focus returned to Download.
- Mixed XLSX and CSV input, error recovery, inert markup, loss acknowledgement, keyboard override, pagination, reset, cancellation and restart passed. Storage remained empty. Reload after restoring the network returned to empty file selection.
- The key assertion exposed two errors in the walkthrough. I corrected the column order and the field count to four per table. A direct Session run confirmed the suggestion, baseline and both preview totals.

## Deployment rehearsal

A local YAML structure check verified the triggers, main guard, permissions, full action commit pins, command order, artifact path and deploy dependency. The rehearsal covered local checks only. The 50,000-row cancellation case and performance benchmarks were outside this rehearsal.

## Live verification on 28 December 2026

The author reported that the repository became public and Pages used GitHub Actions. Two runs failed only at the publish step before Pages was enabled. The manual [Deploy JoinDoctor run 52247364223](https://github.com/nishantgautam916/joindoctor/actions/runs/52247364223) succeeded on `main` at `c957e608669ebccf69aaf1c760191f7ea72d41af`. This first release had no predecessor. The [rollback procedure](../docs/07-ship.md#rollback) starts with unpublishing the site. The verified revision for later rollbacks is `c957e60`.

I fetched the [live page](https://nishantgautam916.github.io/joindoctor/) and its two linked assets over HTTPS. All returned HTTP 200. After `npm ci` installed 139 packages, `npm run build` passed both TypeScript checks and Vite with the same chunk-size warning as the rehearsal. The live SHA-256 hashes matched both the local build and the table above.

| Path under /joindoctor/ | Content type | Bytes |
| --- | --- | ---: |
| Page | text/html | 2,069 |
| assets/index-eU7mOxx_.js | application/javascript | 564,621 |
| assets/index-RXhf1K5w.css | text/css | 7,579 |

Fresh Chrome 159.0.8154.113 displayed **Try with sample data**. The original 10-second wait expired on initial load in three attempts and on uncached reload in another. An in-memory run with a 60-second wait passed. I extended only the two live navigation waits to 60 seconds in `tests/production.mjs` and reran `node tests/production.mjs --live` with `JOINDOCTOR_SMALL=1`. It exited 0.

- After readiness the test blocked HTTP and HTTPS and emulated offline conditions. Keyboard selection confirmed Order ID and Reference for the two 40-row samples. J02 proposed 23 pairs from 22, with one recovered and zero at risk. Apply reached 23 and Undo restored 22.
- The downloaded workbook contained Summary, Matched, Left, Right and Findings. Summary B9 was 22 and B7 began with `Rules none`. Matched had 22 pairs through row 23. Left and Right reached row 41.
- Reset, cancellation with 3,000 rows per side, restart, keyboard navigation and browser storage checks passed. The offline interval recorded **0 network requests, 6 local Blob events and 0 logged failures**. After network access resumed, reload returned to empty file selection.
