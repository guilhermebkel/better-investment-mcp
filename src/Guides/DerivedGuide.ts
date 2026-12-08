export const DERIVED_GUIDE = `# Derived guide

A derived metric is a value that the server computes from the statement lines of a company (statement.*, the consolidated DFP and ITR filings loaded from CVM). Its metric is derived.<name>, in asset_metrics, and it is written in the same load as its statement lines, so it is read like any other metric. The names, their units and their formulas are in topic metrics.

For margins, returns, net debt over EBIT and five-year growth, use fundamental.* first: StatusInvest publishes them, in percent. Use derived.* for net debt, cash and three-year growth.

## Growth

Growth over N years needs N+1 years of statements (3 years need 4), so the default period of three years writes none: ask for the earlier year with a filter on reference_time_start, which loads from there. The row that ends in 2025 starts in 2022 for N = 3:
\`\`\`sql
SELECT reference_time_end, value, unit FROM asset_metrics WHERE asset_id = 'BR:stock:PETR4' AND metric = 'derived.receita_cagr3' AND reference_time_start >= '2021-01-01' ORDER BY reference_time_end
\`\`\`

A growth is a fraction (0.10 is 10%). It is not written when either end is zero or negative. A growth row ends at the later year and starts at the earlier one.

## Rows

Each row has the period it covers in reference_time_start and reference_time_end, the unit, and the version of the statement it comes from.

EBITDA is not derived by the server. StatusInvest publishes fundamental.margemebitda, fundamental.ev_ebitda and fundamental.dividaliquida_ebitda, so use those. Banks and insurers get no derived rows. Topic sources lists these gaps.

## Examples

Net debt at each year end:
\`\`\`sql
SELECT reference_time_end, value, unit FROM asset_metrics WHERE asset_id = 'BR:stock:PETR4' AND metric = 'derived.divida_liquida' ORDER BY reference_time_end
\`\`\`

Net margin of each year, from StatusInvest (in percent):
\`\`\`sql
SELECT reference_time_start, value, unit FROM asset_metrics WHERE asset_id = 'BR:stock:PETR4' AND metric = 'fundamental.margemliquida' ORDER BY reference_time_start
\`\`\`

## When a derived metric is missing

A derived name that is not stored for the asset gives no row. The statement lines it needs are not loaded yet, or the company does not file them (a bank or an insurer). Then read the lines and compute the value in the answer:

\`\`\`sql
SELECT reference_time_start, reference_time_end, metric, value, version FROM asset_metrics WHERE asset_id = 'BR:stock:PETR4' AND metric IN ('statement.dre_con.3_01', 'statement.dre_con.3_11') AND reference_time_start >= '2024-01-01' ORDER BY reference_time_end, metric
\`\`\`

The lines behind the derived metrics:
- statement.dre_con.3_01 revenue, 3_11 net income (consolidated)
- statement.bpa_con.1_01_01 cash, 1_01_02 short-term investments
- statement.bpp_con.2_01_04 short-term loans, 2_02_01 long-term loans

## See also

- metrics: the names, units and formulas.
- sources: the known gaps.
`;
