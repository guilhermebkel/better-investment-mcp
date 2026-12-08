# The query reference is one guide tool: get_query_docs folds into get_guide

Date: 2026-12-08.

Status: accepted. It supersedes ADR 0053: the query reference tool is removed and its content is read with `get_guide`. The rule that the agent reads the reference before `query_sql`, which ADR 0053 set, still holds.

## Context

ADR 0053 added `get_query_docs` beside `get_guide`, so the reference of `query_sql` came in two entries. An agent that needed the tables or the metric names had to choose between two tools, and the descriptions of both had to route between them. The overlap was the cause, not the content: each part was read from the store or from the code, as before.

## Decision

1. `get_query_docs` is removed, with its operation, protocol and schema. The server has four tools; three are read-only, and `notify_load_finish` is the one that is not (ADR 0028).
2. `get_guide` serves these topics, listed in the order an agent reads them:
   - `overview`: the index, what each topic covers, when to read it, and the order for a query.
   - `tables`: the tables and views with their filters and columns, built from the store's schema. A table the docs do not describe is listed as "not described yet", and a test fails when the store holds one.
   - `metrics`: the metric groups, the closed names, and the derived names with their unit and formula, built from the code.
   - `sql`: the filter rule, the period rule, reading values, the refusals and hints with the action for each, and the examples.
   - `search`, `sources`, `analysis`, `fre`, `limits` and `derived`: the topics that existed, with the parts of the old reference that belong to them (the load failures and the known gaps in `sources`, the answer limits and the loads in `limits`, the growth rule in `derived`, the index notes in `search`).
3. A topic is at most 10,000 characters (`GuideTexts.MAX_CHARS`), the one ceiling for every topic, the `tables` topic included. This replaces the 4,000 of ADR 0053 and its separate 6,000 for the tables part, which is removed. The number is the owner's decision and a test locks it.
4. The server instructions name `get_guide` with the overview topic first, then the `tables`, `metrics` and `sql` topics, and then `query_sql`.
5. A refusal or a hint names `get_guide` with the topic that answers it: `tables` for the filters and the keys, `metrics` for a metric name, `sql` for the syntax.
6. A sentence of 12 words or more appears in one prompt asset only (`docs/prompt-standards.md`). Each rule has one home among the topics above.

## Consequences

- The examples that the fixture cannot answer (a split, an analyst presentation, an ITR, a WEGE3 filing, a FRE with the real identifier) are checked for acceptance and for running in `src/Guides/GuideTexts.test.ts`, and the real store answers them. The list of these examples is in that test, with its reason.
- Only the `tables` topic reads the store. When the store cannot be read, that topic answers with an error that does not name the cause; the other topics still answer.
- The server instructions name topics, although `docs/prompt-standards.md` says the instructions name operations only. The order of the topics is the reason the reference is one tool, so the instructions state it.
- ADR 0050 and ADR 0055 mention `get_query_docs`. They record the decisions as they stood when written, so they are not changed.
