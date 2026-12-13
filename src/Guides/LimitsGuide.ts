import { DEFAULT_BACKGROUND_AFTER_SECONDS, DEFAULT_LOAD_CONCURRENCY } from "@/Schemas/EnvSchema.ts";
import { LoadJobService } from "@/Services/LoadJobService.ts";

export const LIMITS_GUIDE = `# Limits guide

## Answers

- An answer returns at most 1,024 rows and 50,000 characters. A cut is always reported with the number of rows and characters left out. Narrow the query to get the rest.
- One query loads at most 50 assets. Filter fewer tickers when a query asks for more.

## Loads

- A query can start a load. When a load is still running, the answer gives the rows stored so far, the load id and a note that they may be incomplete.
- A load that finishes within ${DEFAULT_BACKGROUND_AFTER_SECONDS} seconds answers at once. A longer load keeps running in the background (INVESTMENT_MCP_BACKGROUND_AFTER_SECONDS sets the time).
- At most ${DEFAULT_LOAD_CONCURRENCY} vendor calls run at once for all queries together; the other loads wait their turn (INVESTMENT_MCP_LOAD_CONCURRENCY sets the number). A yfinance call is not counted there: it waits for the heavy slot below.
- OCR of a scanned page, the reading of a PDF table and a yfinance call run one at a time by default, for all queries together (INVESTMENT_MCP_HEAVY_CONCURRENCY sets the number). A long scan delays the ones behind it.
- Run the same query again after ${LoadJobService.RETRY_AFTER_SECONDS} seconds, and repeat until the answer says no load is still running. Use only the answer that says so; answers received while a load ran may be incomplete.
- A load that fails names the vendor and the cause, and the rows stored before stay in place.
- The server does not retry a failed load in a loop: wait before you run the query again, and do not repeat it at once.
- An empty answer for an asset that did not load says so. Read the cause in the note and in the loaded report; a vendor cause is outside the query, so wait before you load again.

## Cache

- Loaded data is kept in a local DuckDB file, valid until the expires_at that asset_coverage shows.
- A load runs the first time a query asks for an asset, or after its time is over.
- The server keeps only its own cache file. Deleting it loses nothing: the next query loads the data again.

## Offline

- Data already loaded works offline until its time is over.
- A vendor that blocks or limits requests is reported with its status. The StatusInvest adapter retries a 403 twice, five seconds apart, then stops. Wait before you retry the load. With the browser on (the default, auto), a challenge that does not pass in 30 seconds is reported as a 403 the same way.

## See also

- sources: which vendor serves what, and the known gaps.
- search: the full-text index, which a document load builds.
- sql: the filter rule.
`;
