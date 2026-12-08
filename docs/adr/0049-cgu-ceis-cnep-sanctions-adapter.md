# CGU: CEIS and CNEP sanctions from the download host

Date: 2026-12-08.

Status: accepted; implemented with this decision. It partly supersedes ADR 0042: the download files are now read, and the terms page is still not read.

## Context

ADR 0042 (2026-11-15) stopped the source because the terms page answered a captcha and no terms text could be read. The download files were not tried then.

On 2026-12-08 the download host was checked from the dev container with a plain request:

- The files are `https://dadosabertos-download.cgu.gov.br/PortalDaTransparencia/saida/ceis/YYYYMMDD_CEIS.zip` and `.../saida/cnep/YYYYMMDD_CNEP.zip`. The file of 2026-12-07 (`20261207`) answered HTTP 200.
- A date with no file answers HTTP 403 on this host. An absent file and a refused one therefore look the same at the status code.
- The CSV inside is read as Latin-1, with `;` as separator, quoted fields, dates as DD/MM/AAAA and the CNPJ without a mask.
- The headers of both real files (2026-12-07) were read: CEIS has 24 columns and CNEP has 25 (CNEP adds `VALOR DA MULTA`). Every mapped column matches its header exactly, except the scope column, which the CGU spells `ABRAGÊNCIA DA SANÇÃO` (one N). The adapter reads both spellings. The columns not mapped are `CADASTRO`, `TIPO DE PESSOA`, the two `NOME ...` and `RAZÃO SOCIAL` columns of the registry, `PUBLICAÇÃO`, `DETALHAMENTO DO MEIO DE PUBLICAÇÃO`, `DATA DO TRÂNSITO EM JULGADO`, `UF`, `ESFERA`, `DATA ORIGEM INFORMAÇÃO`, `ORIGEM INFORMAÇÕES`, `OBSERVAÇÕES` and, in CNEP, `VALOR DA MULTA`. The adapter reads the columns by their header names and fails with a message that names a missing required column.

## Decision

1. A new adapter, `CguSanctionsAdapter` (`src/Adapters/Cgu/`), fills `asset_sanctions` for the stock. It has its own `HttpAdapter` with the exact host allowlist `dadosabertos-download.cgu.gov.br` and a 100 MiB limit. It does not use the browser adapter or the fallback (ADR 0048): the browser is not used for this host.
2. The file is found by date. The adapter tries today in UTC-3 and then the 9 days before it. A 403 or a 404 on a date counts as an absent file, and the next older date is tried. When no file is found in the 10 days, the load fails with a clear error and writes no row. Any other status fails at once.
3. A row is linked to a stock by the 8-digit root of its CNPJ (ADR 0032, D6). A branch of the same company is linked; no name match is made.
4. The table is `asset_sanctions`, keyed by `(asset_id, source_list, sanction_code)`, with `source_list` CEIS or CNEP. It holds the sanction's category, body, scope, legal basis, process number, the dates as DATE, and `file_date`, the date of the file used.
5. The provider `SanctionsProvider` is `implemented` in `scripts/source-coverage.json`; the selector is `INVESTMENT_MCP_SANCTIONS_PROVIDER` with the default `BR:cgu`.
6. The captcha on the terms page is not bypassed, and that page is not read by the server.

## Terms, licence and attribution

- The terms page was not read in this decision. The owner has decided that using the files on the owner's own machine is not a problem.
- The licence and attribution of the files are not confirmed here. The source of the dataset ANP had a CC BY-ND 3.0 licence (ADR 0039); the CGU licence has to be confirmed by the owner before anything is redistributed.
- The cached CSV may count as a derivative work if it is redistributed. Redistribution, and any published derived values, wait for the owner's decision.
- The attribution phrase to quote in the guides is the owner's to paste. Until it is pasted, the guides say only that the licence and attribution are not confirmed.

## Consequences

- `asset_sanctions` is a new table; the schema version is 14. An older store is rebuilt when it is opened (`DuckDbSchemaAdapter.VERSION`).
- A 403 from this host is read as an absent file. If the host blocks the server, the load says that no file was found in 10 days, not that the server was blocked.
- An optional column with a misspelt name is not an error by itself: its field is null. This happened once (the scope column), and it was found only by a check on the real header. The integration test `integration/cgu-sanctions.integration.test.ts` now checks the header of the latest CEIS and CNEP files with `CguSanctionsAdapter.findMissingColumns`, and fails when a mapped column is missing.
- The integration test in `integration/cgu-sanctions.integration.test.ts` reaches the real host, and is skipped where the host does not answer. It was not run for this decision.

## Owner's decisions still open

- Licence and attribution of the CGU files, and the attribution phrase for the guides.
- Whether a cached CSV may be kept or shared, given the derivative caution above.
