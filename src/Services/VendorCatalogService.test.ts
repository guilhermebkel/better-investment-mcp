import { describe, expect, it } from "vitest";
import { BrowserHttpAdapter } from "@/Adapters/Browser/BrowserHttpAdapter.ts";
import { FallbackHttpAdapter } from "@/Adapters/Browser/FallbackHttpAdapter.ts";
import { HttpAdapter } from "@/Adapters/Http/HttpAdapter.ts";
import { RawEnvSchema } from "@/Schemas/EnvSchema.ts";
import { VendorCatalogService } from "@/Services/VendorCatalogService.ts";
import { FakeBrowser } from "@/Testing/FakeBrowser.ts";

const STATUS_INVEST_FII_URL = "https://statusinvest.com.br/fii/getcaixa?code=KNRI11&type=0";

describe("VendorCatalogService.buildStatusInvestHttp()", () => {
  describe("when INVESTMENT_MCP_BROWSER is not set", () => {
    it("returns the auto fallback adapter, which starts no browser until a read gets a 403", () => {
      const browser = FakeBrowser.build();
      const env = RawEnvSchema.parse({});

      expect(VendorCatalogService.buildStatusInvestHttp(env, browser.launcher)).toBeInstanceOf(FallbackHttpAdapter);
      expect(browser.launches).toHaveLength(0);
    });
  });

  describe("when INVESTMENT_MCP_BROWSER is off", () => {
    it("returns the plain HTTP adapter only", () => {
      const env = RawEnvSchema.parse({ INVESTMENT_MCP_BROWSER: "off" });

      expect(VendorCatalogService.buildStatusInvestHttp(env)).toBeInstanceOf(HttpAdapter);
    });
  });

  describe("when INVESTMENT_MCP_BROWSER is auto", () => {
    it("returns the fallback adapter, which starts no browser until a read gets a 403", () => {
      const browser = FakeBrowser.build();
      const env = RawEnvSchema.parse({ INVESTMENT_MCP_BROWSER: "auto" });

      expect(VendorCatalogService.buildStatusInvestHttp(env, browser.launcher)).toBeInstanceOf(FallbackHttpAdapter);
      expect(browser.launches).toHaveLength(0);
    });
  });

  describe("when INVESTMENT_MCP_BROWSER is on", () => {
    it("returns the browser adapter, which starts no browser until it is asked to read", () => {
      const env = RawEnvSchema.parse({ INVESTMENT_MCP_BROWSER: "on" });

      expect(VendorCatalogService.buildStatusInvestHttp(env)).toBeInstanceOf(BrowserHttpAdapter);
    });

    it("launches the executable path and the arguments from the environment", async () => {
      const browser = FakeBrowser.build();
      const env = RawEnvSchema.parse({
        INVESTMENT_MCP_BROWSER: "on",
        INVESTMENT_MCP_CACHE_DIR: "/cache-fake",
        INVESTMENT_MCP_BROWSER_EXECUTABLE_PATH: "/usr/bin/chromium",
        INVESTMENT_MCP_BROWSER_ARGS: "--no-sandbox, --disable-dev-shm-usage",
      });
      const http = VendorCatalogService.buildStatusInvestHttp(env, browser.launcher);

      await http.getBytes(STATUS_INVEST_FII_URL);

      expect(browser.launches).toStrictEqual([{
        channel: "chrome",
        isHeadless: false,
        profileDir: "/cache-fake/investment-mcp-browser-profile",
        executablePath: "/usr/bin/chromium",
        args: ["--no-sandbox", "--disable-dev-shm-usage"],
      }]);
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
