# Fundamentals fall back to the CVM statements when StatusInvest does not answer

Date: 2026-12-08.

Status: accepted; amends ADR 0019 (defaults and fallback) and ADR 0020 (the answer says when a fallback served a fundamental). Implemented with this decision (issue #76, lote F). It does not change ADR 0015: a failure of a CVM load is still reported with its class and never replaced by another source.

## Context

The fundamentals of a stock (`fundamental.*`) come from StatusInvest (ADR 0048). StatusInvest refuses some requests with a 403 when no browser is allowed, and a company can have no row. The statements of the same company are loaded from CVM (ADR 0015), and some indicators that StatusInvest publishes can be computed from them with the same formula. ADR 0054 already keeps the derived names that StatusInvest does not publish; the owner decided that when StatusInvest does not answer, the names it publishes that the CVM statements can compute are filled from the statements, under the same names, so a query for `fundamental.margemliquida` gets a value.

## Decision

1. **Trigger.** A `fundamentals` load of a stock falls back when StatusInvest fails for the asset (any error, a refusal, an unavailable site) or answers with no row for the asset in the window. A load that StatusInvest answered is never replaced, and the statements are not loaded for it.
2. **Statements in the same job.** The fallback needs the statement lines of the asset. When they are not fresh for the window, the statements load runs inside the same job. Its failure is reported with the class of the error (for example `CvmFailureError`), next to the StatusInvest failure.
3. **Indicators.** Only those whose formula matches StatusInvest's, all computed by `DerivedMetricService.computeFundamentals` from the statement lines (the same lines and the same helpers as `derived.*`):
   - `margemliquida` = controllers' net income (3.11.01) over revenue (3.01), in percent;
   - `margembruta` = gross profit (3.03) over revenue, in percent;
   - `margemebit` = EBIT (3.05) over revenue, in percent (StatusInvest's `margemebit`; the derived `margem_operacional` was the same ratio under another name);
   - `roe` = controllers' net income (3.11.01) over controllers' equity at the year end, in percent; the controllers' equity is the total equity (2.03) less the share of non-controlling holders (2.03.09), not the share capital (2.03.01);
   - `liquidezcorrente` = current assets (1.01) over current liabilities (2.01) at the year end, a multiple (the formula is unambiguous in the CVM accounts);
   - `dividaliquida_ebit` = net debt over EBIT, a multiple;
   - `dividaliquida_patrimonioliquido` = net debt over the controllers' equity (2.03 less 2.03.09, as above), a multiple;
   - `receitas_cagr5` and `lucros_cagr5` = five-year compound growth of revenue and of the controllers' net income, in percent.
   Not computed: EBITDA, enterprise value, P/E and every indicator that needs a price (no CVM price); `giro_ativos` and `roa`, whose base StatusInvest does not state in the sample response; the banks' and insurers' indicators, which get no row (the answer says so).
4. **Where the formulas differ.** A ratio over a non-positive denominator gets no row, where StatusInvest publishes a negative value (a negative EBIT or a negative equity). The equity base of `roe` and `dividaliquida_patrimonioliquido` is checked against the published WEGE3 values: with the controllers' equity the ROE is 27.21 (2024) and 36.61 (2025), the published values, and the net debt ratio is -0.198 (2024), the published value; the share capital (2.03.01) gave 80.52 for the ROE, and the total equity gave -0.190 for the net debt ratio. The five-year growth of net income is not checked against StatusInvest's definition; the integration test (`integration/fundamental-fallback.integration.test.ts`) compares the margin and the ROE of WEGE3 for 2024 with the published values, and the tester confirms the tolerances on the first run.
5. **Marking.** The rows keep their names and get `unit = 'derived_from_cvm'` (the unit is free text, so no column is added and `VERSION` does not change). The unit says the scale of the value is StatusInvest's: a margin in percent, a multiple for the debt ratios. The load is recorded in `cache_runs` with the source `cvm-derived` (ADR 0020).
6. **Answer.** When a load served a fundamental this way, `query_sql` says so in one note and the load entry carries `isDerivedFromCvm: true`. This amends ADR 0020, which said the answer does not name the fallback: for this case it does, because the same name can then come from another source and the unit alone is not enough to notice it.
7. **One source per load.** The rows of a fundamental window come from one load, as for every key (ADR 0020): a load that answers replaces the rows of its window, so a later StatusInvest answer replaces the fallback rows and a later failure replaces the StatusInvest rows with the fallback ones.
8. **Key hints.** A removed derived name still points to `fundamental.<name>` (ADR 0054); the fallback fills those names too, so the hint and the answer agree.
9. **Five-year growth needs six years.** `receitas_cagr5` and `lucros_cagr5` need the statements of the year asked and of the five years before it. The fallback does not load more history than the period asks: it writes a growth row only when the base year is among the statements it has (the loaded window and any earlier load). A query with no row for them gets a hint (KeyHintService.explainEmpty) that says six years of statements are needed and how to ask for the earlier year with a filter on `reference_time_start`; the name itself is known, so it is not reported as unknown. Loading more history by default was refused as too costly for a three-year default window.

## Consequences

- A stock with no StatusInvest answer gets its margins, ROE and debt ratios from the statements, with the same names and a visible unit. The values can differ from StatusInvest's by the differences in item 4.
- The fallback runs only in a `fundamentals` load; nothing else falls back to CVM, and no CVM failure is replaced (ADR 0015 still holds).
- The unit `derived_from_cvm` is a new value of the free-text unit column; the data map lists it. Queries that filter on the unit see the marker.
10. **Financial institutions get no rows.** A company is read as financial when its statements hold no cash line (`statement.bpa_con.1_01_01`, caixa e equivalentes de caixa) in any stored period. A bank's CVM statements have revenue from the financial intermediation (3.01) and the totals 1.01 and 2.01, so those lines do not tell it apart (ITUB4 has them), but it files no cash line 1.01.01 (its cash and loans sit under other codes). The same check gates the derived names (ADR 0051): no derived row and no fundamental row for the company, with no ticker list. A company with no statement line at all is read as no company: no row. The current ratio (`liquidezcorrente`) is written only when both 1.01 and 2.01 are stored.
11. **Provisional rows.** A `derived_from_cvm` row is provisional: it is the answer while StatusInvest does not answer, and the next load that StatusInvest answers replaces it (item 7). The `query_sql` note says so, and the get_query_docs topic loading and failures say it too. An answer can hold rows of both units (two assets, one with StatusInvest's values and one with the fallback); the answer does not merge or convert them, so the unit column tells them apart. No new mechanism is added for this.
