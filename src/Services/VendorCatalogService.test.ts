import { join } from "node:path";
import { buildHeavyQueueFixture } from "@/Testing/LoadRuntimeFixture.ts";
import { afterEach, describe, expect, it, vi } from "vitest";
import { FallbackHttpAdapter } from "@/Adapters/Browser/FallbackHttpAdapter.ts";
import { ScopedBrowserHttpAdapter } from "@/Adapters/Browser/ScopedBrowserHttpAdapter.ts";
import { HttpAdapter } from "@/Adapters/Http/HttpAdapter.ts";
import { HttpRefusedError } from "@/Errors/HttpRefusedError.ts";
import { B3ListingAdapter } from "@/Adapters/B3/B3ListingAdapter.ts";
import { IbgeSectorAdapter } from "@/Adapters/Ibge/IbgeSectorAdapter.ts";
import { RawEnvSchema } from "@/Schemas/EnvSchema.ts";
import { VendorCatalogService } from "@/Services/VendorCatalogService.ts";
import { FakeBrowser } from "@/Testing/FakeBrowser.ts";
const CACHE_DIR_FAKE = "/cache-fake";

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
    it("returns the scoped browser adapter, which starts no browser until it is asked to read", () => {
      const env = RawEnvSchema.parse({ INVESTMENT_MCP_BROWSER: "on" });

      expect(VendorCatalogService.buildStatusInvestHttp(env)).toBeInstanceOf(ScopedBrowserHttpAdapter);
    });

    it("launches the executable path and the arguments from the environment", async () => {
      const browser = FakeBrowser.build();
      const env = RawEnvSchema.parse({
        INVESTMENT_MCP_BROWSER: "on",
        INVESTMENT_MCP_CACHE_DIR: CACHE_DIR_FAKE,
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

const CONFIGURED_PYTHON = join(import.meta.dirname, "..", "Testing", "fixtures", "yfinance", "configured-python.sh");

describe("VendorCatalogService.buildRuntime()", () => {
  describe("when INVESTMENT_MCP_PYTHON names the python of the yfinance library", () => {
    it("reads the quotes of yfinance with that python", async () => {
      const env = RawEnvSchema.parse({
        INVESTMENT_MCP_PYTHON: CONFIGURED_PYTHON,
        INVESTMENT_MCP_CACHE_DIR: CACHE_DIR_FAKE,
      });
      const runtime = VendorCatalogService.buildRuntime(env, buildHeavyQueueFixture());

      const request = { market: "BR", ticker: "PETR4", assetType: "stock" } as const;
      const result = await runtime.catalog.quotes.yfinance?.fetchTables(request);

      expect(result?.tables.asset).toMatchObject([{ name: "Configured Python S.A." }]);
      await runtime.close();
    });
  });

  describe("when the browser was used", () => {
    it("closes the browser session on close()", async () => {
      const browser = FakeBrowser.build({ titles: ["StatusInvest"] });
      const env = RawEnvSchema.parse({ INVESTMENT_MCP_BROWSER: "on", INVESTMENT_MCP_CACHE_DIR: CACHE_DIR_FAKE });
      const runtime = VendorCatalogService.buildRuntime(env, buildHeavyQueueFixture(), browser.launcher);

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
      const runtime = VendorCatalogService.buildRuntime(env, buildHeavyQueueFixture(), browser.launcher);

      await runtime.close();

      expect(browser.launches).toStrictEqual([]);
      expect(browser.sessionCloses).toBe(0);
    });
  });
});

describe("VendorCatalogService.buildVendorHttp()", () => {
  const IBGE_URL = `https://${IbgeSectorAdapter.HOST}/v3/agregados/6449`;
  const B3_URL = `https://${B3ListingAdapter.HOST}/listed/indexes`;
  const ELEVEN_BYTES_BASE64 = "aGVsbG8gd29ybGQ=";

  const stubVendorFetch = (): ReturnType<typeof vi.fn> => {
    const fetchMock = vi.fn(() => Promise.resolve(new Response("", { status: 403 })));
    vi.stubGlobal("fetch", fetchMock);
    return fetchMock;
  };

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  describe("when two sources with a fallback both get a 403", () => {
    it("reads both through one shared browser, which starts once", async () => {
      stubVendorFetch();
      const run = FakeBrowser.build();
      const env = RawEnvSchema.parse({});
      const browser = VendorCatalogService.buildSharedBrowser(env, run.launcher);
      const ibge = VendorCatalogService.buildVendorHttp(env, browser, { allowedHosts: [IbgeSectorAdapter.HOST] });
      const b3 = VendorCatalogService.buildVendorHttp(env, browser, { allowedHosts: [B3ListingAdapter.HOST] });

      await expect(ibge.getText(IBGE_URL)).resolves.toBe("ok");
      await expect(b3.getText(B3_URL)).resolves.toBe("ok");

      expect(run.launches).toHaveLength(1);
      expect(run.pages).toHaveLength(2);
    });
  });

  describe("when a source asks for a host outside its own list", () => {
    it("refuses it without starting the browser", async () => {
      stubVendorFetch();
      const run = FakeBrowser.build();
      const env = RawEnvSchema.parse({});
      const browser = VendorCatalogService.buildSharedBrowser(env, run.launcher);
      const ibge = VendorCatalogService.buildVendorHttp(env, browser, { allowedHosts: [IbgeSectorAdapter.HOST] });

      await expect(ibge.getText(B3_URL)).rejects.toBeInstanceOf(HttpRefusedError);
      expect(run.launches).toHaveLength(0);
    });
  });

  describe("when the browser answer is larger than the source's limit", () => {
    it("refuses it", async () => {
      stubVendorFetch();
      const answer = { status: 200, isRedirect: false, bodyBase64: ELEVEN_BYTES_BASE64 };
      const run = FakeBrowser.build({ answer: () => Promise.resolve(answer) });
      const env = RawEnvSchema.parse({});
      const browser = VendorCatalogService.buildSharedBrowser(env, run.launcher);
      const ibge = VendorCatalogService.buildVendorHttp(env, browser, {
        allowedHosts: [IbgeSectorAdapter.HOST],
        maxBytes: 4,
      });

      await expect(ibge.getBytes(IBGE_URL)).rejects.toBeInstanceOf(HttpRefusedError);
    });
  });

  describe("when INVESTMENT_MCP_BROWSER is off", () => {
    it("keeps the 403 and starts no browser", async () => {
      stubVendorFetch();
      const run = FakeBrowser.build();
      const env = RawEnvSchema.parse({ INVESTMENT_MCP_BROWSER: "off" });
      const browser = VendorCatalogService.buildSharedBrowser(env, run.launcher);
      const ibge = VendorCatalogService.buildVendorHttp(env, browser, { allowedHosts: [IbgeSectorAdapter.HOST] });

      await expect(ibge.getText(IBGE_URL)).rejects.toMatchObject({ status: 403 });
      expect(run.launches).toHaveLength(0);
    });
  });

  describe("when INVESTMENT_MCP_BROWSER is on", () => {
    it("reads StatusInvest through the browser and never through plain HTTP", async () => {
      const fetchMock = stubVendorFetch();
      const run = FakeBrowser.build();
      const env = RawEnvSchema.parse({ INVESTMENT_MCP_BROWSER: "on" });
      const browser = VendorCatalogService.buildSharedBrowser(env, run.launcher);
      const statusInvest = VendorCatalogService.buildStatusInvestWith(env, browser);

      await expect(statusInvest.getText("https://statusinvest.com.br/fii/getcaixa")).resolves.toBe("ok");
      expect(fetchMock).not.toHaveBeenCalled();
    });
  });
});
