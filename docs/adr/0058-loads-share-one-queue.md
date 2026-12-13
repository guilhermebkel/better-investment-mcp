# Loads share one queue

Date: 2026-12-13.

Status: accepted; implemented with this decision.

Every query started its own loads, and a query with N assets or N filings started N provider calls at once. Two queries at the same time doubled that, and a document with many filings had no limit at all (`Promise.all` over the filings). The vendors, and the machine that runs the server, were hit by as many calls as the queries asked for.

## Decision

- One queue, `WorkQueueService` (`src/Services/WorkQueueService.ts`), wraps `p-queue` (MIT, Node 22 or later, pinned exactly). It is created once in `McpRuntimeSurface` and given to `LoaderService` through its constructor, so every load of the process shares it.
- Its size is `INVESTMENT_MCP_LOAD_CONCURRENCY`: a positive integer, 4 by default. It is read in `EnvUtil` through `RawEnvSchema` like the other numbers of the environment.
- A slot is taken only in the leaf: the call to a provider (`fetchTables`, in the loader's fetch of a load, unless the provider is heavy), and the download of one filing (`fetchDocument`). Nothing else takes a slot.
- A load never holds a slot while it waits for another load. A fundamental that falls back to the CVM statements (ADR 0055) releases its slot after the StatusInvest call, and the statements take a slot of their own. With one slot the two still finish; a test proves it.
- A task that throws releases its slot: a failed provider call does not block the queue.
- The requirements of a query are no longer limited by `mapWithLimit`. The queue limits the calls below them, so the limit holds across queries, not only inside one. `ConcurrencyUtil` had no other user and is removed.
- The writes to the cache keep their own queue (`writeQueue` in `LoaderService`), one writer connection, unchanged.

## Why the slot is in the leaf

A slot held around a whole load would wait for the loads it needs: with one slot, a load of fundamentals would hold it and wait for the statements that need the same slot. Holding it only around the call that leaves the process keeps every wait on a slot finite.

## Consequences

- The default of 4 is the number the server used before, now as the total across all queries. A query with many assets takes longer than before if other queries run at the same time.
- A document with many filings downloads them as slots free, not all at once.
- The heavy tools (OCR, table reading, yfinance) take their own queue; that is decided separately in ADR 0059.
- A background load (ADR 0022) keeps running while it waits for a slot, so a query behind a long load answers with the rows stored, as before.

## Alternatives

- A limit per query: it does not stop two queries from doubling the calls.
- A limit per vendor: the rules differ by vendor, and the first thing to protect is the machine that runs the server. A per-vendor limit can be added later on top of this queue.
- A hand-written queue instead of `p-queue`: the library is small, tested, MIT and does one thing; a local one would need the same tests.
- Holding a slot for a whole load: deadlocks as described above.

## Addendum: a filing that throws stops the others

A download that fails is reported on its own entry, and the other filings of the query still load (issue #27). A filing that throws instead (a store error, outside the download) rejects the query; the filings that have not started their download stop too, and they leave no run in the store, so they do not count as failures. The filings already downloading finish. The check is made when a filing gets its slot, so a filing that waited does not download after the load has failed.

## Addendum: the write queue moved to the store

The write queue named above (`writeQueue` in `LoaderService`) is now `StoreService.enqueueWrite`, and the reads of the store wait in it too (ADR 0060).

## Addendum: a heavy call holds no load slot

A provider that is heavy (`isHeavy`, yfinance) takes its slot of the heavy queue inside its call (ADR 0059), so the loader does not wrap it in a load slot. The download of a filing holds a load slot; its extraction (OCR, tables) runs after the slot is released and takes the heavy queue. Before, the slot was held around both: with the defaults, two yfinance calls held the two load slots, and a BCB or CVM load waited behind them for up to 180 seconds (head-of-line blocking). Nothing deadlocked, since the heavy queue never waits for the load queue; what waited was the light load. Two tests prove it: a light load starts while a yfinance call waits for the heavy slot, and the next filing downloads while the OCR of the first one waits.
