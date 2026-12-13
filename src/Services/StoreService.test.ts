import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DuckDbAdapter } from "@/Adapters/DuckDb/DuckDbAdapter.ts";
import { StoreUnavailableError } from "@/Errors/StoreUnavailableError.ts";
import type { Env } from "@/Protocols/EnvProtocol.ts";
import { StoreService } from "@/Services/StoreService.ts";

const TEMP_PREFIX = join(tmpdir(), "store-service-test-");
const START_MS = Date.parse("2026-11-08T12:00:00Z");
const DATABASE_FILE = "investment-mcp-cache.duckdb";
const PETR4_ID = "BR:stock:PETR4";
// Why: a load's writes are queued behind one another; a few event-loop turns let every queued write that can start do so before a test checks the order.
const SETTLE_TURNS = 20;

const buildTestEnv = (directory: string): Env => ({
  INVESTMENT_MCP_LOG_LEVEL: "error",
  INVESTMENT_MCP_CACHE_DIR: directory,
  INVESTMENT_MCP_CACHE_TTL_SECONDS: 60,
});

type Gate = {
  promise: Promise<void>;
  open: () => void;
};

const buildGate = (): Gate => {
  let open: () => void = () => undefined;
  const promise = new Promise<void>((resolve) => {
    open = resolve;
  });
  return { promise, open };
};

const INSERT_ASSET_SQL = "INSERT INTO asset (asset_id, market, asset_type, code, name) VALUES ('BR:stock:VALE3', 'BR', 'stock', 'VALE3', 'Vale')";
const COUNT_ASSETS_SQL = "SELECT CAST(count(*) AS INTEGER) AS total FROM asset";

const WRITE_EVENTS = {
  firstStarted: "first started",
  firstFinished: "first finished",
  secondStarted: "second started",
};

const waitForTurns = async (): Promise<void> => {
  for (let turn = 0; turn < SETTLE_TURNS; turn += 1) {
    await new Promise<void>((resolve) => setImmediate(resolve));
  }
};

describe("StoreService.open()", () => {
  let directory: string;
  let store: StoreService | undefined;
  let stderr: ReturnType<typeof vi.spyOn>;

  const buildEnv = (overrides: Partial<Env> = {}): Env => ({
    INVESTMENT_MCP_LOG_LEVEL: "info",
    INVESTMENT_MCP_CACHE_DIR: directory,
    INVESTMENT_MCP_CACHE_TTL_SECONDS: 60,
    ...overrides,
  });

  beforeEach(() => {
    directory = mkdtempSync(TEMP_PREFIX);
    stderr = vi.spyOn(process.stderr, "write").mockReturnValue(true);
  });

  afterEach(() => {
    store?.close();
    store = undefined;
    vi.restoreAllMocks();
    rmSync(directory, { recursive: true, force: true });
  });

  describe("when no file exists", () => {
    it("creates the file with every table and view", async () => {
      store = await StoreService.open(buildEnv());

      const rows = await store.writer.readRows("SELECT table_name FROM information_schema.tables WHERE table_schema = 'main' ORDER BY table_name");

      expect(rows.map((row) => row.table_name)).toStrictEqual([
        "asset",
        "asset_attribute",
        "asset_complaints",
        "asset_coverage",
        "asset_dividends",
        "asset_expectations",
        "asset_filing_chunks",
        "asset_filing_items",
        "asset_filings",
        "asset_holdings",
        "asset_metrics",
        "asset_news",
        "asset_proceedings",
        "asset_quotes",
        "asset_sanctions",
        "asset_splits",
        "load_files",
        "load_runs",
        "schema_version",
      ]);
    });

    it("writes nothing to stderr about a replacement", async () => {
      store = await StoreService.open(buildEnv());

      expect(stderr).not.toHaveBeenCalledWith(expect.stringContaining("store_replaced"));
    });
  });

  describe("when the file has an older schema version", () => {
    it("replaces it and says so on stderr", async () => {
      const databasePath = join(directory, DATABASE_FILE);
      const old = await DuckDbAdapter.openWriter(databasePath);
      await old.run("CREATE TABLE schema_version (version INTEGER NOT NULL); INSERT INTO schema_version VALUES (0);");
      old.close();

      store = await StoreService.open(buildEnv());

      expect(stderr).toHaveBeenCalledWith(expect.stringContaining("\"event\":\"store_replaced\""));
      expect(await store.writer.readRows("SELECT version FROM schema_version")).toStrictEqual([{ version: 14 }]);
    });
  });

  describe("when the file is corrupted", () => {
    it("replaces it with a new file and says so on stderr", async () => {
      writeFileSync(join(directory, DATABASE_FILE), "this is not a DuckDB file");

      store = await StoreService.open(buildEnv());

      expect(stderr).toHaveBeenCalledWith(expect.stringContaining("\"reason\":\"it cannot be opened\""));
      expect(await store.writer.readRows("SELECT version FROM schema_version")).toStrictEqual([{ version: 14 }]);
    });
  });

  describe("when the file is current", () => {
    it("keeps the rows of the file across a restart", async () => {
      store = await StoreService.open(buildEnv());
      await store.writer.run("INSERT INTO asset (asset_id, market, asset_type, code) VALUES ('" + PETR4_ID + "', 'BR', 'stock', 'PETR4')");
      store.close();

      store = await StoreService.open(buildEnv());

      expect(await store.writer.readRows("SELECT code FROM asset")).toStrictEqual([{ code: "PETR4" }]);
      const databaseFile = join(directory, DATABASE_FILE);
      expect(existsSync(databaseFile)).toBe(true);
    });
  });

  describe("when the cache directory cannot be created", () => {
    it("fails with an error that names the variable", async () => {
      const blocker = join(directory, "blocker");
      writeFileSync(blocker, "a file, not a directory");

      const cacheDir = join(blocker, "cache");
      const opening = StoreService.open(buildEnv({ INVESTMENT_MCP_CACHE_DIR: cacheDir }));

      await expect(opening).rejects.toThrow(StoreUnavailableError);
      await expect(opening).rejects.toThrow("INVESTMENT_MCP_CACHE_DIR");
    });
  });

  describe("when a read-only reader is opened on the file", () => {
    it("shows the asset coverage of a finished run with its period and expiry", async () => {
      store = await StoreService.open(buildEnv(), () => START_MS);
      await store.writer.run("INSERT INTO asset (asset_id, market, asset_type, code) VALUES ('BR:stock:PETR4', 'BR', 'stock', 'PETR4')");
      await store.writer.run(
        "INSERT INTO asset_quotes (asset_id, reference_time_start, reference_time_end, close) VALUES ('BR:stock:PETR4', DATE '2026-11-02', DATE '2026-11-02', 30.5), ('BR:stock:PETR4', DATE '2026-11-06', DATE '2026-11-06', 31.0)",
      );
      const runId = await store.cache.startRun({ category: "quotes", assetId: PETR4_ID, source: "yahoo" });
      await store.cache.finishRun(runId, { rowsRead: 2 });

      const reader = await store.openReader();
      const rows = await reader.readRows(
        "SELECT category, asset_id, CAST(first_date AS VARCHAR) AS firstDate, CAST(last_date AS VARCHAR) AS lastDate, CAST(epoch_ms(expires_at) AS VARCHAR) AS expiresAtMs FROM asset_coverage",
      );
      reader.close();

      expect(rows).toStrictEqual([{
        category: "quotes",
        asset_id: "BR:stock:PETR4",
        firstDate: "2026-11-02",
        lastDate: "2026-11-06",
        expiresAtMs: String(START_MS + 60_000),
      }]);
    });
  });

  describe("when the file has the current version but an older view", () => {
    it("replaces the view with the current definition and keeps the rows", async () => {
      store = await StoreService.open(buildEnv());
      await store.writer.run("INSERT INTO asset (asset_id, market, asset_type, code) VALUES ('BR:stock:PETR4', 'BR', 'stock', 'PETR4')");
      store.close();
      store = undefined;
      const older = await DuckDbAdapter.openWriter(join(directory, DATABASE_FILE));
      await older.run("CREATE OR REPLACE VIEW asset_coverage AS SELECT asset_id, category FROM load_runs");
      older.close();

      store = await StoreService.open(buildEnv());
      const columns = await store.writer.readRows("SELECT column_name AS name FROM information_schema.columns WHERE table_name = 'asset_coverage'");
      const assets = await store.writer.readRows("SELECT asset_id AS id FROM asset");

      expect(columns.map((row) => row.name)).toContain("expires_at");
      expect(assets.map((row) => row.id)).toStrictEqual([PETR4_ID]);
    });
  });
});

describe("StoreService.enqueueWrite()", () => {
  let directory: string;
  let store: StoreService;

  beforeEach(async () => {
    directory = mkdtempSync(TEMP_PREFIX);
    vi.spyOn(process.stderr, "write").mockReturnValue(true);
    store = await StoreService.open(buildTestEnv(directory), () => START_MS);
  });

  afterEach(() => {
    store.close();
    vi.restoreAllMocks();
    rmSync(directory, { recursive: true, force: true });
  });

  it("runs one write at a time, in the order they were queued", async () => {
    const events: string[] = [];
    const gate = buildGate();
    const first = store.enqueueWrite(async () => {
      events.push(WRITE_EVENTS.firstStarted);
      await gate.promise;
      events.push(WRITE_EVENTS.firstFinished);
    });
    const second = store.enqueueWrite(() => {
      events.push(WRITE_EVENTS.secondStarted);
      return Promise.resolve();
    });
    await waitForTurns();
    expect(events).toStrictEqual([WRITE_EVENTS.firstStarted]);

    gate.open();
    await Promise.all([first, second]);

    expect(events).toStrictEqual([WRITE_EVENTS.firstStarted, WRITE_EVENTS.firstFinished, WRITE_EVENTS.secondStarted]);
  });

  it("makes a read wait for an open write, so it never sees the rows of a write that rolls back", async () => {
    const inserted = buildGate();
    const gate = buildGate();
    const write = store.enqueueWrite(async () => {
      await store.writer.run("BEGIN TRANSACTION");
      await store.writer.run(INSERT_ASSET_SQL);
      inserted.open();
      await gate.promise;
      await store.writer.run("ROLLBACK");
    });
    await inserted.promise;

    const read = store.queuedWriter.readRows(COUNT_ASSETS_SQL);
    gate.open();
    await write;

    expect(await read).toStrictEqual([{ total: 0 }]);
  });

  it("starts the next write when the one before it fails", async () => {
    const failing = store.enqueueWrite(() => Promise.reject(new Error("the write failed")));
    const next = store.enqueueWrite(() => Promise.resolve("written"));

    await expect(failing).rejects.toThrow("the write failed");
    expect(await next).toBe("written");
  });
});
