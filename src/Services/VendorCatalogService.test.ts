import { describe, expect, it } from "vitest";
import { BrowserHttpAdapter } from "@/Adapters/Browser/BrowserHttpAdapter.ts";
import { HttpAdapter } from "@/Adapters/Http/HttpAdapter.ts";
import { RawEnvSchema } from "@/Schemas/EnvSchema.ts";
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
