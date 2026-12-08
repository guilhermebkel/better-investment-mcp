import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { ASSET_LIABILITY_COLUMNS, COMPLEMENT_COLUMNS } from "@/Adapters/Cvm/CvmFundMonthlyAdapter.ts";
import { StatusInvestAdapter } from "@/Adapters/StatusInvest/StatusInvestAdapter.ts";
import { MetricCatalogService } from "@/Services/MetricCatalogService.ts";

describe("MetricCatalogService.isFundamentalName()", () => {
  it("knows every indicator StatusInvest publishes, as a fundamental name", () => {
    const fixture = JSON.parse(readFileSync(new URL("../Testing/fixtures/statusinvest/indicatorhistorical-csan3.json", import.meta.url), "utf8")) as { data: { key: string }[] };
    const keys = fixture.data.map((indicator) => `fundamental.${indicator.key}`);

    expect(keys.length).toBeGreaterThan(0);
    expect(keys.filter((key) => !MetricCatalogService.isFundamentalName(key))).toStrictEqual([]);
  });

  it("does not know a name that is not in the StatusInvest list, or a name in another group", () => {
    expect(MetricCatalogService.isFundamentalName("fundamental.margem_liquida")).toBe(false);
    expect(MetricCatalogService.isFundamentalName("statement.dre_con.3_01")).toBe(false);
    expect(MetricCatalogService.isFundamentalName("derived.roe")).toBe(false);
  });
});

describe("MetricCatalogService.getFundamentalNames()", () => {
  it("returns the StatusInvest names the isFundamentalName check accepts", () => {
    const names = MetricCatalogService.getFundamentalNames();

    expect(names).toContain("dividaliquida_ebitda");
    expect(names.filter((name) => !MetricCatalogService.isFundamentalName(`${MetricCatalogService.FUNDAMENTAL_PREFIX}${name}`))).toStrictEqual([]);
  });
});

describe("MetricCatalogService.getKnownNames()", () => {
  it("lists the closed names of the fund, macro, treasury and currency groups", () => {
    const names = MetricCatalogService.getKnownNames();

    expect(names).toContain("fund.quota");
    expect(names).toContain("macro.value");
    expect(names).toContain("treasury.buy_rate");
    expect(names).toContain("fx.sell_rate");
  });

  it("does not list a name that the server does not write", () => {
    const names = MetricCatalogService.getKnownNames();

    expect(names).not.toContain("fii.dividend_yield");
    expect(names).not.toContain("fx.ptax");
    expect(names).not.toContain("macro.selic");
  });

  it("does not list the fundamental or statement names, which the source sends", () => {
    const names = MetricCatalogService.getKnownNames();

    expect(names.some((name) => name.startsWith("fundamental."))).toBe(false);
    expect(names.some((name) => name.startsWith("statement."))).toBe(false);
  });

  it("knows exactly the FII columns the CVM and StatusInvest adapters write", () => {
    const fromCvm = [...COMPLEMENT_COLUMNS, ...ASSET_LIABILITY_COLUMNS].map(([, field]) => field);
    const fromStatusInvest = [
      ...Object.values(StatusInvestAdapter.RENT_FIELD_TO_COLUMN),
      ...Object.values(StatusInvestAdapter.EXPENSE_FIELD_TO_COLUMN),
      ...Object.values(StatusInvestAdapter.CASH_FIELD_TO_COLUMN),
      ...Object.values(StatusInvestAdapter.NET_WORTH_FIELD_TO_COLUMN),
    ];
    const adapterColumns = [...new Set([...fromCvm, ...fromStatusInvest])].toSorted();
    expect(adapterColumns).toStrictEqual([...MetricCatalogService.FII_COLUMNS].toSorted());
  });
});
