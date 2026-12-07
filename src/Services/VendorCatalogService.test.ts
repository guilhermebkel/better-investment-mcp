import { describe, expect, it } from "vitest";
import { BrowserHttpAdapter } from "@/Adapters/Browser/BrowserHttpAdapter.ts";
import { HttpAdapter } from "@/Adapters/Http/HttpAdapter.ts";
import { RawEnvSchema } from "@/Schemas/EnvSchema.ts";
import { FakeBrowser } from "@/Testing/FakeBrowser.ts";
import { VendorCatalogService } from "@/Services/VendorCatalogService.ts";

describe("VendorCatalogService.buildStatusInvestHttp()", () => {
  describe("when INVESTMENT_MCP_BROWSER is not set", () => {
    it("returns the plain HTTP adapter, as before the browser existed", () => {
      const env = RawEnvSchema.parse({});

      expect(VendorCatalogService.buildStatusInvestHttp(env)).toBeInstanceOf(HttpAdapter);
    });
  });

  describe("when INVESTMENT_MCP_BROWSER is on", () => {
    it("returns the browser adapter, which starts no browser until it is asked to read", () => {
      const env = RawEnvSchema.parse({ INVESTMENT_MCP_BROWSER: "on" });

      expect(VendorCatalogService.buildStatusInvestHttp(env)).toBeInstanceOf(BrowserHttpAdapter);
    });
  });
});

describe("VendorCatalogService.buildRuntime()", () => {
  describe("when the browser was used", () => {
    it("closes the browser session on close()", async () => {
      const browser = FakeBrowser.build({ titles: ["StatusInvest"] });
      const env = RawEnvSchema.parse({ INVESTMENT_MCP_BROWSER: "on", INVESTMENT_MCP_CACHE_DIR: "/cache-fake" });
      const runtime = VendorCatalogService.buildRuntime(env, browser.launcher);

      const statusInvest = runtime.catalog.fund_data.statusinvest;
      await expect(
        statusInvest?.fetchTables({ market: "BR", ticker: "KNRI11", assetType: "fii" }) ?? Promise.resolve(),
      ).rejects.toThrow("the response format changed: StatusInvest did not send JSON for companytickerprovents; no row was written");
      await runtime.close();

      expect(browser.launches).toHaveLength(1);
      expect(browser.pages[0]?.closes).toBe(1);
      expect(browser.sessionCloses).toBe(1);
    });
  });

  describe("when the browser was never used", () => {
    it("starts no browser and closes nothing on close()", async () => {
      const browser = FakeBrowser.build();
      const env = RawEnvSchema.parse({ INVESTMENT_MCP_BROWSER: "on" });
      const runtime = VendorCatalogService.buildRuntime(env, browser.launcher);

      await runtime.close();

      expect(browser.launches).toStrictEqual([]);
      expect(browser.sessionCloses).toBe(0);
    });
  });
});
