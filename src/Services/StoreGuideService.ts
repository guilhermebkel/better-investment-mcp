import { StoreTexts } from "@/Guides/StoreTexts.ts";
import type { DocumentedTable, InternalTable, StoreColumnRow } from "@/Protocols/GetGuideProtocol.ts";
import type { MetricGroup } from "@/Protocols/SqlGuardProtocol.ts";
import { DerivedMetricService } from "@/Services/DerivedMetricService.ts";
import { KeyHintService } from "@/Services/KeyHintService.ts";
import { MetricCatalogService } from "@/Services/MetricCatalogService.ts";
import { SqlGuardService } from "@/Services/SqlGuardService.ts";

export class StoreGuideService {
  // Why: the schema of the store is read from the store itself, so a table or a column is never listed from a copy that can drift.
  static readonly COLUMNS_SQL = "SELECT table_name, column_name FROM information_schema.columns WHERE table_schema = 'main' ORDER BY table_name, ordinal_position";

  static isDocumented(table: string): table is DocumentedTable {
    return Object.hasOwn(StoreTexts.TABLE_TO_PURPOSE, table);
  }

  static isInternal(table: string): table is InternalTable {
    return StoreTexts.INTERNAL_TABLES.some((internal) => internal === table);
  }

  static buildTables(columns: StoreColumnRow[]): string {
    const tableToColumns = StoreGuideService.groupColumns(columns);
    const documented = Object.keys(StoreTexts.TABLE_TO_PURPOSE)
      .filter((table) => StoreGuideService.isDocumented(table));
    const described = documented
      .filter((table) => tableToColumns.has(table))
      .map((table) => StoreGuideService.describeTable(table, tableToColumns.get(table) ?? []));
    // Why: a table the store holds but the docs do not describe is listed with its columns, never dropped, so the model can still use it and a gap is visible.
    const undescribed = [...tableToColumns.keys()]
      .filter((table) => !StoreGuideService.isDocumented(table) && !StoreGuideService.isInternal(table))
      .map((table) => `${table}: not described yet. Columns: ${(tableToColumns.get(table) ?? []).join(", ")}.`);
    return [
      "Tables of query_sql. A filter is a WHERE with = or IN and literal values.",
      ...described,
      ...undescribed,
      `Internal, not for queries: ${StoreTexts.INTERNAL_TABLES.join(", ")}. Read its text with the search_chunks macro inside query_sql instead.`,
      `document_type values: ${KeyHintService.DOCUMENT_TYPES.join(", ")}.`,
      "FRE items: filter item with = and the number as CVM writes it, for example item = '4.1'. The items by section are in topic fre.",
    ].join("\n");
  }

  static buildMetrics(): string {
    const groupLines = (Object.keys(StoreTexts.GROUP_TO_LINE) as MetricGroup[])
      .map((group) => `- ${StoreTexts.GROUP_TO_LINE[group]}`);
    const closedNames = MetricCatalogService.getKnownNames()
      .filter((name) => !name.startsWith(DerivedMetricService.PREFIX));
    const derivedLines = DerivedMetricService.NAMES.map((name) => {
      const unit = DerivedMetricService.NAME_TO_UNIT.get(name) ?? "unit not set";
      const formula = StoreTexts.DERIVED_NAME_TO_FORMULA.get(name) ?? "formula not set";
      return `- ${DerivedMetricService.PREFIX}${name} (${unit}): ${formula}`;
    });
    // Why: the names a query used to read under derived.* for margins, returns and five-year growth are StatusInvest's fundamental.*; the list comes from the map the key hint reads too.
    const replacedLines = Object.entries(DerivedMetricService.REMOVED_TO_FUNDAMENTAL)
      .map(([removed, fundamental]) => `- ${removed} is ${fundamental}`);
    const fundamentalNames = MetricCatalogService.getFundamentalNames()
      .map((name) => `${MetricCatalogService.FUNDAMENTAL_PREFIX}${name}`);
    return [
      "Metric groups. asset_metrics.metric is group.name, compared with = or IN:",
      ...groupLines,
      `Closed names, spelled exactly as here: ${closedNames.join(", ")}.`,
      "For a margin, a return, net debt over EBIT or a five-year growth, use fundamental.* first: StatusInvest's yearly values, as_published, in percent (4.16 is 4.16%). When StatusInvest does not answer for an asset, topic sources says which of these names the CVM statements compute.",
      `Fundamental names, the values StatusInvest publishes as they are: ${fundamentalNames.join(", ")}.`,
      "No field holds a payout, a daily liquidity or a vacancy. A payout is asset_dividends divided by fundamental.lpa; a daily liquidity is the volume in asset_quotes. fii.net_worth is the total net worth of a FII, not per quota.",
      "Derived names that the server no longer writes, and their fundamental.* names:",
      ...replacedLines,
      "Derived metrics, computed by the server (unit, then formula):",
      ...derivedLines,
      `The statement lines they read: ${Object.values(DerivedMetricService.LINE_TO_METRIC).join(", ")}.`,
    ].join("\n");
  }

  private static describeFilter(table: string): string {
    if (!SqlGuardService.isDataTable(table)) {
      return "none";
    }
    const filters = SqlGuardService.TABLE_TO_FILTERS[table];
    const required = filters.columns.join(" and ");
    return filters.anyOf.length === 0 ? required : `${required} and one of ${filters.anyOf.join(" or ")}`;
  }

  private static describeTable(table: DocumentedTable, columns: string[]): string {
    return `${table}: ${StoreTexts.TABLE_TO_PURPOSE[table]} Filter: ${StoreGuideService.describeFilter(table)}. Columns: ${columns.join(", ")}.`;
  }

  private static groupColumns(columns: StoreColumnRow[]): Map<string, string[]> {
    const tableToColumns = new Map<string, string[]>();
    for (const row of columns) {
      const known = tableToColumns.get(row.table_name) ?? [];
      tableToColumns.set(row.table_name, [...known, row.column_name]);
    }
    return tableToColumns;
  }
}
