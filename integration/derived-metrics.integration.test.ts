import { DEFAULT_LOAD_CONCURRENCY } from "@/Schemas/EnvSchema.ts";
import { WorkQueueService } from "@/Services/WorkQueueService.ts";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Env } from "@/Protocols/EnvProtocol.ts";
import type { Requirement } from "@/Protocols/SqlGuardProtocol.ts";
import { LoaderService } from "@/Services/LoaderService.ts";
import { ProviderRegistryService } from "@/Services/ProviderRegistryService.ts";
import { StoreService } from "@/Services/StoreService.ts";
import { VendorCatalogService } from "@/Services/VendorCatalogService.ts";

// Why: this test reaches the live CVM open data, so it runs with `pnpm test:integration` and never in `pnpm test`; it checks the derived rows in reais against the statement lines they are computed from (issue #76).
const TICKER = "WEGE3";
const MARKET = "BR";
const ASSET_TYPE = "stock";
const ASSET_ID = "BR:stock:WEGE3";
type Period = {
  from: string;
  to: string;
};

const YEAR: Period = {
  from: "2024-01-01",
  to: "2024-12-31",
};
const YEAR_END = "2024-12-31";
const TTL_SECONDS = 60;
const TIMEOUT_MS = 300000;
// Why: the derived rows left here are in reais (debt and cash), so they are checked against the statement lines they sum, not against a published figure; the margins and ratios are StatusInvest's fundamental.* now.
const DERIVED_DEBT = "derived.divida_bruta";
const DERIVED_CASH = "derived.caixa";
const DERIVED_NET_DEBT = "derived.divida_liquida";
const LOAN_LINES = ["statement.bpp_con.2_01_04", "statement.bpp_con.2_02_01"];
const CASH_LINES = ["statement.bpa_con.1_01_01", "statement.bpa_con.1_01_02"];
const REAIS_PRECISION = 2;
const TEMP_PREFIX = join(tmpdir(), "derived-metrics-integration-");

const buildRequirement = (category: Requirement["category"], period: Period): Requirement => ({
  table: "asset_metrics",
  market: MARKET,
  ticker: TICKER,
  assetType: ASSET_TYPE,
  category,
  period,
});

describe("derived debt and cash against the statement lines of WEGE3", () => {
  let directory: string;
  let store: StoreService;
  let loader: LoaderService;
  let closeVendors: () => Promise<void>;

  beforeEach(async () => {
    directory = mkdtempSync(TEMP_PREFIX);
    vi.spyOn(process.stderr, "write").mockReturnValue(true);
    const env: Env = {
      INVESTMENT_MCP_LOG_LEVEL: "error",
      INVESTMENT_MCP_CACHE_DIR: directory,
      INVESTMENT_MCP_CACHE_TTL_SECONDS: TTL_SECONDS,
    };
    store = await StoreService.open(env);
    const vendors = VendorCatalogService.buildRuntime(env);
    closeVendors = vendors.close;
    const registry = new ProviderRegistryService(env, vendors.catalog);
    loader = new LoaderService(store, registry, new WorkQueueService(DEFAULT_LOAD_CONCURRENCY));
  }, TIMEOUT_MS);

  afterEach(async () => {
    store.close();
    await closeVendors();
    vi.restoreAllMocks();
    rmSync(directory, { recursive: true, force: true });
  });

  it("writes the debt, the cash and the net debt of 2024 in reais as their statement lines sum", async () => {
    const entries = await loader.ensure([buildRequirement("statements", YEAR)]);
    const failed = entries.filter((entry) => entry.status === "failed");
    expect(failed).toStrictEqual([]);

    const lines = await store.writer.readRows(
      "SELECT metric, value, version FROM asset_metrics WHERE asset_id = ? AND reference_time_end = ? AND reference_time_start = ? AND metric IN (?, ?, ?, ?)",
      [ASSET_ID, YEAR_END, YEAR_END, ...LOAN_LINES, ...CASH_LINES],
    );
    const metricToLatestValue = new Map<string, number>();
    for (const line of lines) {
      const metric = String(line.metric);
      const version = Number(line.version ?? 0);
      if (!metricToLatestValue.has(metric) || version >= Number(metricToLatestValue.get(metric))) {
        metricToLatestValue.set(metric, Number(line.value));
      }
    }
    const readTotalValue = (metrics: readonly string[]): number => {
      return metrics.reduce((total, metric) => total + (metricToLatestValue.get(metric) ?? 0), 0);
    };
    const expectedDebt = readTotalValue(LOAN_LINES);
    const expectedCash = readTotalValue(CASH_LINES);

    const derived = await store.writer.readRows(
      "SELECT metric, value FROM asset_metrics WHERE asset_id = ? AND reference_time_end = ? AND metric IN (?, ?, ?)",
      [ASSET_ID, YEAR_END, DERIVED_DEBT, DERIVED_CASH, DERIVED_NET_DEBT],
    );
    const readDerivedValue = (metric: string): number => Number(derived.find((row) => row.metric === metric)?.value);

    expect(readDerivedValue(DERIVED_DEBT)).toBeCloseTo(expectedDebt, REAIS_PRECISION);
    expect(readDerivedValue(DERIVED_CASH)).toBeCloseTo(expectedCash, REAIS_PRECISION);
    expect(readDerivedValue(DERIVED_NET_DEBT)).toBeCloseTo(expectedDebt - expectedCash, REAIS_PRECISION);
  }, TIMEOUT_MS);
});
