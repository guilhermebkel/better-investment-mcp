import { DEFAULT_LOAD_CONCURRENCY } from "@/Schemas/EnvSchema.ts";
import { WorkQueueService } from "@/Services/WorkQueueService.ts";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { StatusInvestAdapter } from "@/Adapters/StatusInvest/StatusInvestAdapter.ts";
import { HttpRefusedError } from "@/Errors/HttpRefusedError.ts";
import type { Env } from "@/Protocols/EnvProtocol.ts";
import type { HttpPort } from "@/Protocols/HttpProtocol.ts";
import type { Requirement } from "@/Protocols/SqlGuardProtocol.ts";
import { LoaderService } from "@/Services/LoaderService.ts";
import { ProviderRegistryService } from "@/Services/ProviderRegistryService.ts";
import { StoreService } from "@/Services/StoreService.ts";
import { VendorCatalogService } from "@/Services/VendorCatalogService.ts";

// Why: this test reaches the live CVM open data, so it runs with `pnpm test:integration` and never in `pnpm test`; it checks that the fundamentals computed from the CVM statements, when StatusInvest refuses, are close to the figures StatusInvest publishes (ADR 0055). StatusInvest is not reached live here: it answers 403 to the IP of a CI runner, so the published figures are fixed below.
const TICKER = "WEGE3";
const MARKET = "BR";
const ASSET_TYPE = "stock";
const ASSET_ID = "BR:stock:WEGE3";
const YEAR = { from: "2024-01-01", to: "2024-12-31" };
const TTL_SECONDS = 60;
const TIMEOUT_MS = 300000;
// Why: the margin is compared with a tolerance of 0.2 percentage points (the fallback uses the controllers' net income, as StatusInvest does); the ROE is compared with 1 point, the tolerance the Lote K brief fixed for the controllers' equity base.
const MARGIN_TOLERANCE_POINTS = 0.2;
const ROE_TOLERANCE_POINTS = 1;
const TEMP_PREFIX = join(tmpdir(), "fundamental-fallback-integration-");
// Why: the figures StatusInvest publishes for WEGE3 in 2024 (its indicators page), copied in by hand for Lote K; the values were read from StatusInvest on 2026-12-08. They are fixed here so the test does not depend on a StatusInvest that refuses the runner's IP.
const PUBLISHED_2024 = {
  "fundamental.margemliquida": 15.91,
  "fundamental.roe": 27.21,
} as const;

const buildRequirement = (category: Requirement["category"]): Requirement => ({
  category,
  table: "asset_metrics",
  market: MARKET,
  ticker: TICKER,
  assetType: ASSET_TYPE,
  period: YEAR,
});

const REFUSAL_DETAILS = "403 from the StatusInvest test double";
// Why: a StatusInvest that refuses every request, as the site does with a 403 when no browser is allowed; the adapter fails the load the same way it would for a real refusal.
const refusingHttp: HttpPort = {
  getText: () => Promise.reject(new HttpRefusedError(REFUSAL_DETAILS)),
  getCookies: () => Promise.reject(new HttpRefusedError(REFUSAL_DETAILS)),
  getBytes: () => Promise.reject(new HttpRefusedError(REFUSAL_DETAILS)),
  downloadToFile: () => Promise.reject(new HttpRefusedError(REFUSAL_DETAILS)),
  postForm: () => Promise.reject(new HttpRefusedError(REFUSAL_DETAILS)),
};

describe("the fundamentals of WEGE3 for 2024 when StatusInvest refuses", () => {
  let directories: string[];

  beforeEach(() => {
    directories = [];
    vi.spyOn(process.stderr, "write").mockReturnValue(true);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    for (const directory of directories) {
      rmSync(directory, { recursive: true, force: true });
    }
  });

  const openLoader = async (
    env: Partial<Env>,
    catalogOverride?: (catalog: Record<string, unknown>) => Record<string, unknown>,
  ) => {
    const directory = mkdtempSync(TEMP_PREFIX);
    directories.push(directory);
    const fullEnv: Env = { ...env, INVESTMENT_MCP_LOG_LEVEL: "error", INVESTMENT_MCP_CACHE_DIR: directory, INVESTMENT_MCP_CACHE_TTL_SECONDS: TTL_SECONDS };
    const store = await StoreService.open(fullEnv);
    const vendors = VendorCatalogService.buildRuntime(fullEnv);
    const catalog = catalogOverride === undefined ? vendors.catalog : catalogOverride(vendors.catalog);
    const registry = new ProviderRegistryService(fullEnv, catalog as typeof vendors.catalog);
    const loader = new LoaderService(store, registry, new WorkQueueService(DEFAULT_LOAD_CONCURRENCY));
    return { store, loader, close: vendors.close };
  };

  it("computes the margin and the ROE from the statements, close to the figures StatusInvest published for 2024", async () => {
    const refusing = new StatusInvestAdapter("fundamentals", refusingHttp);
    const fallback = await openLoader({}, (catalog) => ({
      ...catalog,
      fundamentals: { [refusing.vendor]: refusing },
    }));
    try {
      const entries = await fallback.loader.ensure([buildRequirement("statements"), buildRequirement("fundamentals")]);
      const fundamentalEntry = entries.find((entry) => entry.category === "fundamentals");
      expect(fundamentalEntry?.isDerivedFromCvm).toBe(true);
      const derivedRows = await fallback.store.writer.readRows(
        "SELECT metric, value, unit FROM asset_metrics WHERE asset_id = ? AND metric IN ('fundamental.margemliquida', 'fundamental.roe') AND reference_time_end = ?",
        [ASSET_ID, YEAR.to],
      );
      const readMetric = (rows: Record<string, unknown>[], metric: string): number => {
        return Number(rows.find((row) => row.metric === metric)?.value);
      };
      expect(derivedRows.every((row) => row.unit === "derived_from_cvm")).toBe(true);
      expect(Math.abs(readMetric(derivedRows, "fundamental.margemliquida") - PUBLISHED_2024["fundamental.margemliquida"]))
        .toBeLessThan(MARGIN_TOLERANCE_POINTS);
      expect(Math.abs(readMetric(derivedRows, "fundamental.roe") - PUBLISHED_2024["fundamental.roe"]))
        .toBeLessThan(ROE_TOLERANCE_POINTS);
    } finally {
      fallback.store.close();
      await fallback.close();
    }
  }, TIMEOUT_MS);
});
