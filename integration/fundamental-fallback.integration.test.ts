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

// Why: this test reaches the live CVM open data and StatusInvest, so it runs with `pnpm test:integration` and never in `pnpm test`; it compares the fundamentals that the CVM statements compute, when StatusInvest refuses, with the figures StatusInvest publishes (ADR 0055).
const TICKER = "WEGE3";
const MARKET = "BR";
const ASSET_TYPE = "stock";
const ASSET_ID = "BR:stock:WEGE3";
const YEAR = { from: "2024-01-01", to: "2024-12-31" };
const TTL_SECONDS = 60;
const TIMEOUT_MS = 300000;
// Why: the margin is compared with a tolerance of 0.2 percentage points (the fallback uses the controllers' net income, as StatusInvest does); the ROE is looser, 1 point, until the tester confirms StatusInvest's equity base on the first run.
const MARGIN_TOLERANCE_POINTS = 0.2;
const ROE_TOLERANCE_POINTS = 1;
const TEMP_PREFIX = join(tmpdir(), "fundamental-fallback-integration-");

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
    const loader = new LoaderService(store, new ProviderRegistryService(fullEnv, catalog as typeof vendors.catalog));
    return { store, loader, close: vendors.close };
  };

  it("computes the margin and the ROE from the statements, close to the figures StatusInvest publishes", async () => {
    const published = await openLoader({});
    try {
      await published.loader.ensure([buildRequirement("statements"), buildRequirement("fundamentals")]);
      const publishedRows = await published.store.writer.readRows(
        "SELECT metric, value, unit FROM asset_metrics WHERE asset_id = ? AND metric IN ('fundamental.margemliquida', 'fundamental.roe') AND reference_time_end = ?",
        [ASSET_ID, YEAR.to],
      );
      expect(publishedRows.every((row) => row.unit === "as_published")).toBe(true);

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
        expect(Math.abs(readMetric(derivedRows, "fundamental.margemliquida") - readMetric(publishedRows, "fundamental.margemliquida")))
          .toBeLessThan(MARGIN_TOLERANCE_POINTS);
        expect(Math.abs(readMetric(derivedRows, "fundamental.roe") - readMetric(publishedRows, "fundamental.roe")))
          .toBeLessThan(ROE_TOLERANCE_POINTS);
      } finally {
        fallback.store.close();
        await fallback.close();
      }
    } finally {
      published.store.close();
      await published.close();
    }
  }, TIMEOUT_MS);
});
