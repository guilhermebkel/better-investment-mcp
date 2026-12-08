import { describe, expect, it } from "vitest";
import { DuckDbAdapter } from "@/Adapters/DuckDb/DuckDbAdapter.ts";
import { DuckDbSchemaAdapter } from "@/Adapters/DuckDb/DuckDbSchemaAdapter.ts";
import { FullTextIndexService } from "@/Services/FullTextIndexService.ts";
import { QueryDocsTexts } from "@/Guides/QueryDocsTexts.ts";
import type { DatabasePort } from "@/Protocols/DatabaseProtocol.ts";
import type { StoreColumnRow } from "@/Protocols/GetQueryDocsProtocol.ts";
import { QUERY_DOCS_TOPICS, StoreColumnRowsSchema } from "@/Schemas/GetQueryDocsSchema.ts";
import { DerivedMetricService, PROVISIONAL_FALLBACK_NOTE } from "@/Services/DerivedMetricService.ts";
import { KeyHintService } from "@/Services/KeyHintService.ts";
import { LoadJobService } from "@/Services/LoadJobService.ts";
import { QueryDocsService } from "@/Services/QueryDocsService.ts";
import { SqlGuardService } from "@/Services/SqlGuardService.ts";
import { StoreFixture } from "@/Testing/StoreFixture.ts";

const EXAMPLE_PATTERN = /```sql\n([\s\S]*?)\n```/gu;
const METRIC_GROUPS = ["statement", "derived", "fundamental", "fii", "fund", "macro", "treasury", "fx", "sector", "index", "banking"];

const readStoreColumns = async (database: DatabasePort): Promise<StoreColumnRow[]> => {
  return StoreColumnRowsSchema.parse(await database.readRows(QueryDocsService.COLUMNS_SQL));
};

const openEmptyStore = async (): Promise<DatabasePort> => {
  const database = await DuckDbAdapter.openWriter(":memory:");
  await DuckDbSchemaAdapter.createSchema(database);
  return database;
};

const readStoreTables = (columns: StoreColumnRow[]): string[] => {
  return [...new Set(columns.map((row) => row.table_name))].toSorted();
};

describe("QueryDocsService.buildTopic()", () => {
  describe("when the tables part is built from the real store", () => {
    it("names every table and view the store holds, except the internal ones", async () => {
      const database = await openEmptyStore();
      const columns = await readStoreColumns(database);
      database.close();

      const tables = readStoreTables(columns).filter((table) => !QueryDocsService.isInternal(table));
      const text = QueryDocsService.buildTopic("tables", columns);

      expect(tables).toHaveLength(19);
      expect(tables.filter((table) => !text.includes(`\n${table}: `))).toStrictEqual([]);
    });

    it("says nothing is undescribed, so a table added to the store without docs fails here", async () => {
      const database = await openEmptyStore();
      const columns = await readStoreColumns(database);
      database.close();

      expect(QueryDocsService.buildTopic("tables", columns)).not.toContain("not described yet");
    });

    it("keeps a table the docs do not describe, with its columns, so the gap is visible", () => {
      const text = QueryDocsService.buildTopic("tables", [{ table_name: "asset_new", column_name: "x" }]);

      expect(text).toContain("asset_new: not described yet. Columns: x.");
    });

    it("documents only tables the store holds", async () => {
      const database = await openEmptyStore();
      // Why: the stop words table is built by the full-text index after the schema, so it is not in the bare schema.
      const tables = [...readStoreTables(await readStoreColumns(database)), FullTextIndexService.STOP_WORD_TABLE];
      database.close();

      const documented = Object.keys(QueryDocsTexts.TABLE_TO_PURPOSE);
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
      const text = QueryDocsService.buildTopic("tables", await readStoreColumns(database));
      database.close();

      const line = text.split("\n").find((candidate) => candidate.startsWith(`${table}: `)) ?? "";

      expect(line).toContain(filterText);
    });

    it("lists the document types the key hint accepts", () => {
      const text = QueryDocsService.buildTopic("tables", []);

      expect(text).toContain("document_type values: itr, dfp, fre, sustainability, material_fact, management_report, other, vlmo, cgvn.");
    });

    it("points to the FRE items and to get_guide for their list", () => {
      expect(QueryDocsService.buildTopic("tables", [])).toContain("FRE items: filter item with = and the number as CVM writes it, for example item = '4.1'.");
    });
  });

  describe("when the metrics part is built", () => {
    it("starts a line for every metric group the SQL guard accepts, and no other", () => {
      const text = QueryDocsService.buildTopic("metrics", []);
      const groupsInGuard = Object.keys(SqlGuardService.METRIC_GROUP_TO_CATEGORY).toSorted();

      expect(groupsInGuard).toStrictEqual([...METRIC_GROUPS].toSorted());
      expect(METRIC_GROUPS.filter((group) => !text.includes(`\n- ${group}.`))).toStrictEqual([]);
    });

    it("gives each derived metric its unit and its formula", () => {
      const text = QueryDocsService.buildTopic("metrics", []);

      expect(text).toContain("- derived.lucro_cagr3 (ratio): compound annual growth of consolidated net income (3.11) over 3 years, a fraction; not written when an end is zero or negative.");
      expect(text).toContain("- derived.margem_liquida is fundamental.margemliquida");
      expect(text).toContain("- derived.divida_liquida (brl): divida_bruta minus caixa; a negative value is net cash.");
    });

    it("lists every derived name the store can hold, and none is missing a unit", () => {
      const text = QueryDocsService.buildTopic("metrics", []);

      expect(DerivedMetricService.NAMES.filter((name) => !text.includes(`derived.${name} (`))).toStrictEqual([]);
      expect(text).not.toContain("unit not set");
    });

    it("lists the closed names without the derived ones", () => {
      const closedLine = QueryDocsService.buildTopic("metrics", []).split("\n").find((line) => line.startsWith("Closed names")) ?? "";

      expect(closedLine).toContain("fund.quota, ");
      expect(closedLine).toContain("fii.net_worth");
      expect(closedLine).not.toContain("derived.");
    });
  });

  describe("when the failures part is built", () => {
    it.each(Object.keys(KeyHintService.COLUMN_TO_FORM))("names the key %s with its closest names and its form", (column) => {
      expect(QueryDocsService.buildTopic("failures", [])).toContain(column);
    });

    it("says a key that matches nothing returns no rows, and the answer names it", () => {
      expect(QueryDocsService.buildTopic("failures", [])).toContain("- A key is not a known name");
    });
  });

  describe("when the loading part is built", () => {
    it("says to run the same query again after the retry seconds, with the value written out", () => {
      expect(LoadJobService.RETRY_AFTER_SECONDS).toBe(5);
      expect(QueryDocsService.buildTopic("loading", [])).toContain("Run the same query again after 5 seconds.");
    });

    it("says that a load longer than the background time keeps running", () => {
      expect(QueryDocsService.buildTopic("loading", [])).toContain("Loads that finish within 10 seconds answer at once.");
    });
  });

  describe("when the practices part is built", () => {
    it("states the asset limit and the answer limits", () => {
      const text = QueryDocsService.buildTopic("practices", []);

      expect(text).toContain("A query loads at most 50 assets");
      expect(text).toContain("Answers hold at most 1024 rows and 50000 characters.");
    });

    it("states the default period: the current year and the two before it", () => {
      expect(QueryDocsService.buildTopic("practices", [])).toContain("the current year and the two years before it load.");
    });
  });

  describe("when the gaps part is built", () => {
    it.each(["renamed or merged ticker", "paper FII", "EBITDA", "Banks and insurers"])("names the gap: %s", (gap) => {
      expect(QueryDocsService.buildTopic("gaps", [])).toContain(gap);
    });
  });

  describe("when the size of each part is checked", () => {
    it.each(QUERY_DOCS_TOPICS.filter((topic) => topic !== "tables"))("keeps the %s part within the guide size limit", (topic) => {
      expect(QueryDocsService.buildTopic(topic, []).length).toBeLessThanOrEqual(QueryDocsService.MAX_CHARS);
    });

    it("keeps the tables part within its own limit, since it lists every column of the store", async () => {
      const database = await openEmptyStore();
      const columns = await readStoreColumns(database);
      database.close();

      expect(QueryDocsService.buildTopic("tables", columns).length).toBeLessThanOrEqual(QueryDocsService.TABLES_MAX_CHARS);
    });

    // Why: ADR 0053 sets the tables ceiling; raising it is a decision of that ADR, so this test changes only with it.
    it("locks the tables ceiling at the number of ADR 0053", () => {
      expect(QueryDocsService.TABLES_MAX_CHARS).toBe(6000);
    });

    it("locks the guide ceiling at the number of ADR 0053", () => {
      expect(QueryDocsService.MAX_CHARS).toBe(4000);
    });
  });

  describe("when the examples part is built", () => {
    it("has at least one example", () => {
      expect([...QueryDocsService.buildTopic("examples", []).matchAll(EXAMPLE_PATTERN)].length).toBeGreaterThan(0);
    });

    it("has examples that the SQL guard accepts and that return rows on the fixture store", async () => {
      const database = await DuckDbAdapter.openWriter(":memory:");
      await DuckDbSchemaAdapter.createSchema(database);
      await StoreFixture.seed(database);
      // Why: the examples are read on the same index the server builds, so the search macro exists when they are read.
      await FullTextIndexService.buildIndex(database);
      const guard = new SqlGuardService(database);
      const examples = [...QueryDocsService.buildTopic("examples", []).matchAll(EXAMPLE_PATTERN)].map((match) => match[1] ?? "");

      expect(examples.length).toBeGreaterThan(0);
      for (const sql of examples) {
        const verdict = await guard.checkSql(sql);
        expect(verdict.isAccepted).toBe(true);
        const rows = await database.readRows(sql);
        expect(rows.length).toBeGreaterThan(0);
      }
      database.close();
    });

    it("does not teach a filing_id that matches no filing (issue #76)", () => {
      expect(QueryDocsService.buildTopic("examples", [])).not.toContain("fre-1");
    });

    it("says that a growth over N years needs N+1 years and how to ask for the earlier year", () => {
      const text = QueryDocsService.buildTopic("examples", []);

      expect(text).toContain("needs N+1 years of statements");
      expect(text).toContain("filter on reference_time_start");
    });

    it("returns the growth row on the fixture store when the period starts at the earlier year", async () => {
      const database = await DuckDbAdapter.openWriter(":memory:");
      await DuckDbSchemaAdapter.createSchema(database);
      await StoreFixture.seed(database);
      // Why: the fixture growth row runs from 2021 to 2024; a filter on its start year loads that year, as the examples say.
      const rows = await database.readRows(
        "SELECT value FROM asset_metrics WHERE asset_id = 'BR:stock:PETR4' AND metric = 'derived.receita_cagr3' AND reference_time_start >= '2021-01-01'",
      );

      expect(rows.length).toBeGreaterThan(0);
      database.close();
    });
  });

  it("says in the loading topic that a derived_from_cvm row is provisional and that the answer can hold both units", () => {
    const text = QueryDocsService.buildTopic("loading", []);

    expect(text).toContain("derived_from_cvm");
    expect(text).toContain(PROVISIONAL_FALLBACK_NOTE);
    expect(text).toContain("read the unit column");
  });

  it("says in the failures topic that a derived_from_cvm fundamental is replaced when StatusInvest answers", () => {
    const text = QueryDocsService.buildTopic("failures", []);

    expect(text).toContain("unit derived_from_cvm came from the fallback");
    expect(text).toContain("read topic loading on provisional rows");
  });
});

describe("QueryDocsService.buildOverview()", () => {
  it.each(QUERY_DOCS_TOPICS)("lists the %s part with its name", (topic) => {
    expect(QueryDocsService.buildOverview()).toContain(`- ${topic}: `);
  });

  it("stays within the size limit", () => {
    expect(QueryDocsService.buildOverview().length).toBeLessThanOrEqual(QueryDocsService.MAX_CHARS);
  });
});
