import { FullTextIndexService } from "@/Services/FullTextIndexService.ts";
import { describe, expect, it } from "vitest";
import { DuckDbAdapter } from "@/Adapters/DuckDb/DuckDbAdapter.ts";
import { DuckDbSchemaAdapter } from "@/Adapters/DuckDb/DuckDbSchemaAdapter.ts";
import { StoreFixture } from "@/Testing/StoreFixture.ts";
import { GuideTexts } from "@/Guides/GuideTexts.ts";
import { GUIDE_TOPICS } from "@/Schemas/GetGuideSchema.ts";
import { SqlGuardService } from "@/Services/SqlGuardService.ts";

const EXAMPLE_PATTERN = /```sql\n([\s\S]*?)\n```/gu;
// Why: a FRE filing_id is fre:<market>:<asset_type>:<code>:<ID_DOC>; an example that writes another value teaches a filing that does not exist.
const FILING_ID_LITERAL = /filing_id\s*=\s*'([^']*)'/gu;
const FILING_ID_FORM = /^fre:BR:stock:[A-Z0-9]+:\d+$/u;

const readExamples = (topic: string): string[] => {
  const text = GuideTexts.topicToText[topic as keyof typeof GuideTexts.topicToText];
  return [...text.matchAll(EXAMPLE_PATTERN)].map((match) => match[1] ?? "");
};

describe("GuideTexts.topicToText()", () => {
  it.each(GUIDE_TOPICS)("keeps the %s guide within the size limit (AC5)", (topic) => {
    expect(GuideTexts.topicToText[topic].length).toBeLessThanOrEqual(GuideTexts.MAX_CHARS);
  });

  it.each(GUIDE_TOPICS)("names no ADR in the %s guide (prompt-standards)", (topic) => {
    expect(GuideTexts.topicToText[topic]).not.toMatch(/\bADR\b|docs\/adr|\b\d{4}-[a-z0-9-]+\.md\b/u);
  });

  it("contains at least one example in the sql and search topics", () => {
    expect(readExamples("sql").length).toBeGreaterThan(0);
    expect(readExamples("search").length).toBeGreaterThan(0);
  });

  it.each(["fre", "search"])("writes every filing_id in the %s examples in the form of a real one (issue #76)", (topic) => {
    const filingIds = readExamples(topic).flatMap((sql) => [...sql.matchAll(FILING_ID_LITERAL)].map((match) => match[1] ?? ""));

    expect(filingIds.length).toBeGreaterThan(0);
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

  it.each(GUIDE_TOPICS)("has examples that the SQL guard accepts and the store runs, in %s (AC3)", async (topic) => {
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
      expect(Array.isArray(rows)).toBe(true);
    }
    database.close();
  });
});
