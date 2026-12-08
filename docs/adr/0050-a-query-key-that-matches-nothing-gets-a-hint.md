# A query key that matches nothing gets a hint, not silence

Date: 2026-12-08.

Status: accepted; implemented with this decision (issue #76). It amends the answer of `query_sql` (ADR 0003): an answer with no rows can now carry a hint.

## Context

`query_sql` filters with literal keys: `metric`, `document_type`, `item`, `section`, `filing_id` and `asset_id`. A key that is misspelled matched no row and gave an empty answer. A metric such as `fundamental.margem_liquida` (the name is `fundamental.margemliquida`) returned "0 rows", which an agent reads as "no data". The metric check only looked at the group of a fundamental or statement name, so every name in those groups passed.

## Decision

The guard returns the literal values each query compares a column with (`filters`, next to `requirements`). After the rows are read, `KeyHintService` checks each value of a key column:

- A value is known when it is in a fixed list (the closed metric names and the FII columns of `MetricCatalogService`, and the CVM and FRE document types), or when one row of the store holds it. The store is asked with one lookup per value, which stops at the first row.
- The names of the store are read only for a value that is not known, to find the closest ones.
- An unknown value gives one line in the answer: the key, that it is not a known one, up to five closest names (edit distance, then name), the form of the key, and the guide topic to read (`sql` or `fre`, with `get_guide`). It is at most five lines per answer.

A hint is advisory: the rows, the refusals and the error contract do not change. A refused query still answers `isError: true`.

Fundamental and statement names are not listed in code: they come from the source, so they are checked against the stored data. A name that the source never sent for any asset gives a hint with the names that are stored.

## Consequences

- The list of closed names is checked by a test against the FII columns of the CVM and StatusInvest adapters.
- The hint costs one lookup per key value, and one list of names only when a key is not found.
- `get_query_docs` (issue #76) will list the names; until then the hint names `get_guide`.
