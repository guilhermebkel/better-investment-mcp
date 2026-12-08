import { describe, expect, it } from "vitest";
import { DuckDbAdapter } from "@/Adapters/DuckDb/DuckDbAdapter.ts";
import { DuckDbSchemaAdapter } from "@/Adapters/DuckDb/DuckDbSchemaAdapter.ts";
import { FullTextIndexService } from "@/Services/FullTextIndexService.ts";
import { StoreTexts } from "@/Guides/StoreTexts.ts";
import type { DatabasePort } from "@/Protocols/DatabaseProtocol.ts";
import type { StoreColumnRow } from "@/Protocols/GetGuideProtocol.ts";
import { StoreColumnRowsSchema } from "@/Schemas/GetGuideSchema.ts";
import { DerivedMetricService } from "@/Services/DerivedMetricService.ts";
import { MetricCatalogService } from "@/Services/MetricCatalogService.ts";
import { SqlGuardService } from "@/Services/SqlGuardService.ts";
import { StoreGuideService } from "@/Services/StoreGuideService.ts";

const METRIC_GROUPS = ["statement", "derived", "fundamental", "fii", "fund", "macro", "treasury", "fx", "sector", "index", "banking"];

const openEmptyStore = async (): Promise<DatabasePort> => {
  const database = await DuckDbAdapter.openWriter(":memory:");
  await DuckDbSchemaAdapter.createSchema(database);
  return database;
};

const readStoreColumns = async (database: DatabasePort): Promise<StoreColumnRow[]> => {
  return StoreColumnRowsSchema.parse(await database.readRows(StoreGuideService.COLUMNS_SQL));
};

const readStoreTables = (columns: StoreColumnRow[]): string[] => {
  return [...new Set(columns.map((row) => row.table_name))].toSorted();
};

describe("StoreGuideService.buildTables()", () => {
  it("names every table and view the store holds, except the internal ones", async () => {
    const database = await openEmptyStore();
    const columns = await readStoreColumns(database);
    database.close();

    const tables = readStoreTables(columns).filter((table) => !StoreGuideService.isInternal(table));
    const text = StoreGuideService.buildTables(columns);

    expect(tables).toHaveLength(19);
    expect(tables.filter((table) => !text.includes(`\n${table}: `))).toStrictEqual([]);
  });

  it("says nothing is undescribed, so a table added to the store without docs fails here", async () => {
    const database = await openEmptyStore();
    const columns = await readStoreColumns(database);
    database.close();

    expect(StoreGuideService.buildTables(columns)).not.toContain("not described yet");
  });

  it("keeps a table the docs do not describe, with its columns, so the gap is visible", () => {
    const text = StoreGuideService.buildTables([{ table_name: "asset_new", column_name: "x" }]);

    expect(text).toContain("asset_new: not described yet. Columns: x.");
  });

  it("documents only tables the store holds", async () => {
    const database = await openEmptyStore();
    // Why: the stop words table is built by the full-text index after the schema, so it is not in the bare schema.
    const tables = [...readStoreTables(await readStoreColumns(database)), FullTextIndexService.STOP_WORD_TABLE];
    database.close();

    const documented = Object.keys(StoreTexts.TABLE_TO_PURPOSE);
    expect(documented.length).toBeGreaterThan(0);
    expect(documented.filter((table) => !tables.includes(table))).toStrictEqual([]);
  });

  it.each([
    ["asset_quotes", "Filter: asset_id."],
    ["asset_metrics", "Filter: asset_id and metric."],
    ["asset_filing_chunks", "Filter: asset_id and one of document_type or filing_id."],
    ["asset_coverage", "Filter: none."],
  ])("gives %s the filter the SQL guard applies: %s", async (table, filterText) => {
    const database = await openEmptyStore();
    const text = StoreGuideService.buildTables(await readStoreColumns(database));
    database.close();

    const line = text.split("\n").find((candidate) => candidate.startsWith(`${table}: `)) ?? "";

    expect(line).toContain(filterText);
  });

  it("lists the document types the key hint accepts", () => {
    expect(StoreGuideService.buildTables([])).toContain("document_type values: itr, dfp, fre, sustainability, material_fact, management_report, other, vlmo, cgvn.");
  });

  it("points to the FRE items in topic fre", () => {
    expect(StoreGuideService.buildTables([])).toContain("FRE items: filter item with = and the number as CVM writes it, for example item = '4.1'. The items by section are in topic fre.");
  });
});

describe("StoreGuideService.buildMetrics()", () => {
  it("starts a line for every metric group the SQL guard accepts, and no other", () => {
    const text = StoreGuideService.buildMetrics();
    const groupsInGuard = Object.keys(SqlGuardService.METRIC_GROUP_TO_CATEGORY).toSorted();

    expect(groupsInGuard).toStrictEqual([...METRIC_GROUPS].toSorted());
    expect(METRIC_GROUPS.filter((group) => !text.includes(`\n- ${group}.`))).toStrictEqual([]);
  });

  it("gives each derived metric its unit and its formula", () => {
    const text = StoreGuideService.buildMetrics();

    expect(text).toContain("- derived.lucro_cagr3 (ratio): compound annual growth of consolidated net income (3.11) over 3 years, a fraction; not written when an end is zero or negative.");
    expect(text).toContain("- derived.margem_liquida is fundamental.margemliquida");
    expect(text).toContain("- derived.divida_liquida (brl): divida_bruta minus caixa; a negative value is net cash.");
  });

  it("lists every derived name the store can hold, and none is missing a unit", () => {
    const text = StoreGuideService.buildMetrics();

    expect(DerivedMetricService.NAMES.filter((name) => !text.includes(`derived.${name} (`))).toStrictEqual([]);
    expect(text).not.toContain("unit not set");
  });

  it("lists the closed names without the derived ones", () => {
    const closedLine = StoreGuideService.buildMetrics().split("\n").find((line) => line.startsWith("Closed names")) ?? "";

    expect(closedLine).toContain("fund.quota, ");
    expect(closedLine).toContain("fii.net_worth");
    expect(closedLine).not.toContain("derived.");
  });

  it("lists every fundamental name of the catalog as fundamental.<name>", () => {
    const text = StoreGuideService.buildMetrics();
    const names = MetricCatalogService.getFundamentalNames();

    expect(names.filter((name) => !text.includes(`fundamental.${name}`))).toStrictEqual([]);
    expect(text).toContain("fundamental.dividaliquida_ebitda");
    expect(text).toContain("fundamental.margemebitda");
  });

  it("says which values have no field, and how a payout and a liquidity are read", () => {
    const text = StoreGuideService.buildMetrics();

    expect(text).toContain("No field holds a payout, a daily liquidity or a vacancy.");
    expect(text).toContain("asset_dividends divided by fundamental.lpa");
    expect(text).toContain("volume in asset_quotes");
  });

  it("points the CVM fallback to the sources topic", () => {
    expect(StoreGuideService.buildMetrics()).toContain("topic sources says which of these names the CVM statements compute.");
  });
});
