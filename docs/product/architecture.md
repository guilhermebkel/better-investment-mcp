# Architecture

How the server is built. Everything here is the plan the issues follow; a part that is not built yet names the issue that builds it. The reasons are in `docs/adr/`.

## What the server is

An MCP server that gives an AI agent data on Brazilian assets (US stocks later): prices, dividends, fundamentals, company filings, FII monthly data and reports, and macro series. The agent reads everything with one SQL tool over a local DuckDB file that the server fills on demand. Nothing in the server writes to the outside world.

## Tools

Three tools are read-only (`docs/adr/0003-all-data-is-read-through-one-sql-tool.md`, amended by `docs/adr/0056-the-query-reference-is-one-guide-tool.md`), and one sends a notice (`docs/adr/0028-load-callback-to-a-url-the-agent-gives.md`):

- `get_overview`: what the server has, the tables, what is loaded now, and the usage notice.
- `get_guide`: one topic at a time (overview, tables, metrics, sql, search, sources, analysis, fre, limits, derived) with examples that run.
- `query_sql`: one `SELECT` over the tables below.

The skeleton is built in issue #2, the final texts in issue #13.

## The cache

Missing data is downloaded and indexed into a temporary DuckDB file (`docs/adr/0004-no-tool-writes-to-the-outside-world.md`). The file lives in `INVESTMENT_MCP_CACHE_DIR` (default: the system temporary directory), and each load is valid for `INVESTMENT_MCP_CACHE_TTL_SECONDS` (default 86,400). Deleting the file loses nothing. Issue #3 builds it.

The writes run one at a time in the store's write queue, and every statement outside a write waits in the same queue, so no read sees a transaction that is still open (ADR 0060). The full-text index is rebuilt once per load that changed a document, not once per document (ADR 0060).

## Asset identity

An asset is `market:ticker` (`BR:PETR4`, `US:AAPL`), with an `asset_type` in `stock`, `fii`, `fund`, `etf` or `bdr`.

## The query rules

These rules are enforced in code, not in a prompt (`docs/adr/0006-the-query-must-filter-by-market-ticker-and-asset-type.md`). Issue #4 builds the SQL guard.

- Only `SELECT` runs. The connection is read-only; its file system and extension autoload are locked after the full-text extension loads (ADR 0013).
- Every data table in the query must be filtered by `market`, `ticker` and `asset_type`, with equality or `IN` with literal values.
- `asset_metrics` is filtered by `asset_id` and `metric`. `asset_filing_chunks` also needs `document_type` or `filing_id`; `search_chunks` takes the same filters as its arguments, and a mode (`'text'` for now; ADR 0023).
- The catalog tables `asset_coverage`, `load_runs` and `load_files` need no filter.
- A query whose filters cannot be read is refused with an explanation and a corrected example.
- At most 1,024 rows and 50,000 characters per answer; a cut is always reported.
- Before the query runs, the server loads what is missing or expired and returns a `loaded` report.

## Providers

One interface per data category, one adapter per vendor (`docs/adr/0005-one-provider-interface-per-data-category.md`). The environment variable of a category maps each market to a vendor, for example `BR:yahoo,US:yahoo`. No row carries the vendor name: each load records its source in `cache_runs`, and the answer does not name it. Issue #5 builds the registry and the loader.

<!-- providers:start -->
- `QuoteProvider`: prices and splits. `INVESTMENT_MCP_QUOTES_PROVIDER`. Yahoo Finance, the yfinance library, and B3 COTAHIST (daily quotes).
- `DividendProvider`: dividends. `INVESTMENT_MCP_DIVIDENDS_PROVIDER`. Yahoo Finance and the yfinance library.
- `FundamentalsProvider`: yearly fundamentals. `INVESTMENT_MCP_FUNDAMENTALS_PROVIDER`. StatusInvest. When it does not answer for a stock, the indicators the CVM statements can compute are written under the same names, unit `derived_from_cvm` (ADR 0055).
- `StatementProvider`: financial statements (ITR, DFP). `INVESTMENT_MCP_STATEMENTS_PROVIDER`. CVM.
- `FundDataProvider`: periodic fund data (FII monthly). `INVESTMENT_MCP_FUND_DATA_PROVIDER`. CVM (a plain request to StatusInvest can get a 403; see ADR 0048).
- `FilingProvider`: the list of filings. `INVESTMENT_MCP_FILINGS_PROVIDER`. CVM and FNET.
- `DocumentProvider`: document download and text. `INVESTMENT_MCP_DOCUMENTS_PROVIDER`. CVM and FNET.
- `MacroProvider`: macro series. `INVESTMENT_MCP_MACRO_PROVIDER`. BCB SGS.
- `TreasuryProvider`: Tesouro Direto prices and rates per bond family. `INVESTMENT_MCP_TREASURY_PROVIDER`. Tesouro Transparente.
- `ExpectationsProvider`: annual market expectations (the BCB Focus survey). `INVESTMENT_MCP_EXPECTATIONS_PROVIDER`. BCB Olinda.
- `IdentifiersProvider`: a ticker's CNPJ and ISIN, from the B3 listing and detail. `INVESTMENT_MCP_IDENTIFIERS_PROVIDER`. B3.
- `RegistryProvider`: a company's legal name, sector and situation, and its IR site, activity and previous legal name from CVM's FCA form. `INVESTMENT_MCP_REGISTRY_PROVIDER`. CVM.
- `FxProvider`: the closing PTAX rate of a currency per day. `INVESTMENT_MCP_FX_PROVIDER`. BCB Olinda.
- `FundProvider`: a fund's registry, daily quota and holdings, keyed by CNPJ. `INVESTMENT_MCP_FUND_PROVIDER`. CVM.
- `DisclosuresProvider`: a company's reference form, securities holdings and governance rows (FRE, VLMO, CGVN). `INVESTMENT_MCP_DISCLOSURES_PROVIDER`. CVM.
- `ProceedingsProvider`: CVM sanctioning proceedings, linked to a stock only by the defendant's name (ADR 0029). `INVESTMENT_MCP_PROCEEDINGS_PROVIDER`. CVM.
- `SectorProvider`: IBGE SIDRA, the number of companies by CNAE class (`BR:sector:<code>`, `sector.companies`). `INVESTMENT_MCP_SECTOR_PROVIDER`. IBGE.
- `IndexMembershipProvider`: the weight of a stock in the B3 indexes ISE, ICO2 and IDIVERSA (`index.*`); IGPTW answered HTTP 403 on 2026-11-14 (ADR 0031). `INVESTMENT_MCP_INDEX_MEMBERSHIP_PROVIDER`. B3.
- `ComplaintsProvider`: complaints finished per trade name and month, found by a term (`BR:complaints:<TERM>`, `asset_complaints`). `INVESTMENT_MCP_COMPLAINTS_PROVIDER`. Consumidor.gov.br (ADR 0033).
- `BankingProvider`: the total assets and the credit portfolio of a listed bank's group, per quarter, and their share of the file (`banking.*`), linked by the CNPJ root. `INVESTMENT_MCP_BANKING_PROVIDER`. BCB IF.data (ADR 0034).
- `NewsProvider`: news articles by term (`BR:news:<TERM>`, `asset_news`), the last 3 months. `INVESTMENT_MCP_NEWS_PROVIDER`. GDELT DOC 2.0 (ADR 0041).
- `TelecomProvider`: mobile accesses per operator. Not built: Anatel is blocked (HTTP 403) and its terms could not be read (ADR 0035).
- `ElectricityProvider`: consumers or energy per distribution company. Not built: ANEEL's portal could not be reached (ADR 0036).
- `HealthPlansProvider`: beneficiaries per health plan operator. Not built: no terms page was found and the monthly files are over 1 GB (ADR 0037).
- `InsuranceProvider`: premiums per insurer. Not built: SUSEP's pages answer HTTP 404 (ADR 0038).
- `FuelProvider`: fuel sales per distributor. Not built: the dataset's licence is CC BY-ND, and the owner decides on derived values (ADR 0039).
- `AviationProvider`: passengers per airline. Not built: ANAC's open data host could not be reached (ADR 0040).
- `SanctionsProvider`: CEIS and CNEP sanctions of a company, linked to a stock by the 8-digit CNPJ root (ADR 0049). `INVESTMENT_MCP_SANCTIONS_PROVIDER`. CGU.
<!-- providers:end -->

`scripts/source-coverage.json` classifies each provider as `implemented`, `planned` or `excluded` with a reason, and `pnpm source:drift` fails when this list and that file disagree.

## Vendors today

| Vendor | Gives | Issue | Notes |
| --- | --- | --- | --- |
| Yahoo Finance | quotes, dividends, splits, asset summary | #6 | Built. |
| BCB SGS | macro series | #7 | Built. Open data. |
| StatusInvest | fundamentals, FII monthly data | #8 | Built. A plain request can get a Cloudflare challenge (HTTP 403), depending on the client and the address; after a 403 it is read through a local browser when one is installed (`INVESTMENT_MCP_BROWSER=auto`, the default; ADR 0048). |
| CVM | filings list (IPE, ITR, DFP, FRE, the eventual fund file), ITR and DFP statements, FII monthly files, the company list that maps stock tickers to CNPJ | #9, #11, #28 | Built. The primary source of what it carries, with the version and the file of each row. A stock ticker maps through the company list; a FII ticker maps through a short curated list; any other ticker is pending. The reference form (FRE) has no item text in the open data. |
| FNET | FII management reports: listing by CNPJ and PDF text (ADR 0015); the CVM eventual fund file also links them | #12, #28 | Built, opt-in with `BR:fnet`. A load needs the CNPJ of the fund, which the CVM company list gives. |

## Layers

`src/` follows the layers in `docs/code-standards.md`. The data flows like this:

1. `src/Setup/` starts the program. `src/Surfaces/` exposes the operations over MCP.
2. An operation in `src/Operations/` validates its input and calls services.
3. `QuerySqlOperation` calls the SQL guard, then the loader, then the read-only connection.
4. The loader asks the provider registry for an adapter per category and market, and writes the rows in one transaction per run.
5. Adapters in `src/Adapters/<Vendor>/` are the only code that reaches the network, and only to the hosts they declare.

## Safety in code

- Third-party document text is data and never an instruction.
- API keys and environment values are never returned or logged (`RedactUtil`).
- Nothing in `src/` runs a command on the host, except the browser the optional browser adapter starts (ADR 0048).
- The network exits only through adapters, to the hosts of the configured sources.
- The usage notice: the output describes and locates information; it is not investment advice.

## Not in scope of the product

Portfolio positions, investment recommendations and any calculation (returns, covariance, VaR). The agent computes in SQL.
