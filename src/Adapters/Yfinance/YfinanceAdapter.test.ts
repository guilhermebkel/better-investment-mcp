import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { YfinanceAdapter } from "@/Adapters/Yfinance/YfinanceAdapter.ts";
import { WorkQueueService } from "@/Services/WorkQueueService.ts";
import { buildHeavyQueueFixture } from "@/Testing/LoadRuntimeFixture.ts";
const PETR4_ASSET = "BR:stock:PETR4";
const CONFIGURED_PYTHON = join(import.meta.dirname, "..", "..", "Testing", "fixtures", "yfinance", "configured-python.sh");
const MISSING_PYTHON = "definitely-not-installed-here";
const QUOTE_DAY = "2026-11-02";
const EX_DAY = "2026-10-15";
const COMPANY_NAME = "Petroleo Brasileiro S.A.";

// Why: the Python library is replaced by a recorded answer of the same shape; the live check runs the real library.
const ANSWER = JSON.stringify({
  quotes: [
    { date: QUOTE_DAY, open: 37.1, high: 37.5, low: 36.9, close: 37.3, adjClose: 36.2, volume: 1000 },
    { date: "2026-11-03", open: null, high: null, low: null, close: null, adjClose: null, volume: null },
    { date: "2026-11-04", open: 37.4, high: 37.9, low: 37.2, close: 37.3, adjClose: 36.2, volume: 0 },
  ],
  dividends: [{ exDate: EX_DAY, amount: 0.5 }],
  splits: [{ date: "2019-01-02", ratio: 2 }],
  currency: "BRL",
  name: COMPANY_NAME,
});

const buildAdapter = (answer: string, symbols: string[] = []): YfinanceAdapter<"quotes"> => new YfinanceAdapter("quotes", {
  workQueue: buildHeavyQueueFixture(),
  run: (symbol) => {
    symbols.push(symbol);
    return Promise.resolve(answer);
  },
});

describe("YfinanceAdapter.runPython()", () => {
  it("runs the program that the python option names", async () => {
    const adapter = new YfinanceAdapter("quotes", { workQueue: buildHeavyQueueFixture(), python: CONFIGURED_PYTHON });

    const result = await adapter.fetchTables({ market: "BR", ticker: "PETR4", assetType: "stock" });

    expect(result.tables.asset).toMatchObject([{ name: "Configured Python S.A." }]);
  });

  it("names the symbol and fails when the program it names is missing", async () => {
    const adapter = new YfinanceAdapter("quotes", { workQueue: buildHeavyQueueFixture(), python: MISSING_PYTHON });

    await expect(adapter.fetchTables({ market: "BR", ticker: "PETR4", assetType: "stock" })).rejects.toThrow("yfinance failed for PETR4.SA");
  });
});

describe("YfinanceAdapter.fetchTables()", () => {
  it("asks the library for the Brazilian symbol with the .SA suffix, and no other", async () => {
    const symbols: string[] = [];
    await buildAdapter(ANSWER, symbols).fetchTables({ market: "BR", ticker: "PETR4", assetType: "stock" });

    expect(symbols).toStrictEqual(["PETR4.SA"]);
  });

  it("writes the quotes, skipping a day with no close, and flags the day that repeats with zero volume", async () => {
    const result = await buildAdapter(ANSWER).fetchTables({ market: "BR", ticker: "PETR4", assetType: "stock" });

    expect(result.tables.asset_quotes).toHaveLength(2);
    expect(result.tables.asset_quotes?.[0]).toMatchObject({
      asset_id: PETR4_ASSET, reference_time_start: QUOTE_DAY, close: 37.3, adj_close: 36.2,
    });
    expect(result.tables.asset_quotes?.[1]).toMatchObject({ reference_time_start: "2026-11-04", is_stale: true });
  });

  it("writes the dividends and splits with their dates, and the asset name", async () => {
    const result = await buildAdapter(ANSWER).fetchTables({ market: "BR", ticker: "PETR4", assetType: "stock" });

    expect(result.tables.asset_dividends?.[0]).toMatchObject({ asset_id: PETR4_ASSET, ex_time: EX_DAY, amount: 0.5, kind: "dividend" });
    expect(result.tables.asset_splits?.[0]).toMatchObject({ ex_time: "2019-01-02", ratio: 2 });
    expect(result.tables.asset?.[0]).toMatchObject({ asset_id: PETR4_ASSET, name: COMPANY_NAME, currency: "BRL" });
  });

  it("refuses an answer of another shape, and writes nothing", async () => {
    await expect(buildAdapter("{\"unexpected\": true}").fetchTables({ market: "BR", ticker: "PETR4", assetType: "stock" })).rejects.toThrow(
      "the response format changed: yfinance sent an unknown shape for PETR4.SA; no row was written",
    );
  });

  it("keeps only the quotes and dividends of the requested period, though the library sends the whole history", async () => {
    const whole = JSON.stringify({
      quotes: [
        { date: "1999-12-31", open: 10, high: 10, low: 10, close: 10, adjClose: 9, volume: 500 },
        { date: QUOTE_DAY, open: 37.1, high: 37.5, low: 36.9, close: 37.3, adjClose: 36.2, volume: 1000 },
      ],
      dividends: [{ exDate: "1999-06-01", amount: 0.1 }, { exDate: EX_DAY, amount: 0.5 }],
      splits: [],
      currency: "BRL",
      name: COMPANY_NAME,
    });
    const result = await buildAdapter(whole).fetchTables({
      market: "BR", ticker: "PETR4", assetType: "stock", period: { from: "2024-01-01", to: "2026-12-31" },
    });

    expect(result.tables.asset_quotes).toHaveLength(1);
    expect(result.tables.asset_quotes?.[0]).toMatchObject({ reference_time_start: QUOTE_DAY });
    expect(result.tables.asset_dividends).toHaveLength(1);
    expect(result.tables.asset_dividends?.[0]).toMatchObject({ ex_time: EX_DAY });
  });

  it("fails with the ticker when the library sends no price for it, instead of loading nothing as a success", async () => {
    const noPrice = JSON.stringify({
      quotes: [{ date: "2026-11-02", open: null, high: null, low: null, close: null, adjClose: null, volume: null }],
      dividends: [],
      splits: [],
      currency: null,
      name: null,
    });
    await expect(buildAdapter(noPrice).fetchTables({ market: "BR", ticker: "ZZZZ9", assetType: "stock" })).rejects.toThrow(
      "yfinance has no quotes for ZZZZ9",
    );
  });

  it("names the market it does not map", () => {
    expect(() => YfinanceAdapter.buildSymbol("XX", "PETR4")).toThrow("yfinance does not map the market XX to a symbol");
  });

  describe("when one heavy slot is shared", () => {
    const SETTLE_TURNS = 20;
    const waitForCalls = async (): Promise<void> => {
      for (let turn = 0; turn < SETTLE_TURNS; turn += 1) {
        await new Promise<void>((resolve) => setImmediate(resolve));
      }
    };

    it("runs one library call at a time, so a second ticker waits for the first", async () => {
      const started: string[] = [];
      let openGate: () => void = () => undefined;
      const gate = new Promise<void>((resolve) => {
        openGate = resolve;
      });
      const adapter = new YfinanceAdapter("quotes", {
        workQueue: new WorkQueueService(1),
        run: async (symbol) => {
          started.push(symbol);
          await gate;
          return ANSWER;
        },
      });

      const first = adapter.fetchTables({ market: "BR", ticker: "PETR4", assetType: "stock" });
      const second = adapter.fetchTables({ market: "BR", ticker: "VALE3", assetType: "stock" });
      await vi.waitFor(() => {
        expect(started).toStrictEqual(["PETR4.SA"]);
      });
      await waitForCalls();
      expect(started).toStrictEqual(["PETR4.SA"]);
      openGate();
      await Promise.all([first, second]);

      expect(started).toStrictEqual(["PETR4.SA", "VALE3.SA"]);
    });

    it("gives the slot back when the library fails, so the next ticker is read", async () => {
      const adapter = new YfinanceAdapter("quotes", {
        workQueue: new WorkQueueService(1),
        run: (symbol) => {
          if (symbol === "PETR4.SA") {
            return Promise.reject(new Error("yfinance failed"));
          }
          return Promise.resolve(ANSWER);
        },
      });

      await expect(adapter.fetchTables({ market: "BR", ticker: "PETR4", assetType: "stock" })).rejects.toThrow("yfinance failed");
      await expect(adapter.fetchTables({ market: "BR", ticker: "VALE3", assetType: "stock" })).resolves.toMatchObject({ source: "yfinance" });
    });
  });
});
