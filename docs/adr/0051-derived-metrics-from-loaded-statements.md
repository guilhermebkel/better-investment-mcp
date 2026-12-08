# Derived metrics are computed from the loaded statements, not fetched

Date: 2026-12-08.

Status: accepted; implemented with this decision (issue #76). Amended by ADR 0054: the margins, ROE, ROA, `divida_liquida_ebit` and the five-year growth rows are removed (StatusInvest publishes them as `fundamental.*`); the rules below for the rows that remain still hold.

## Context

The statement lines of a company (`statement.*`, from the CVM DFP and ITR files, ADR 0015) hold the numbers an analyst divides to get a margin, a return or a debt ratio. An agent that wants a margin had to read two lines and divide them in its answer, and it had no growth rate at all. The source of those ratios would be a new provider, and a new provider is a new outbound call; the numbers are already in the store.

## Decision

A derived metric is a row of `asset_metrics` with the metric `derived.<name>` (group `derived`). `DerivedMetricService` computes them from the stored `statement.*` rows of one asset, and `LoaderService` rewrites them in the same transaction as a statements load (category `statements`). No source is added, no table is added, and the schema version does not change.

The rows, all of the consolidated statements (`_con`):

| Name | Formula | Unit | Written for |
| --- | --- | --- | --- |
| `margem_bruta`, `margem_operacional`, `margem_liquida` | 3.03, 3.05, 3.11 over 3.01 | `ratio` | quarter, year to date and year |
| `roe`, `roa` | 3.11 over 2.03 (equity) and over 1 (total assets) | `ratio` | year only |
| `divida_bruta` | 2.01.04 plus 2.02.01 | `brl` | balance sheet date |
| `caixa` | 1.01.01 plus 1.01.02 | `brl` | balance sheet date |
| `divida_liquida` | `divida_bruta` minus `caixa` | `brl` | balance sheet date |
| `divida_liquida_ebit` | `divida_liquida` over 3.05 | `ratio` | year only, EBIT above zero |
| `receita_cagr3`, `receita_cagr5`, `lucro_cagr3`, `lucro_cagr5` | compound growth of 3.01 or 3.11 over 3 or 5 years | `ratio` | year only, both ends above zero |

Rules:

- A ratio is written only over a positive denominator. A negative equity gives no `roe`.
- A debt line that a company does not file is zero when the other one is filed; with neither, no debt row is written.
- `roe`, `roa` and `divida_liquida_ebit` use the balance sheet of the same year end. They are not averages over the year, and the guide says so.
- A year is a period of 350 days or more (the same rule as the CVM adapter); the growth rows use years only.
- The version of a derived row is the version of the statement it comes from.
- Each load rewrites all the derived rows of its asset from all the statement rows stored for it, so a later quarter or a corrected file is reflected in the next load.

Not derived:

- EBITDA and its margin. Depreciation is in the indirect cash flow statement (DFC_MI), which the server does not load; deriving it would need a new load, which this decision does not add.
- Banks and insurers. They file other account codes, so they get no derived rows; `fundamental.*` covers them.

Where the statement lines do not exist yet, the answer to a derived query is empty, and the answer says why (ADR 0050 hint, `derived` guide topic).

## Consequences

- Caches written before this change hold no derived rows until the company's next statements load. A version bump of the cache would rebuild them at once, but it would also drop every cached load, so it was not made.
- The coverage view counts the `derived` group under `statements`, so `asset_coverage` has no new category.
- The formulas are checked by unit tests on hand-written statement lines, and by an integration test that the tester runs against a real cache (`integration/derived-metrics.integration.test.ts`); the real-data check is not part of `pnpm check`.
- The views of the cache are replaced on every open of a cache of the current version (`DuckDbSchemaAdapter.refreshViews`, called by `StoreService` when it accepts the file). A cache written before a change to a view (for example `asset_coverage`, which counts the derived rows) gets the current definition at its next open, with no version bump and no rows removed. Only a file that cannot take the views is replaced, as any unreadable cache is (ADR 0004).
- The lines are consolidated. `margem_liquida`, `roe`, `roa` and the CAGR of the net income use line 3.11 (net income, with the share of non-controlling holders), and `roe` and `roa` use the consolidated equity (2.03) and total assets (1). A provider's published margin or ROE (StatusInvest's `fundamental.*`) uses the net income of the controllers (3.11.01), so the two differ by the non-controlling share (3.11.02). The integration test accepts a difference of up to 1 percentage point; WEGE3 in 2024 differs by about 0.7.
- The question of which net income a derived ratio uses is answered here, not per formula: consolidated, always.
