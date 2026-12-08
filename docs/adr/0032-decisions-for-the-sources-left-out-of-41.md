# Decisions for the sources left out of #41

Date: 2026-11-15.

Status: accepted by the owner on 2026-11-15. Phase 0 of issue #59 builds the guide lines and this record; the source phases (complaints, regulators, GDELT, CGU) follow in their own pull requests, each with its own ADR.

Amended in part on 2026-12-07 by the owner's decision, with the "Amendment of 2026-12-07" section at the end. The rest of this record stands.

Issue #59 lists six items that #41 left out. The owner answered all six on 2026-11-15.

## Decisions

| # | Item | Decision | Reason given by the owner |
| --- | --- | --- | --- |
| D1 | Analyst consensus | No source. The sources guide says it is not available. | No free official source publishes it; Yahoo's terms allow personal use only. |
| D2 | Stock to CNAE | No stock-to-CNAE link in the server. The sources guide explains the `BR:sector:<code>` series, and the agent chooses the CNAE. | The Receita Federal CNPJ files add up to about 5.4 GB a month with no index by CNPJ, and their CC BY licence was found only in secondary sources. A curated list was rejected. |
| D3 | Consumidor.gov.br complaints | Monthly aggregates per trade name, found by a free-text term. No curated ticker list and no link to a ticker. | Noise and no match are accepted; the agent refines the term. |
| D4 | Sector regulators | BCB IF.data, Anatel, ANEEL, ANS, SUSEP, ANP and ANAC, one phase each, BCB and Anatel first. A regulator whose terms forbid automated use stops at its ADR. | Each source is a separate phase. |
| D5 | Margins against international peers | Dropped. The sources guide says it is not available. | The server has no foreign company data. |
| D6 | Later sources | Only GDELT DOC 2.0 and CGU CEIS/CNEP are built. Comex Stat, OECD, IMF and World Bank are dropped. | Scope of the issue. |

## Dropped sources

- Receita Federal CNPJ files (`Estabelecimentos0.zip` to `Estabelecimentos9.zip`).
- yfinance analyst consensus.
- Damodaran industry margins.
- SEC EDGAR for peer margins.
- Comex Stat, OECD, IMF and World Bank.

## Shared rules of issue #59

- Licence gate: a source's terms are read on its own page and quoted in its ADR before its adapter is written. When the terms forbid automated use, or the page cannot be read, the phase stops at the ADR. The server never bypasses a block (HTTP 403, a captcha, a login).
- Free-text term rule (complaints and GDELT): `_` in the asset code stands for a space; the term is matched after normalization (`CompanyNameUtil.normalize`, non-alphanumeric characters turned into spaces). There is no fuzzy match, synonym list or ticker list.
- CNPJ-root link rule (regulators and CGU): a row is linked to a stock only when its CNPJ has the same 8-digit root as the stock's `asset.legal_id`. No match by name and no curated list of subsidiaries.

## Amendment of 2026-12-07

- Scope: the owner uses the server only on his own machine, for himself. For that use, the rule "the server never bypasses a block (HTTP 403, a captcha, a login)" and the stop at a source's terms do not block StatusInvest.
- Mechanism: an optional `BrowserHttpAdapter` runs a browser (patchright) behind `HttpPort`, and is used for StatusInvest only. It is opt-in and off by default.
- Default changed by the owner's decision of 2026-12-08 (ADR 0048): the mode defaults to `auto`, so the published package tries the browser after a 403 whenever a Chrome or Chromium is installed. This amendment's earlier "default unchanged" no longer holds. The change reaches this record's reopen condition below ("enabled for anyone other than the owner"); the owner chose it knowingly, and the scope stays the owner's personal local use. The reopen condition is recorded as triggered, for the owner to confirm. Every other source keeps the rules above, and the licence gate stays for every source that is not StatusInvest.
- Reopen this decision if the adapter is enabled for anyone other than the owner, or if the server is shared, published as a hosted service, or used for another source.
- This amendment does not read StatusInvest's terms; they are not quoted here.
