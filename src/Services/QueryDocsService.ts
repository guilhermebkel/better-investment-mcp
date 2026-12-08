import { QueryDocsTexts } from "@/Guides/QueryDocsTexts.ts";
import type { DocumentedTable, InternalTable, QueryDocsTopic, StoreColumnRow } from "@/Protocols/GetQueryDocsProtocol.ts";
import type { MetricGroup } from "@/Protocols/SqlGuardProtocol.ts";
import { QUERY_DOCS_TOPICS } from "@/Schemas/GetQueryDocsSchema.ts";
import { DerivedMetricService } from "@/Services/DerivedMetricService.ts";
import { KeyHintService } from "@/Services/KeyHintService.ts";
import { MetricCatalogService } from "@/Services/MetricCatalogService.ts";
import { SqlGuardService } from "@/Services/SqlGuardService.ts";

const TOPIC_TO_SUMMARY: Readonly<Record<QueryDocsTopic, string>> = {
  tables: "every table and view with its filter and columns, the document types and the FRE items",
  metrics: "the metric groups, the closed names, and the derived metrics with their units and formulas",
  examples: "queries that run on the store, to copy and change",
  practices: "filters, periods, limits, and how to ask for the rest of an answer",
  failures: "each refusal and hint, and what to do about it",
  loading: "loads that take time, when to run a query again, and the search index",
  gaps: "known gaps in the data, and the workaround for each",
};

export class QueryDocsService {
  // Why: a topic is read by the model in one call, so its size is bounded here and checked by a test (as for the guides).
  static readonly MAX_CHARS = 4000;
  // Why: the tables part lists every table of the store with its columns (about 150 columns), which does not fit the guide size; it is the one part with its own bound (ADR 0053).
  static readonly TABLES_MAX_CHARS = 6000;

  // Why: the schema of the store is read from the store itself, so a table or a column is never listed from a copy that can drift.
  static readonly COLUMNS_SQL = "SELECT table_name, column_name FROM information_schema.columns WHERE table_schema = 'main' ORDER BY table_name, ordinal_position";

  static readonly TOPIC_TO_BUILDER: Readonly<Record<QueryDocsTopic, (columns: StoreColumnRow[]) => string>> = {
    tables: (columns) => QueryDocsService.buildTables(columns),
    metrics: () => QueryDocsService.buildMetrics(),
    examples: () => QueryDocsTexts.EXAMPLES,
    practices: () => QueryDocsTexts.PRACTICES,
    failures: () => QueryDocsTexts.FAILURES,
    loading: () => QueryDocsTexts.LOADING,
    gaps: () => QueryDocsTexts.GAPS,
  };

  static buildOverview(): string {
    const index = QUERY_DOCS_TOPICS.map((topic) => `- ${topic}: ${TOPIC_TO_SUMMARY[topic]}.`);
    return [
      "Query docs for query_sql. Read one part with the topic argument:",
      ...index,
    ].join("\n");
  }

  static buildTopic(topic: QueryDocsTopic, columns: StoreColumnRow[]): string {
    return QueryDocsService.TOPIC_TO_BUILDER[topic](columns);
  }

  static isDocumented(table: string): table is DocumentedTable {
    return Object.hasOwn(QueryDocsTexts.TABLE_TO_PURPOSE, table);
  }

  static isInternal(table: string): table is InternalTable {
    return QueryDocsTexts.INTERNAL_TABLES.some((internal) => internal === table);
  }

  static buildTables(columns: StoreColumnRow[]): string {
    const tableToColumns = QueryDocsService.groupColumns(columns);
    const documented = Object.keys(QueryDocsTexts.TABLE_TO_PURPOSE)
      .filter((table) => QueryDocsService.isDocumented(table));
    const described = documented
      .filter((table) => tableToColumns.has(table))
      .map((table) => QueryDocsService.describeTable(table, tableToColumns.get(table) ?? []));
    // Why: a table the store holds but the docs do not describe is listed with its columns, never dropped, so the model can still use it and a gap is visible.
    const undescribed = [...tableToColumns.keys()]
      .filter((table) => !QueryDocsService.isDocumented(table) && !QueryDocsService.isInternal(table))
      .map((table) => `${table}: not described yet. Columns: ${(tableToColumns.get(table) ?? []).join(", ")}.`);
    return [
      "Tables of query_sql. A filter is a WHERE with = or IN and literal values.",
      ...described,
      ...undescribed,
      `Internal, not for queries: ${QueryDocsTexts.INTERNAL_TABLES.join(", ")}. Read its text with the search_chunks macro inside query_sql instead.`,
      `document_type values: ${KeyHintService.DOCUMENT_TYPES.join(", ")}.`,
      "FRE items: filter item with = and the number as CVM writes it, for example item = '4.1'. The items by section are in get_guide topic fre.",
    ].join("\n");
  }

  static buildMetrics(): string {
    const groupLines = (Object.keys(QueryDocsTexts.GROUP_TO_LINE) as MetricGroup[])
      .map((group) => `- ${QueryDocsTexts.GROUP_TO_LINE[group]}`);
    const closedNames = MetricCatalogService.getKnownNames()
      .filter((name) => !name.startsWith(DerivedMetricService.PREFIX));
    const derivedLines = DerivedMetricService.NAMES.map((name) => {
      const unit = DerivedMetricService.NAME_TO_UNIT.get(name) ?? "unit not set";
      const formula = QueryDocsTexts.DERIVED_NAME_TO_FORMULA.get(name) ?? "formula not set";
      return `- ${DerivedMetricService.PREFIX}${name} (${unit}): ${formula}`;
    });
    // Why: the names a query used to read under derived.* for margins, returns and five-year growth are StatusInvest's fundamental.*; the list comes from the map the key hint reads too.
    const replacedLines = Object.entries(DerivedMetricService.REMOVED_TO_FUNDAMENTAL)
      .map(([removed, fundamental]) => `- ${removed} is ${fundamental}`);
    return [
      "Metric groups. asset_metrics.metric is group.name, compared with = or IN:",
      ...groupLines,
      `Closed names, spelled exactly as here: ${closedNames.join(", ")}.`,
      "For a margin, a return, net debt over EBIT or a five-year growth, use fundamental.* first: StatusInvest's yearly values, as_published, in percent (4.16 is 4.16%). When StatusInvest does not answer for an asset, the CVM statements compute the same names, with unit derived_from_cvm.",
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
    return `${table}: ${QueryDocsTexts.TABLE_TO_PURPOSE[table]} Filter: ${QueryDocsService.describeFilter(table)}. Columns: ${columns.join(", ")}.`;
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
