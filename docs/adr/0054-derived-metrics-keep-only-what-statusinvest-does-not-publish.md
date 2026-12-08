# Derived metrics keep only what StatusInvest does not publish

Date: 2026-12-08.

Status: accepted; amends ADR 0051 (the list of names and the lines it reads). Implemented with this decision (issue #76, lote F).

## Context

ADR 0051 computes margins, ROE, ROA, net debt over EBIT and the five-year growth of revenue and net income from the statement lines. StatusInvest publishes the same measures as `fundamental.*` (`margemliquida`, `roe`, `dividaliquida_ebit`, `receitas_cagr5`, `lucros_cagr5` and the others), for the same years, and the server already loads them. So an agent had two sources for one number, and the two differ: a derived margin uses the consolidated net income (3.11), a published one the controllers' (3.11.01). The owner decided to keep one source where the provider publishes the measure.

## Decision

1. The derived names are only the ones StatusInvest does not publish: `divida_bruta`, `caixa` and `divida_liquida` (in reais, at a balance sheet date), and `receita_cagr3` and `lucro_cagr3` (three-year growth, a fraction).
2. Removed: `margem_bruta`, `margem_operacional`, `margem_liquida`, `roe`, `roa`, `divida_liquida_ebit`, `receita_cagr5` and `lucro_cagr5`. Their fundamental names are in `DerivedMetricService.REMOVED_TO_FUNDAMENTAL`: `margem_operacional` maps to `fundamental.margemebit`, which is the EBIT margin that StatusInvest computes from its own EBIT.
3. The statement lines that only the removed names read are no longer read by the derived service: gross profit (3.03), EBIT (3.05), total assets (1) and equity (2.03). They stay in the store as `statement.*` rows.
4. A query that asks for a removed name is not answered with zero rows silently: the key hint names the `fundamental.*` metric and that it is in percent for margins and returns (`KeyHintService`). The hint does not depend on the cache: an older cache that still holds the removed rows gets the hint too. The next statements load of an asset deletes its `derived.*` rows, so the rows of a removed name go away then.
5. The units differ, and the docs say so: derived ratios are fractions (0.10 is 10%); `fundamental.*` from StatusInvest is as published, in percent (`margemliquida` 4.16 is 4.16%), and `dividaliquida_ebit` is a multiple (28.48 is 28.48 times). A query that compares the two reads the unit column first.
6. The integration test (`integration/derived-metrics.integration.test.ts`) checks the derived debt, cash and net debt in reais against the statement lines they sum. It no longer compares a margin with StatusInvest's: the two are not the same number, and the comparison is not needed now that the margin is StatusInvest's.

## Why not keep both

Keeping the derived margin next to the published one gives an agent two numbers for one measure, with no rule for which to use. The derived rows that remain are the ones with no published equivalent, so each one has one source.

## Consequences

- `fundamental.*` is the first choice for margins, returns, net debt over EBIT and five-year growth. The `derived` guide, the query reference (`metrics`, `examples`, `practices`) and the data map say so.
- The published five-year growth of net income (`lucros_cagr5`) is null for some years in the sample file (the site sends "-%"); the key hint does not change that. An agent reads the null as no value.
- The definitions of StatusInvest are its own. The server did not check the five-year growth or ROE against the statements; the names match, the formulas may not. A test checks that every replacement name is a published indicator of the sample response (`indicatorhistorical-csan3.json`); it does not check the formula.
- A cache written before this change keeps the removed rows of the assets it has not reloaded. The hint still points to the fundamental name, so an answer from those rows is not silent.
- Only the names change: the statement lines, the store schema and the cache version do not change (ADR 0051, "the version of a derived row").
