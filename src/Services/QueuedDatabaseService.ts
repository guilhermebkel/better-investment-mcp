import type { DatabasePort, DatabaseValue } from "@/Protocols/DatabaseProtocol.ts";
import type { WorkQueuePort } from "@/Protocols/WorkQueueProtocol.ts";

export class QueuedDatabaseService implements DatabasePort {
  private readonly database: DatabasePort;
  private readonly queue: WorkQueuePort;

  constructor(database: DatabasePort, queue: WorkQueuePort) {
    this.database = database;
    this.queue = queue;
  }

  run(sql: string, values: DatabaseValue[] = []): Promise<void> {
    // Why: a statement outside a write task waits for the write queue, so it never runs inside a transaction that another write has open on the same connection (DuckDB shows that transaction's rows to it).
    return this.queue.run(() => this.database.run(sql, values));
  }

  readRows(sql: string, values: DatabaseValue[] = []): Promise<Record<string, unknown>[]> {
    return this.queue.run(() => this.database.readRows(sql, values));
  }

  loadFullText(): Promise<void> {
    return this.queue.run(() => this.database.loadFullText());
  }

  close(): void {
    this.database.close();
  }
}
