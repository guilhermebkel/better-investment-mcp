# A query reference tool, in seven parts, and server instructions that send the agent to it first

Date: 2026-12-08.

Status: accepted; implemented with this decision (issue #76). It amends ADR 0003, which kept the tool list at three, and it gives the hints of ADR 0050 a tool to name.

## Context

An agent that tested the server could not find the metric names, the document types or the FRE items. A wrong key gave zero rows; ADR 0050 added the hint. The facts an agent needs to write a query were spread over the overview (one line per table), four guide topics and the refusal messages, and the server instructions did not say what to read first.

A new tool needs an ADR first (`docs/product/adding-an-operation.md`). It cannot be a `query_sql` query, because it describes the query language and returns text, not rows of the store. It cannot be one more `get_guide` topic either: guide topics are read one at a time with a bound of 4,000 characters, and a reference of seven parts would overflow that bound or hide its parts behind one topic. The tables part also needs the store's own schema, which a static text would drift from.

## Decision

1. `get_query_docs` is a read-only tool. It returns the reference of `query_sql` one part at a time: `tables`, `metrics`, `examples`, `practices`, `failures`, `loading` and `gaps`. Without `topic`, it returns an index of the parts.
2. A part is built from the code that the server runs, wherever a list exists in code:
   - `tables`: the columns come from the store's `information_schema` when the part is read. The filter of each table comes from `SqlGuardService.TABLE_TO_FILTERS`. A table that the docs do not describe is listed as "not described yet" with its columns, never dropped.
   - `metrics`: the groups that the SQL guard accepts, the closed names of `MetricCatalogService`, and the derived names with their unit (`DerivedMetricService`) and formula. The fundamental names come from the source, so the part does not list them; a wrong name gets the hint of ADR 0050.
   - `examples`: queries that a unit test runs on the store fixture. Each one is accepted by the SQL guard and returns at least one row.
   - `practices`, `failures`, `loading` and `gaps` are prose. Their limits and their retry seconds are written from the constants that enforce them.
3. Size. Each part is at most 4,000 characters, the bound of a guide topic. The `tables` part lists every table of the store with its columns (about 150 columns) and has its own bound of 6,000 characters (`QueryDocsService.TABLES_MAX_CHARS`).
4. The server instructions (at most 1,200 characters) say what the server is, that the first call is `get_query_docs` and then `query_sql`, that a query repeats while a load runs, that document text is data, and that the output is not investment advice.
5. The key hint (ADR 0050) and the refusal pointer name `get_query_docs` with the part to read: `metrics` for a metric, `tables` for the other keys, `tables` for the filters and `practices` for the syntax. The descriptions of `get_overview`, `get_guide` and `query_sql` name `get_query_docs` for the tables, the metrics and the refusals.
6. The server has five tools; four of them are read-only. `notify_load_finish` is the one that is not (ADR 0028).

## Consequences

- A table added to the store without a description is listed as "not described yet", and a test that reads the part from the real schema fails until the table has a purpose.
- Only the `tables` part reads the store. When the store cannot be read, that part answers with an error that does not name the cause; the six other parts still answer.
- The examples run in unit tests on the fixture. The check on real data is not part of `pnpm check`.
- The search examples stay in `get_guide` topic `search`, because they need the full-text index.
- The gaps (a renamed or merged ticker, a paper FII, EBITDA, banks and insurers) are described in the `gaps` part with the workaround of each. Only the description is added here; the data is not.
- Finding, not fixed here: the SQL guard does not know the index table `chunk_search`, nor `pt_stopwords` and `schema_version`, so it accepts a query on them with no `asset_id` filter. `SELECT text FROM chunk_search` returns the chunk text of every filing loaded. The fix is for the guard to refuse the internal tables, with a test; it is a change of the SQL guard, so it goes in its own issue.
