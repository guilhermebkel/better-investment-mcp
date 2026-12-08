import { describe, expect, it } from "vitest";
import { ASSET_LIABILITY_COLUMNS, COMPLEMENT_COLUMNS } from "@/Adapters/Cvm/CvmFundMonthlyAdapter.ts";
import { StatusInvestAdapter } from "@/Adapters/StatusInvest/StatusInvestAdapter.ts";
import { MetricCatalogService } from "@/Services/MetricCatalogService.ts";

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
