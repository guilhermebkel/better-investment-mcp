export const DERIVED_GUIDE = `# Derived guide

A derived metric is a ratio or a growth rate that the server computes from the statement lines of a company (statement.*, the consolidated DFP and ITR filings loaded from CVM). Its metric is derived.<name>, in asset_metrics, and it is written in the same load as its statement lines, so it is read like any other metric.

## Names

- derived.margem_bruta, derived.margem_operacional, derived.margem_liquida: gross, operating and net margin (ratio). Quarters and years get them; a year to date gets them too.
- derived.roe, derived.roa: net income over equity and over total assets (ratio), for a year only, on the balance sheet of its year end. They are not averages.
- The lines are consolidated: net income is line 3.11, which includes the share of non-controlling holders, and equity is 2.03, consolidated too. A published margin or ROE of a provider (StatusInvest) uses the net income of the controllers (3.11.01), so it differs from the derived one by the non-controlling share (3.11.02). For WEGE3 in 2024 the difference is about 0.7 percentage points.
- derived.divida_bruta: short-term plus long-term loans (brl), at a balance sheet date.
- derived.caixa: cash and equivalents plus short-term investments when filed (brl).
- derived.divida_liquida: derived.divida_bruta minus derived.caixa (brl). A negative value is net cash.
- derived.divida_liquida_ebit: net debt over EBIT of a year (ratio). Not written when EBIT is zero or negative.
- derived.receita_cagr3, derived.receita_cagr5, derived.lucro_cagr3, derived.lucro_cagr5: yearly growth of revenue or net income over 3 or 5 years (ratio), from years only. Not written when either end is zero or negative.

Each row has the period it covers in reference_time_start and reference_time_end, the unit, and the version of the statement it comes from. A growth row ends at the later year and starts at the earlier one.

Not derived: EBITDA and its margin, because the cash flow statement with depreciation is not loaded. Banks and insurers file other lines and get no derived rows: use fundamental.* for them.

## Examples

Net margin of each period:
\`\`\`sql
SELECT reference_time_start, reference_time_end, value, unit FROM asset_metrics WHERE asset_id = 'BR:stock:PETR4' AND metric = 'derived.margem_liquida' ORDER BY reference_time_start
\`\`\`

Net debt at each year end:
\`\`\`sql
SELECT reference_time_end, value, unit FROM asset_metrics WHERE asset_id = 'BR:stock:PETR4' AND metric = 'derived.divida_liquida' ORDER BY reference_time_end
\`\`\`

Three-year revenue growth, latest first:
\`\`\`sql
SELECT reference_time_start, reference_time_end, value FROM asset_metrics WHERE asset_id = 'BR:stock:PETR4' AND metric = 'derived.receita_cagr3' ORDER BY reference_time_end DESC
\`\`\`

## When a derived metric is missing

A derived name that is not stored for the asset gives no row. The statement lines it needs are not loaded yet, or the company does not file them (a bank or an insurer). Then read the lines and compute the ratio in the answer:

\`\`\`sql
SELECT reference_time_start, reference_time_end, metric, value, version FROM asset_metrics WHERE asset_id = 'BR:stock:PETR4' AND metric IN ('statement.dre_con.3_01', 'statement.dre_con.3_11') AND reference_time_start >= '2024-01-01' ORDER BY reference_time_end, metric
\`\`\`

The lines behind the derived metrics:
- statement.dre_con.3_01 revenue, 3_03 gross profit, 3_05 EBIT, 3_11 net income
- statement.bpa_con.1 total assets, 1_01_01 cash, 1_01_02 short-term investments
- statement.bpp_con.2_03 equity, 2_01_04 short-term loans, 2_02_01 long-term loans
`;
