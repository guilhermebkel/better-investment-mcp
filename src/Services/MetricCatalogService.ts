import type { ClosedMetric, FiiColumn } from "@/Protocols/MetricCatalogProtocol.ts";
import { DerivedMetricService } from "@/Services/DerivedMetricService.ts";

const CLOSED_METRICS: readonly ClosedMetric[] = [
  "fund.quota", "fund.net_worth", "fund.total_value", "fund.subscriptions", "fund.redemptions", "fund.holders",
  "macro.value",
  "treasury.buy_rate", "treasury.sell_rate", "treasury.buy_unit_price", "treasury.sell_unit_price", "treasury.base_unit_price",
  "fx.buy_rate", "fx.sell_rate",
];

const FII_COLUMNS: readonly FiiColumn[] = [
  "net_worth", "liquidity_requirement", "cash_available", "government_bonds", "corporate_bonds", "fixed_income_funds",
  "distributable_income", "rental_revenue", "property_sales_revenue", "other_revenue", "total_revenue",
  "management_fee", "performance_fee", "property_acquisitions", "other_expenses", "total_expenses",
];

export class MetricCatalogService {
  static getKnownNames(): readonly string[] {
    // Why: the fundamental and statement names come from the source, so they are read from the stored data, not listed here (issue #76).
    return [
      ...CLOSED_METRICS,
      ...FII_COLUMNS.map((column) => `fii.${column}`),
      ...DerivedMetricService.NAMES.map((name) => `${DerivedMetricService.PREFIX}${name}`),
    ];
  }

  static readonly CLOSED_METRICS: readonly ClosedMetric[] = CLOSED_METRICS;
  static readonly FII_COLUMNS: readonly FiiColumn[] = FII_COLUMNS;
}
