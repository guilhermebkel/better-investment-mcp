export const OVERVIEW_GUIDE = `# Overview guide

This index lists the guide topics and the order to read them in. Before you write a query for query_sql, read the first three.

## Order for a query

1. overview: this index.
2. tables: the tables and views of query_sql, with their filters and columns, read from the store.
3. metrics: the metric groups, the closed names, the derived names and their units.
4. sql: the filter rule, the syntax, the examples, and the refusals and hints.

Then run query_sql. Read another topic when the question needs it.

## Topics

- search: full-text search in filings, and the keywords to send.
- sources: which provider serves each dataset, what a failed load means, and the known gaps.
- analysis: where each analysis theme sits in the filings, the quality flags and the units.
- fre: the items of the FRE (reference form) by section, and how to read one item.
- limits: the size of an answer, the assets per query, loads that take time, and the cache.
- derived: the metrics that the server computes, and how to read a missing one.
`;
