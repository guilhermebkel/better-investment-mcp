import { beforeAll, describe, expect, it } from "vitest";
import { DuckDbAdapter } from "@/Adapters/DuckDb/DuckDbAdapter.ts";
import { DuckDbSchemaAdapter } from "@/Adapters/DuckDb/DuckDbSchemaAdapter.ts";
import { FullTextIndexService } from "@/Services/FullTextIndexService.ts";
import { GuideTexts } from "@/Guides/GuideTexts.ts";
import type { GuideTopic, StoreColumnRow } from "@/Protocols/GetGuideProtocol.ts";
import { GUIDE_TOPICS, StoreColumnRowsSchema } from "@/Schemas/GetGuideSchema.ts";
import { LoadJobService } from "@/Services/LoadJobService.ts";
import { PROVISIONAL_FALLBACK_NOTE } from "@/Services/DerivedMetricService.ts";
import { SqlGuardService } from "@/Services/SqlGuardService.ts";
import { StoreFixture } from "@/Testing/StoreFixture.ts";
import { StoreGuideService } from "@/Services/StoreGuideService.ts";
import { AssetIdUtil } from "@/Utils/AssetIdUtil.ts";

const EXAMPLE_PATTERN = /```sql\n([\s\S]*?)\n```/gu;
// Why: a FRE filing_id is fre:<market>:<asset_type>:<code>:<ID_DOC>; an example that writes another value teaches a filing that does not exist.
const FILING_ID_LITERAL = /filing_id\s*=\s*'([^']*)'/gu;
const FILING_ID_FORM = /^fre:BR:stock:[A-Z0-9]+:\d+$/u;
const EXAMPLE_TOPICS: GuideTopic[] = ["sql", "search", "fre", "derived", "analysis"];
// Why: the fixture holds no split, no analyst presentation, no ITR, no WEGE3 and no FRE filing with the real identifier form; an example that reads them is checked for acceptance and for running, and the real store answers it.
const WITHOUT_FIXTURE_ROWS = ["asset_splits", "category_type = 'Apresentações", "document_type = 'itr'", "WEGE3"];

let storeColumns: StoreColumnRow[] = [];

beforeAll(async () => {
  // Why: the tables and metrics topics are built from the real store, so the size checks read the store's own schema.
  const database = await DuckDbAdapter.openWriter(":memory:");
  await DuckDbSchemaAdapter.createSchema(database);
  storeColumns = StoreColumnRowsSchema.parse(await database.readRows(StoreGuideService.COLUMNS_SQL));
  database.close();
});

const readText = (topic: GuideTopic): string => GuideTexts.build(topic, storeColumns);

const readExamples = (topic: GuideTopic): string[] => {
  return [...readText(topic).matchAll(EXAMPLE_PATTERN)].map((match) => match[1] ?? "");
};

describe("GuideTexts.build()", () => {
  it.each(GUIDE_TOPICS)("keeps the %s guide within the size limit (prompt-standards)", (topic) => {
    expect(readText(topic).length).toBeLessThanOrEqual(GuideTexts.MAX_CHARS);
  });

  it.each(GUIDE_TOPICS)("names no ADR in the %s guide (prompt-standards)", (topic) => {
    expect(readText(topic)).not.toMatch(/\bADR\b|docs\/adr|\b\d{4}-[a-z0-9-]+\.md\b/u);
  });

  it("locks the guide ceiling at 10000 characters", () => {
    expect(GuideTexts.MAX_CHARS).toBe(10000);
  });

  it("contains at least one example in the sql and search topics", () => {
    expect(readExamples("sql").length).toBeGreaterThan(0);
    expect(readExamples("search").length).toBeGreaterThan(0);
  });

  it.each(EXAMPLE_TOPICS)("writes every filing_id in the %s examples in the form of a real one (issue #76)", (topic) => {
    const filingIds = readExamples(topic).flatMap((sql) => [...sql.matchAll(FILING_ID_LITERAL)].map((match) => match[1] ?? ""));

    expect(filingIds.filter((filingId) => !FILING_ID_FORM.test(filingId))).toStrictEqual([]);
  });

  it("finds the item 8.1 without the items 8.10 to 8.19 when it asks for the item number (AC14)", async () => {
    const database = await DuckDbAdapter.openWriter(":memory:");
    await DuckDbSchemaAdapter.createSchema(database);
    await StoreFixture.seed(database);
    const rows = await database.readRows("SELECT seq, section FROM asset_filing_chunks WHERE asset_id = 'BR:stock:PETR4' AND filing_id = 'fre-1' AND item = '8.1' ORDER BY seq");
    expect(rows).toStrictEqual([{ seq: 4, section: "RemuneracaoAdministradores 8.1 - Remuneração" }]);
    const byLike = await database.readRows("SELECT seq FROM asset_filing_chunks WHERE filing_id = 'fre-1' AND section LIKE 'RemuneracaoAdministradores 8.1%' ORDER BY seq");
    expect(byLike).toStrictEqual([{ seq: 4 }, { seq: 5 }]);
    database.close();
  });

  it("finds the item 4.1 whatever the label says, because the item comes from CVM's element (issue #61)", async () => {
    const database = await DuckDbAdapter.openWriter(":memory:");
    await DuckDbSchemaAdapter.createSchema(database);
    await StoreFixture.seed(database);
    const rows = await database.readRows("SELECT seq FROM asset_filing_chunks WHERE asset_id = 'BR:stock:PETR4' AND filing_id = 'fre-1' AND item = '4.1' ORDER BY seq");
    expect(rows).toStrictEqual([{ seq: 2 }, { seq: 3 }, { seq: 6 }]);
    database.close();
  });

  it.each(EXAMPLE_TOPICS)("has examples that the SQL guard accepts, and that return rows on the fixture when it holds their data, in %s (AC3)", async (topic) => {
    const database = await DuckDbAdapter.openWriter(":memory:");
    await DuckDbSchemaAdapter.createSchema(database);
    await StoreFixture.seed(database);
    // Why: the search examples run on the index the server builds, so the search macro exists when they are read.
    await FullTextIndexService.buildIndex(database);
    const guard = new SqlGuardService(database);
    for (const sql of readExamples(topic)) {
      const verdict = await guard.checkSql(sql);
      expect(verdict.isAccepted).toBe(true);
      const rows = await database.readRows(sql);
      const needsNoFixtureRow = WITHOUT_FIXTURE_ROWS.some((marker) => sql.includes(marker));
      expect(rows.length > 0 || needsNoFixtureRow).toBe(true);
    }
    database.close();
  });

  // Why: a Treasury bond is TESOURO_<FAMILY>_<maturity> in capitals, as the data map writes it (Asset ids); the families are the Treasury Direto names.
  const TREASURY_ID_PATTERN = /^BR:treasury:TESOURO_[A-Z]+(?:_[A-Z]+)*_\d{4}-\d{2}-\d{2}$/u;
  const ASSET_ID_IN_TEXT = /\bBR:[a-z_]+:[A-Za-z0-9._/-]+/gu;

  it.each(GUIDE_TOPICS)("writes every asset_id of the %s topic in the form of the data map", (topic) => {
    const ids = [...readText(topic).matchAll(ASSET_ID_IN_TEXT)].map((match) => match[0].replace(/\.$/u, ""));
    const badIds = ids.filter((id) => {
      const parts = AssetIdUtil.parse(id);
      if (parts === undefined) {
        return true;
      }
      return parts.assetType === "treasury" && !TREASURY_ID_PATTERN.test(id);
    });

    expect(badIds).toStrictEqual([]);
  });

  it("says to send one SELECT per call and to filter every asset table on asset_id", () => {
    expect(readText("sql")).toContain("Send one SELECT per call.");
    expect(readText("sql")).toContain("Every asset table needs WHERE asset_id");
  });

  it("says that the period column loads the years, and that the current year and the two before it load without one", () => {
    expect(readText("sql")).toContain("loads those years. Without one, the current year and the two years before it load.");
  });

  it("keeps the refusals with their action in the sql topic", () => {
    expect(readText("sql")).toContain("## Refusals and hints");
    expect(readText("sql")).toContain("Only one SELECT runs.");
  });

  it("says that a growth over N years needs N+1 years and how to ask for the earlier year", () => {
    expect(readText("derived")).toContain("needs N+1 years of statements");
    expect(readText("derived")).toContain("filter on reference_time_start");
  });

  it("returns the growth row on the fixture store when the period starts at the earlier year", async () => {
    const database = await DuckDbAdapter.openWriter(":memory:");
    await DuckDbSchemaAdapter.createSchema(database);
    await StoreFixture.seed(database);
    // Why: the fixture growth row runs from 2021 to 2024; a filter on its start year loads that year, as the derived topic says.
    const rows = await database.readRows(
      "SELECT value FROM asset_metrics WHERE asset_id = 'BR:stock:PETR4' AND metric = 'derived.receita_cagr3' AND reference_time_start >= '2021-01-01'",
    );

    expect(rows.length).toBeGreaterThan(0);
    database.close();
  });

  it("states the retry seconds and the background time with the values that enforce them", () => {
    expect(LoadJobService.RETRY_AFTER_SECONDS).toBe(5);
    expect(readText("limits")).toContain("Run the same query again after 5 seconds");
    expect(readText("limits")).toContain("A load that finishes within 10 seconds answers at once.");
  });

  it("states the answer limits and the asset limit", () => {
    expect(readText("limits")).toContain("An answer returns at most 1,024 rows and 50,000 characters.");
    expect(readText("limits")).toContain(`One query loads at most ${SqlGuardService.MAX_ASSETS} assets.`);
  });

  it("says in the sources topic that a derived_from_cvm row is provisional, with the shared note", () => {
    expect(readText("sources")).toContain(PROVISIONAL_FALLBACK_NOTE);
    expect(readText("sources")).toContain("derived_from_cvm");
  });

  it.each(["renamed or merged ticker", "paper FII", "EBITDA", "Banks and insurers"])("names the known gap: %s", (gap) => {
    expect(readText("sources")).toContain(gap);
  });

  it.each(["fundamental.margemebitda", "fundamental.ev_ebitda", "fundamental.dividaliquida_ebitda"])("gives %s as the EBITDA name StatusInvest publishes, in sources and derived", (name) => {
    expect(readText("sources")).toContain(name);
    expect(readText("derived")).toContain(name);
  });

  it("tells the fre guide that an item with no text may have its data in asset_filing_items, with the query for its sections", () => {
    expect(readText("fre")).toContain("## When an item has no text");
    expect(readText("fre")).toContain("CVM sends no PDF for it. Its structured data may still be in asset_filing_items");
    expect(readText("fre")).toContain("SELECT section, count(*) AS row_count FROM asset_filing_items WHERE asset_id = 'BR:stock:WEGE3'");
  });

  it("says in the analysis guide that the server does not mark an extraordinary dividend or JCP, and how to suspect one", () => {
    expect(readText("analysis")).toContain("The server does not mark an extraordinary dividend, and it does not separate interest on equity (JCP) from dividends.");
    expect(readText("analysis")).toContain("A payment many times the median is suspect.");
    expect(readText("analysis")).toContain("Compute the payout twice: with every payment, and without the suspect ones.");
  });

  it("says in the sources guide that asset_dividends.kind is always dividend, so the two cases look ordinary", () => {
    expect(readText("sources")).toContain("asset_dividends.kind is always dividend");
  });

  it("says EBITDA is missing only when StatusInvest does not answer", () => {
    expect(readText("sources")).toContain("Only when StatusInvest does not answer for the stock is EBITDA missing");
  });
});
