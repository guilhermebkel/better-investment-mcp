import { afterAll, describe, expect, it } from "vitest";
import { BrowserHttpAdapter } from "@/Adapters/Browser/BrowserHttpAdapter.ts";
import { EnvUtil } from "@/Utils/EnvUtil.ts";
import { VendorCatalogService } from "@/Services/VendorCatalogService.ts";

// Why: this test opens a real browser and the real site, so it runs only when the owner turns the browser on (ADR 0048); otherwise it is reported as skipped.
const IS_BROWSER_ON = EnvUtil.read().INVESTMENT_MCP_BROWSER === "on";
const FII_CASH_URL = "https://statusinvest.com.br/fii/getcaixa?code=KNRI11&type=0";

describe.runIf(IS_BROWSER_ON)("BrowserHttpAdapter.getText() against the StatusInvest site", () => {
  const adapter = VendorCatalogService.buildStatusInvestHttp(EnvUtil.read());

  afterAll(async () => {
    if (adapter instanceof BrowserHttpAdapter) {
      await adapter.close();
    }
  });

  it("reads the monthly cash section of a FII as JSON, through the challenge", async () => {
    const text = await adapter.getText(FII_CASH_URL);

    const parsed: unknown = JSON.parse(text);
    expect(typeof parsed === "object" && parsed !== null && "listMonth" in parsed).toStrictEqual(true);
  });
});
