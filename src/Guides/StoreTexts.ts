import type { DerivedName } from "@/Protocols/DerivedMetricProtocol.ts";
import type { DocumentedTable, InternalTable } from "@/Protocols/GetGuideProtocol.ts";
import type { MetricGroup } from "@/Protocols/SqlGuardProtocol.ts";

export class StoreTexts {
  // Why: this table exists in the store but is not for queries; the guard refuses it and search_chunks reads it.
  static readonly INTERNAL_TABLES: readonly InternalTable[] = ["chunk_search"];

  static readonly TABLE_TO_PURPOSE: Readonly<Record<DocumentedTable, string>> = {
    asset: "One row per asset: id, market, type, code, names, legal id (CNPJ), ISIN, sector, situation and currency.",
    asset_attribute: "Descriptors of an asset as attribute and value; for a stock, the IR site and the activity from CVM's FCA form.",
    asset_quotes: "Daily prices and volume, with the flags is_stale and suspect_tick. Period column: reference_time_start.",
    asset_dividends: "Cash distributions per share or quota, with the kind and the payment date. Period column: ex_time.",
    asset_splits: "Stock splits; ratio is the new shares per old share. Period column: ex_time.",
    asset_metrics: "Every number over time in long format: one row per metric and period, with its unit and version. Period column: reference_time_start.",
    asset_expectations: "BCB Focus annual survey: mean, median, standard deviation, minimum and maximum. Period column: reference_time_start.",
    asset_holdings: "What a fund holds, by block: held asset, issuer, quantity and market value in reais. Period column: reference_time_start.",
    asset_filings: "One row per filing: document type, CVM category, subject, url. Period column: reference_time_start; published_at is the filing time.",
    asset_filing_items: "Rows of disclosure documents with no single number (FRE, VLMO, CGVN); the whole row is in row_json.",
    asset_filing_chunks: "The text of filings, cut by section and page; item is CVM's item number when it is known.",
    asset_proceedings: "CVM sanctioning proceedings per case and defendant, with phase and status. Period column: opened_time.",
    asset_complaints: "Consumidor.gov.br complaints per trade name and month: counts, answers, ratings and scores. Period column: reference_time_start.",
    asset_news: "News articles that name a term (GDELT, last three months), with domain and time seen. Period column: published_time.",
    asset_sanctions: "CGU sanctions (CEIS and CNEP) of a company and its branches, with legal basis and dates. Period column: reference_time_start.",
    asset_coverage: "View of what is loaded per asset and category, its period and when it expires. Not filtered.",
    load_runs: "Load runs: category, asset, source, start and end times, rows read and the error if any. Not filtered.",
    load_files: "Vendor files the loader fetched: URL, dataset, year, SHA-256, size and whether the file is current. Not filtered.",
    pt_stopwords: "The Portuguese stop words of the search index, one word per row. Reference, not filtered.",
    schema_version: "The version of the store schema, one row. Reference, not filtered.",
  };

  static readonly GROUP_TO_LINE: Readonly<Record<MetricGroup, string>> = {
    statement: "statement.<statement>_<con|ind>.<code>: a line of the CVM statements (dre, bpa, bpp, dfc_md), in reais. con is the consolidated statement, ind the company's own.",
    derived: "derived.<name>: debt, cash and three-year growth that the server computes from the statement lines of the same asset. Names and formulas are below.",
    fundamental: "fundamental.<indicator>: yearly indicators of a stock from StatusInvest, unit as_published.",
    fii: "fii.<column>: monthly figures of a FII in reais (net worth, revenues, expenses, cash, bonds). Names are below.",
    fund: "fund.<name>: CVM daily figures of a fund (quota, net worth, subscriptions, holders). Names are below.",
    macro: "macro.value: a series of an index or a tax rate, for example BR:index:IPCA or BR:tax_rate:CDI. Read the unit column.",
    treasury: "treasury.<name>: prices and rates of one Treasury bond per asset_id, for example BR:treasury:TESOURO_SELIC_2029-03-01.",
    fx: "fx.<buy|sell>_rate: PTAX exchange rate of a currency asset, for example BR:currency:USD, in reais per unit.",
    sector: "sector.companies: number of companies in a CNAE 2.0 class per year, for an asset BR:sector:<code>.",
    index: "index.<isee|ico2|idvr|gptw>: weight of a stock in a B3 index, in percent, at the portfolio date.",
    banking: "banking.<name>: a listed bank group per quarter, in reais; the names ending in _share are percentages of the file.",
  };

  static readonly DERIVED_NAME_TO_FORMULA: ReadonlyMap<DerivedName, string> = new Map<DerivedName, string>([
    ["divida_bruta", "short-term loans (2.01.04) plus long-term loans (2.02.01), at a balance sheet date."],
    ["caixa", "cash (1.01.01) plus short-term investments (1.01.02), at a balance sheet date."],
    ["divida_liquida", "divida_bruta minus caixa; a negative value is net cash."],
    ["receita_cagr3", "compound annual growth of revenue (3.01) over 3 years, a fraction; not written when an end is zero or negative."],
    ["lucro_cagr3", "compound annual growth of consolidated net income (3.11) over 3 years, a fraction; not written when an end is zero or negative."],
  ]);
}
