import { PROVISIONAL_FALLBACK_NOTE } from "@/Services/DerivedMetricService.ts";

export const SOURCES_GUIDE = `# Sources guide

Each answer says what was loaded, with its period and the error if any.

## Which public provider serves what

- Quotes: Yahoo Finance through yfinance, for BR and US tickers. For a BR ticker that yfinance fails on, B3's daily file (COTAHIST) is the fallback; it has no adjusted close. Yahoo is unofficial, for personal use, with no service guarantee.
- Dividends and splits: Yahoo Finance through yfinance, for BR and US tickers.
- Fundamentals: StatusInvest. A plain request may get a 403, then a local browser may read it, if one is set up; a blocked load says so and writes nothing. When StatusInvest does not answer for a stock, the CVM statements compute the names they can, with unit derived_from_cvm (see Known gaps). ${PROVISIONAL_FALLBACK_NOTE} Read the unit before you compare a value with an as_published one.
- Statements, company filings, fund files and FRE, VLMO, CGVN: CVM open data.
- Sustainability reports: the CVM filings whose category is "Relatório de Sustentabilidade", "Relato Integrado" or the ISSB sustainability report. Coverage is partial: a company that CVM does not file in those categories has none here, and the company needs a CNPJ.
- Investor relations content: the CVM filings in the categories "Calendário de Eventos Corporativos", "Fato Relevante", and "Comunicado ao Mercado" with the category type "Apresentações a analistas/agentes do mercado" or "Esclarecimentos sobre questionamentos da CVM/B3". Filter asset_filings by category_type to tell them apart.
- Company and fund registry, and the B3 identifiers (CNPJ, ISIN): CVM and B3. A stock's IR site, activity and previous legal name come from CVM's FCA form.
- Sector series (IBGE): the number of companies by CNAE 2.0 code, yearly, for the asset BR:sector:<code>. The code is a CNAE 2.0 code as IBGE writes it, at section, division, group or class level (10, 29.10-7); a code that is not a category of IBGE table 6449 fails the load and names the code. The server does not link a stock to a CNAE: choose the code from the company's sector (asset.sector) and its FCA activity (asset_attribute activity_description and activity_sector). A holding's activity may differ from its operating companies'. The attribution of IBGE is not yet quoted here.
- Index membership (B3): the weight of a stock in the ISE, ICO2 and IDIVERSA indexes, of the current portfolio only. IGPTW answered 403 on 2026-11-14 and was read on 2026-12-08 (the block depends on the client).
- Complaints (Consumidor.gov.br, monthly from 2021-08): found by a term, not by a ticker, as BR:complaints:<TERM>; trade_name shows what matched. One company has several trade names, and a term can match another company: PETROBRAS matches \`Postos Petrobras (Vibra Energia)\`. B2B companies have none.
- Bank size (BCB IF.data, quarterly, ODbL, attribution Banco Central do Brasil, IFData): banking.total_assets and banking.credit_portfolio (brl), and their _share (percent of the file), for a listed bank's group, linked by the CNPJ root.
- News (GDELT DOC 2.0, the last 3 months): BR:news:<TERM>; a term can match other companies. Use must cite the GDELT Project with a link to gdeltproject.org.
- Sanctioning proceedings (CVM, ODbL): a defendant is linked to a stock only when its name equals the company's name or previous legal name; no other match is made.
- Sanctions (CGU, CEIS and CNEP): linked by the 8-digit CNPJ root, so branches count. Licence not yet confirmed.
- Analyst consensus (price targets, recommendations, earnings estimates): not available. No free official source publishes it, and Yahoo's terms allow personal use only. The BCB Focus survey covers macro expectations, not companies.
- Margins against international peers: not available, because the server has no foreign company data.
- Macro series and PTAX exchange rates: BCB open data. Market expectations (Focus): BCB open data.
- Treasury bonds: Tesouro Transparente, one bond per asset_id (family and maturity, for example TESOURO_SELIC_2029-03-01).

## When a fundamental load fails

The message names StatusInvest and, when it fell back, the CVM statements, each with its class. Read both causes, then run the query again after the failure window.

## Known gaps

Each gap says what to do about it.

- A renamed or merged ticker has no link to its successor, and its history does not continue into the new ticker. Query the old ticker and the new one as two assets, and say in the answer that the series are separate.
- A paper FII (one that holds CRIs) has no table of CRIs or issuers. Search its management report for the portfolio text: a search_chunks query inside query_sql with document_type 'management_report' (topic search).
- EBITDA is not derived by the server: depreciation is in the cash flow statement, which the server does not load. StatusInvest publishes fundamental.margemebitda, fundamental.ev_ebitda and fundamental.dividaliquida_ebitda; read those first. Only when StatusInvest does not answer for the stock is EBITDA missing: then use EBIT (statement.dre_con.3_05), or fundamental.dividaliquida_ebit for net debt over EBIT, and say that EBITDA is missing.
- Banks and insurers get no derived.* rows, because they file other account codes. Use fundamental.* and read the statement lines of their own codes.
- A fundamental computed from the CVM statements covers only the names of topic metrics: no EBITDA, enterprise value, P/E, asset turnover or anything that needs a price. Read StatusInvest's value when it is there.
- Dividends are not classed: asset_dividends.kind is always dividend, from Yahoo, so an extraordinary payment and interest on equity look like ordinary dividends. Compare a payment with the median of its year, and search the material facts before you use a payout.

## Analysis themes in the filings

The filing items for each theme, the quality flags and the units are in topic analysis.

## See also

- sql: the tables and the filter rule.
- limits: what the server keeps, the loads and their failures.
`;
