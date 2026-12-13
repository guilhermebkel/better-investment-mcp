import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { CacheLoadResult } from "@/Protocols/CacheProtocol.ts";
import { StoreService } from "@/Services/StoreService.ts";

const START_MS = Date.parse("2026-11-08T12:00:00Z");
const ONE_SECOND_MS = 1000;
const TTL_SECONDS = 60;

const TEMP_PREFIX = join(tmpdir(), "cache-service-test-");
const LOCK_TEMP_PREFIX = join(tmpdir(), "cache-lock-test-");

const PETR4_ASSET = "BR:stock:PETR4";
const ONE_HOUR_MS = 3_600_000;
const PETR4_KEY = "quotes:BR:stock:PETR4";

describe("CacheService.isFresh()", () => {
  let directory: string;
  let nowMs: number;
  let store: StoreService;

  beforeEach(async () => {
    directory = mkdtempSync(TEMP_PREFIX);
    nowMs = START_MS;
    vi.spyOn(process.stderr, "write").mockReturnValue(true);
    store = await StoreService.open(
      { INVESTMENT_MCP_LOG_LEVEL: "info", INVESTMENT_MCP_CACHE_DIR: directory, INVESTMENT_MCP_CACHE_TTL_SECONDS: TTL_SECONDS },
      () => nowMs,
    );
  });

  afterEach(() => {
    store.close();
    vi.restoreAllMocks();
    rmSync(directory, { recursive: true, force: true });
  });

  const finishLoad = async (): Promise<void> => {
    const runId = await store.cache.startRun({ category: "quotes", assetId: PETR4_ASSET, source: "yahoo" });
    await store.cache.finishRun(runId, { rowsRead: 10 });
  };

  describe("when a run finished with an expiry in the future", () => {
    it("is true for that category and asset", async () => {
      await finishLoad();

      expect(await store.cache.isFresh("quotes", PETR4_ASSET)).toBe(true);
    });

    it("is false for another asset", async () => {
      await finishLoad();

      expect(await store.cache.isFresh("quotes", "BR:stock:VALE3")).toBe(false);
    });

    it("stays true one second before the expiry and turns false when the expiry passes", async () => {
      await finishLoad();
      nowMs = START_MS + (TTL_SECONDS - 1) * ONE_SECOND_MS;
      const beforeExpiry = await store.cache.isFresh("quotes", PETR4_ASSET);
      nowMs = START_MS + TTL_SECONDS * ONE_SECOND_MS;

      expect([beforeExpiry, await store.cache.isFresh("quotes", PETR4_ASSET)]).toStrictEqual([true, false]);
    });
  });

  describe("when the run failed", () => {
    it("is false", async () => {
      const runId = await store.cache.startRun({ category: "quotes", assetId: PETR4_ASSET, source: "yahoo" });
      await store.cache.finishRun(runId, { rowsRead: 0, errorMessage: "Yahoo answered with a rate limit" });

      expect(await store.cache.isFresh("quotes", PETR4_ASSET)).toBe(false);
    });
  });
});

describe("CacheService.runOnce()", () => {
  let directory: string;
  let store: StoreService;

  beforeEach(async () => {
    directory = mkdtempSync(LOCK_TEMP_PREFIX);
    vi.spyOn(process.stderr, "write").mockReturnValue(true);
    store = await StoreService.open({ INVESTMENT_MCP_LOG_LEVEL: "info", INVESTMENT_MCP_CACHE_DIR: directory, INVESTMENT_MCP_CACHE_TTL_SECONDS: TTL_SECONDS });
  });

  afterEach(() => {
    store.close();
    vi.restoreAllMocks();
    rmSync(directory, { recursive: true, force: true });
  });

  describe("when two callers ask for the same category and asset at once", () => {
    it("runs the load once and gives both callers its result", async () => {
      let loads = 0;
      const load = async (): Promise<CacheLoadResult> => {
        loads += 1;
        await Promise.resolve();
        return { rowsWritten: 5, source: "fake", isFallback: false };
      };

      const results = await Promise.all([
        store.cache.runOnce(PETR4_KEY, load),
        store.cache.runOnce(PETR4_KEY, load),
      ]);

      expect([loads, results]).toStrictEqual([1, [{ rowsWritten: 5, source: "fake", isFallback: false }, { rowsWritten: 5, source: "fake", isFallback: false }]]);
    });
  });

  describe("when the load for the same key has finished", () => {
    it("runs a new load for the next caller", async () => {
      let loads = 0;
      const load = (): Promise<CacheLoadResult> => {
        loads += 1;
        return Promise.resolve({ rowsWritten: loads, source: "fake", isFallback: false });
      };

      await store.cache.runOnce(PETR4_KEY, load);
      const second = await store.cache.runOnce(PETR4_KEY, load);

      expect([loads, second]).toStrictEqual([2, { rowsWritten: 2, source: "fake", isFallback: false }]);
    });
  });

  describe("when the loads are for different tickers", () => {
    it("runs each of them", async () => {
      let loads = 0;
      const load = async (): Promise<CacheLoadResult> => {
        loads += 1;
        await Promise.resolve();
        return { rowsWritten: 1, source: "fake", isFallback: false };
      };

      await Promise.all([
        store.cache.runOnce(PETR4_KEY, load),
        store.cache.runOnce("quotes:BR:stock:VALE3", load),
      ]);

      expect(loads).toBe(2);
    });
  });
});

describe("CacheService.closeInterruptedRuns()", () => {
  it("closes a run that never finished when the store opens again, and says why", async () => {
    const directory = mkdtempSync(TEMP_PREFIX);
    vi.spyOn(process.stderr, "write").mockReturnValue(true);
    const env = { INVESTMENT_MCP_LOG_LEVEL: "error" as const, INVESTMENT_MCP_CACHE_DIR: directory, INVESTMENT_MCP_CACHE_TTL_SECONDS: TTL_SECONDS };
    let store = await StoreService.open(env, () => START_MS);
    await store.cache.startRun({ category: "quotes", assetId: "BR:stock:PETR4", source: "yahoo" });
    store.close();

    store = await StoreService.open(env, () => START_MS);
    const rows = await store.writer.readRows("SELECT error, CAST(finished_at IS NOT NULL AS VARCHAR) AS finished FROM load_runs");
    store.close();
    rmSync(directory, { recursive: true, force: true });

    expect(rows).toStrictEqual([{ error: "interrupted: the server stopped before the load finished", finished: "true" }]);
  });
});

describe("CacheService.countRecentFailures()", () => {
  let directory: string;
  let store: StoreService;
  const since = new Date(START_MS - ONE_HOUR_MS);

  beforeEach(async () => {
    directory = mkdtempSync(TEMP_PREFIX);
    vi.spyOn(process.stderr, "write").mockReturnValue(true);
    store = await StoreService.open(
      { INVESTMENT_MCP_LOG_LEVEL: "info", INVESTMENT_MCP_CACHE_DIR: directory, INVESTMENT_MCP_CACHE_TTL_SECONDS: TTL_SECONDS },
      () => START_MS,
    );
  });

  afterEach(() => {
    store.close();
    vi.restoreAllMocks();
    rmSync(directory, { recursive: true, force: true });
  });

  describe("when a run was interrupted by a restart", () => {
    it("does not count it as a failure", async () => {
      await store.cache.startRun({ category: "quotes", assetId: PETR4_ASSET, source: "yahoo" });
      await store.cache.closeInterruptedRuns();
      const closed = await store.writer.readRows("SELECT CAST(count(*) AS INTEGER) AS total FROM load_runs WHERE error IS NOT NULL");
      expect(closed).toStrictEqual([{ total: 1 }]);

      expect(await store.cache.countRecentFailures("quotes", PETR4_ASSET, since)).toBe(0);
    });
  });

  describe("when a run failed with an error", () => {
    it("counts it, also when an interrupted run is beside it", async () => {
      await store.cache.startRun({ category: "quotes", assetId: PETR4_ASSET, source: "yahoo" });
      await store.cache.closeInterruptedRuns();
      const runId = await store.cache.startRun({ category: "quotes", assetId: PETR4_ASSET, source: "yahoo" });
      await store.cache.finishRun(runId, { rowsRead: 0, errorMessage: "yahoo failed (HttpRefusedError): HTTP 403" });

      expect(await store.cache.countRecentFailures("quotes", PETR4_ASSET, since)).toBe(1);
    });
  });
});
