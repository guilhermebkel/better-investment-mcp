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

// Why: this test reaches the live CVM open data (and StatusInvest for the fundamentals it compares with), so it runs with `pnpm test:integration` and never in `pnpm test`; it checks the derived rows against figures the source publishes (issue #76).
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
// Why: the derived margin uses the consolidated net income (3.11) and the published one the net income of the controllers (3.11.01); the difference is the share of the non-controlling holders (3.11.02). For WEGE3 in 2024 it is about 0.7 percentage points, so the tolerance is 1 point.
const MARGIN_TOLERANCE_POINTS = 1;
// Why: StatusInvest publishes its margins in percent, so 0.18 of a derived ratio is 18 of a fundamental. The tester confirms this on the first run; if it is a fraction, set it to 1.
const FUNDAMENTAL_PERCENT_SCALE = 100;
const DERIVED_MARGIN = "derived.margem_liquida";
const FUNDAMENTAL_MARGIN = "fundamental.margemliquida";
const DERIVED_NET_DEBT = "derived.divida_liquida";
const FUNDAMENTAL_NET_DEBT_PATTERN = "fundamental.dividaliquida%";
const TEMP_PREFIX = join(tmpdir(), "derived-metrics-integration-");

const buildRequirement = (category: Requirement["category"], period: Period): Requirement => ({
  table: "asset_metrics",
  market: MARKET,
  ticker: TICKER,
  assetType: ASSET_TYPE,
  category,
  period,
});

describe("derived metrics against the published figures", () => {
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
    loader = new LoaderService(store, new ProviderRegistryService(env, vendors.catalog));
  }, TIMEOUT_MS);

  afterEach(async () => {
    store.close();
    await closeVendors();
    vi.restoreAllMocks();
    rmSync(directory, { recursive: true, force: true });
  });

  it("derives the net margin of WEGE3 for 2024 that the fundamentals publish", async () => {
    const entries = await loader.ensure([
      buildRequirement("statements", YEAR),
      buildRequirement("fundamentals", YEAR),
    ]);
    const failed = entries.filter((entry) => entry.status === "failed");
    expect(failed).toStrictEqual([]);

    const rows = await store.writer.readRows(
      "SELECT metric, value FROM asset_metrics WHERE asset_id = ? AND metric IN (?, ?) AND reference_time_end = ?",
      [ASSET_ID, DERIVED_MARGIN, FUNDAMENTAL_MARGIN, YEAR_END],
    );
    const derived = Number(rows.find((row) => row.metric === DERIVED_MARGIN)?.value);
    const published = Number(rows.find((row) => row.metric === FUNDAMENTAL_MARGIN)?.value);

    expect(Number.isFinite(derived)).toBe(true);
    const differencePoints = Math.abs(derived * FUNDAMENTAL_PERCENT_SCALE - published);
    expect(differencePoints).toBeLessThan(MARGIN_TOLERANCE_POINTS);
  }, TIMEOUT_MS);

  it("has the same sign for the net debt as the published net debt ratio", async () => {
    await loader.ensure([
      buildRequirement("statements", YEAR),
      buildRequirement("fundamentals", YEAR),
    ]);

    const derivedRows = await store.writer.readRows(
      "SELECT value FROM asset_metrics WHERE asset_id = ? AND metric = ? AND reference_time_end = ?",
      [ASSET_ID, DERIVED_NET_DEBT, YEAR_END],
    );
    const publishedRows = await store.writer.readRows(
      "SELECT value FROM asset_metrics WHERE asset_id = ? AND metric LIKE ? AND reference_time_end = ?",
      [ASSET_ID, FUNDAMENTAL_NET_DEBT_PATTERN, YEAR_END],
    );

    expect(derivedRows).toHaveLength(1);
    expect(publishedRows.length).toBeGreaterThan(0);
    const derivedSign = Math.sign(Number(derivedRows[0]?.value));
    const publishedSign = Math.sign(Number(publishedRows[0]?.value));
    expect(derivedSign).toBe(publishedSign);
  }, TIMEOUT_MS);
});
