# Writes share one queue in the store

Date: 2026-12-13.

Status: accepted; implemented with this decision. It extends ADR 0058.

The store has one writer connection (DuckDB). Before this decision the writes ran in a queue inside `LoaderService`, while the reads of the loader and of the cache, and the index builds, ran on the same connection outside it. Three things followed:

- A read on the connection while a write transaction is open counts the rows that transaction has not committed, and a rollback removes them afterwards. `DuckDbAdapter.test.ts` shows it: a count during an open transaction returns the uncommitted row. Through the store, a read of the raw writer during a write that rolls back returned that write's row (`StoreService.test.ts`, the test that now reads through `queuedWriter`).
- A second `BEGIN` on the connection fails ("cannot start a transaction within a transaction"), and the `COMMIT` of one flow commits the statements of another. Any write outside the queue can therefore break a write inside it.
- Each changed document rebuilt the whole full-text index inside the queue. A load of N documents rebuilt it N times, and the other writes waited for every rebuild.

## Decision

- `StoreService` owns the write queue: a `WorkQueueService` with `WRITE_CONCURRENCY` slots, which is 1. `store.enqueueWrite(task)` runs a task when the tasks before it are done. The loader's write transactions and its index builds go through it.
- `store.queuedWriter` is the connection for every statement that is not inside a write task: the loader's reads, the cache's reads and writes. It waits in the same queue, so it never runs inside a transaction another write has open.
- `store.writer` is the raw connection. A write task uses it through `store.writer`; the opening of the file uses it too, before any queue exists. Nothing else uses it, except the SQL guard. The guard parses a query with `json_serialize_sql` and reads no table, so it keeps the connection and does not wait behind an index build.
- A task never waits for another task of the same queue: a statement sent through `queuedWriter` from inside a task would wait for the task that holds the queue. A write task therefore uses only the raw connection.
- The chunks of a document go in batches of `INSERT_BATCH_ROWS` (500), the same batches as the table rows, through one helper.
- The full-text index is not rebuilt per document. Each write that changes a chunk marks the index stale, inside the queue and after its commit. The documents of one load are written first, and the index is built once after them. A search builds it again when it is stale or the search macro is missing, so a search never reads an index that is out of date. A failed build leaves the index stale, and the next search or document batch tries again. A process starts with the index stale, because an earlier process may have stopped between a commit and its build.

## Consequences

- A read waits for the write in progress. A query asking for a period while a long write runs waits for that write; the writes are short apart from the index build, which runs once per load now.
- A load of N documents builds the index once. When that build fails, each document the load changed carries the reason in its entry (`indexError`), and the next search tries again.
- The SQL guard keeps the raw connection on purpose (see the decision). A change of the guard to read a table must move it to `queuedWriter`.
- The wait of a read behind a write is tested through the store (`StoreService.test.ts`); the loader's reads are not timed against a long write.

## Alternatives

- A reader opened for each read: a reader sees only the commits made before it was opened (`DuckDbAdapter.test.ts`, "sees a row the writer commits after the reader was opened, when the reader is opened again"), so every cache check would open the file again. The queue costs a wait instead of an open per check.
- The index rebuilt after each document, as before: N rebuilds for N documents, each one blocking the writes behind it.
- A lock around the reads instead of a queue: a lock would let a read and a write interleave in a different order than the queue, and it would not keep the tasks of one write in order. The queue already gives both.
