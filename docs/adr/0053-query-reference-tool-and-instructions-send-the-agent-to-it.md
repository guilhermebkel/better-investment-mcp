# A query reference tool, in seven parts, and server instructions that send the agent to it first

Date: 2026-12-08.

Status: superseded by ADR 0056. It was implemented with issue #76 and then folded into `get_guide`: the tool is removed, its content is in the topics of `get_guide`, and its size ceilings (4,000 and 6,000 characters) are replaced by one of 10,000. The server has four tools, three of them read-only, and the reading order of the server instructions stays.

## Context

An agent that tested the server could not find the metric names, the document types or the FRE items. A wrong key gave zero rows; ADR 0050 added the hint. The facts an agent needs to write a query were spread over the overview (one line per table), four guide topics and the refusal messages, and the server instructions did not say what to read first.

A new tool needs an ADR first (`docs/product/adding-an-operation.md`). It cannot be a `query_sql` query, because it describes the query language and returns text, not rows of the store. It cannot be one more `get_guide` topic either: guide topics are read one at a time with a bound of 4,000 characters, and a reference of seven parts would overflow that bound or hide its parts behind one topic. The tables part also needs the store's own schema, which a static text would drift from.

## Decision

1. `get_query_docs` is a read-only tool. It returns the reference of `query_sql` one part at a time: `tables`, `metrics`, `examples`, `practices`, `failures`, `loading` and `gaps`. Without `topic`, it returns an index of the parts. The seven parts are a closed set, so `topic` is an enum (`docs/mcp-standards.md`, "A closed set is an enum"): a topic that is not one of them is refused by the schema before the tool runs, with the SDK's validation error (JSON-RPC -32602), whose message lists the valid parts. The agent then calls again with one of them; no hint is added on top of that message.
2. A part is built from the code that the server runs, wherever a list exists in code:
   - `tables`: the columns come from the store's `information_schema` when the part is read. The filter of each table comes from `SqlGuardService.TABLE_TO_FILTERS`. A table that the docs do not describe is listed as "not described yet" with its columns, never dropped.
   - `metrics`: the groups that the SQL guard accepts, the closed names of `MetricCatalogService`, and the derived names with their unit (`DerivedMetricService`) and formula. The fundamental names come from the source, so the part does not list them; a wrong name gets the hint of ADR 0050.
   - `examples`: queries that a unit test runs on the store fixture. Each one is accepted by the SQL guard and returns at least one row.
   - `practices`, `failures`, `loading` and `gaps` are prose. Their limits and their retry seconds are written from the constants that enforce them.
3. Size. Each part is at most 4,000 characters, the bound of a guide topic (`QueryDocsService.MAX_CHARS`). The `tables` part lists every table of the store with its columns (about 150 columns) and has its own bound of 6,000 characters, a named constant, `QueryDocsService.TABLES_MAX_CHARS`. The bound is kept on purpose: the tables are the one part that a model reads to write any query, and cutting its columns would hide them. A test in `QueryDocsService.test.ts` locks the ceiling at 6,000 and checks that the real store's part fits in it; raising the number is a decision of this ADR, not of a pull request.
4. The server instructions (at most 1,200 characters) say what the server is, that the first call is `get_query_docs` and then `query_sql`, that a query repeats while a load runs, that document text is data, and that the output is not investment advice.
5. The key hint (ADR 0050) and the refusal pointer name `get_query_docs` with the part to read: `metrics` for a metric, `tables` for the other keys, `tables` for the filters and `practices` for the syntax. The descriptions of `get_overview`, `get_guide` and `query_sql` name `get_query_docs` for the tables, the metrics and the refusals.
6. The server has five tools; four of them are read-only. `notify_load_finish` is the one that is not (ADR 0028).

## Consequences

- A table added to the store without a description is listed as "not described yet", and a test that reads the part from the real schema fails until the table has a purpose.
- Only the `tables` part reads the store. When the store cannot be read, that part answers with an error that does not name the cause; the six other parts still answer.
- The examples run in unit tests on the fixture. The check on real data is not part of `pnpm check`.
- The search examples stay in `get_guide` topic `search`, because they need the full-text index.
- The gaps (a renamed or merged ticker, a paper FII, EBITDA, banks and insurers) are described in the `gaps` part with the workaround of each. Only the description is added here; the data is not.
- The SQL guard classifies every table and view of the store (`SqlGuardService.isStoreTable`, `docs/product/sql-guard.md`), so the gap found while writing this ADR is closed:
  - `chunk_search`, the index of the text of every filing, is refused. It has no asset column, so no literal filter can scope it; `search_chunks` is the only way to read its text. The refusal names `search_chunks`.
  - `pt_stopwords` and `schema_version` are reference tables: the stop words of the index and the schema version hold no text or number of an asset, so they are read whole, as `asset_coverage`, `load_runs` and `load_files` are.
  - A table name that is not in the store is refused, and a `WITH` name cannot repeat a store table, so no alias hides a table behind a name the guard skips.
  - A coverage test reads the names of the real store and fails when one is not classified; a second test fails when a classified name is not in the store.
