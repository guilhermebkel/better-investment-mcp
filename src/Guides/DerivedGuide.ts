export const DERIVED_GUIDE = `# Derived guide

A derived metric is a value that the server computes from the statement lines of a company (statement.*, the consolidated DFP and ITR filings loaded from CVM). Its metric is derived.<name>, in asset_metrics, and it is written in the same load as its statement lines, so it is read like any other metric.

For margins, returns, net debt over EBIT and five-year growth, use fundamental.* first: StatusInvest publishes them (topic fundamental in get_query_docs). They are in percent (4.16 is 4.16%), as_published. When StatusInvest does not answer for a stock, the same names are computed from the CVM statements with unit derived_from_cvm, on the same scale; the answer says so. The derived metrics below are only what StatusInvest does not publish.

## Names

- derived.divida_bruta: short-term plus long-term loans (brl), at a balance sheet date.
- derived.caixa: cash and equivalents plus short-term investments when filed (brl).
- derived.divida_liquida: derived.divida_bruta minus derived.caixa (brl). A negative value is net cash.
- derived.receita_cagr3, derived.lucro_cagr3: yearly growth of revenue or consolidated net income over 3 years (ratio, a fraction: 0.10 is 10%), from years only. Not written when either end is zero or negative.

The removed names map to fundamental.*: derived.margem_bruta to fundamental.margembruta, derived.margem_operacional to fundamental.margemebit (EBIT margin), derived.margem_liquida to fundamental.margemliquida, derived.roe, derived.roa, derived.divida_liquida_ebit to fundamental.dividaliquida_ebit, derived.receita_cagr5 to fundamental.receitas_cagr5, derived.lucro_cagr5 to fundamental.lucros_cagr5. A query that still asks for one gets a hint with its fundamental name.

Each row has the period it covers in reference_time_start and reference_time_end, the unit, and the version of the statement it comes from. A growth row ends at the later year and starts at the earlier one.

Not derived: EBITDA and its margin, because the cash flow statement with depreciation is not loaded. Banks and insurers file other lines and get no derived rows: use fundamental.* for them.

## Examples

Net debt at each year end:
\`\`\`sql
SELECT reference_time_end, value, unit FROM asset_metrics WHERE asset_id = 'BR:stock:PETR4' AND metric = 'derived.divida_liquida' ORDER BY reference_time_end
\`\`\`

Three-year revenue growth, latest first:
\`\`\`sql
SELECT reference_time_start, reference_time_end, value FROM asset_metrics WHERE asset_id = 'BR:stock:PETR4' AND metric = 'derived.receita_cagr3' ORDER BY reference_time_end DESC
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
`;
