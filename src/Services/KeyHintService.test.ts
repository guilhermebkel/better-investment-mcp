import { describe, expect, it } from "vitest";
import { DuckDbAdapter } from "@/Adapters/DuckDb/DuckDbAdapter.ts";
import { DuckDbSchemaAdapter } from "@/Adapters/DuckDb/DuckDbSchemaAdapter.ts";
import type { DatabasePort } from "@/Protocols/DatabaseProtocol.ts";
import { KeyHintService } from "@/Services/KeyHintService.ts";

const VALE3_ID = "BR:stock:VALE3";
const NAO_EXISTE_ID = "BR:stock:NAOEXISTE";
const FILING_VALE3_SQL = `INSERT INTO asset_filings (filing_id, asset_id, document_type) VALUES ('fre-vale', '${VALE3_ID}', 'fre')`;
const METRICS_TOPIC_CALL = "call get_guide with topic \"metrics\".";

const openStore = async (): Promise<DatabasePort> => {
  const database = await DuckDbAdapter.openWriter(":memory:");
  await DuckDbSchemaAdapter.createSchema(database);
  return database;
};

describe("KeyHintService.explain()", () => {
  it("gives no hint for a catalog fundamental with no row in the store: it is a known name, and the empty answer is explained by explainEmpty", async () => {
    const database = await openStore();
    const hints = await new KeyHintService(database).explain([{ column: "metric", values: ["fundamental.margemliquida"] }]);
    database.close();

    expect(hints).toStrictEqual([]);
  });

  it("gives no hint for a ticker that has filings but no row in asset or asset_metrics (a load that filled only its filings)", async () => {
    const database = await openStore();
    await database.run(FILING_VALE3_SQL);
    const hints = await new KeyHintService(database).explain([{ column: "asset_id", values: [VALE3_ID] }]);
    database.close();

    expect(hints).toStrictEqual([]);
  });

  it("gives a hint for a ticker with no data, though its load run and its coverage were written by the load that found nothing", async () => {
    const database = await openStore();
    await database.run(`INSERT INTO load_runs (run_id, category, asset_id, source, started_at, finished_at, expires_at, rows_read) VALUES ('run-1', 'quotes', '${NAO_EXISTE_ID}', 'yahoo', now(), now(), now(), 0)`);
    const hints = await new KeyHintService(database).explain([{ column: "asset_id", values: [NAO_EXISTE_ID] }]);
    database.close();

    expect(hints).toHaveLength(1);
    expect(hints[0]).toContain(`asset_id '${NAO_EXISTE_ID}' is not a known asset_id.`);
  });

  it("finds the unknown ticker and not the one that has its filings, when both were loaded", async () => {
    const database = await openStore();
    await database.run("INSERT INTO load_runs (run_id, category, asset_id, source, started_at, finished_at, expires_at, rows_read) VALUES ('run-2', 'filings', 'BR:stock:VALE3', 'cvm', now(), now(), now(), 1)");
    await database.run("INSERT INTO asset_filings (filing_id, asset_id, document_type) VALUES ('fre-vale', 'BR:stock:VALE3', 'fre')");
    const unknown = await new KeyHintService(database).findUnknownAssetIds([{ column: "asset_id", values: ["BR:stock:VALE3", NAO_EXISTE_ID] }]);
    database.close();

    expect(unknown).toStrictEqual([NAO_EXISTE_ID]);
  });

  it("gives no hint for a ticker that has only a chunk of a filing", async () => {
    const database = await openStore();
    await database.run("INSERT INTO asset_filings (filing_id, asset_id, document_type) VALUES ('fre-petr', 'BR:stock:PETR4', 'fre')");
    await database.run("INSERT INTO asset_filing_chunks (filing_id, asset_id, document_type, seq, text) VALUES ('fre-petr', 'BR:stock:PETR4', 'fre', 1, 'texto')");
    const hints = await new KeyHintService(database).explain([{ column: "asset_id", values: ["BR:stock:PETR4"] }]);
    database.close();

    expect(hints).toStrictEqual([]);
  });

  it("gives a hint for an asset_id that no table of the store holds", async () => {
    const database = await openStore();
    await database.run("INSERT INTO asset_filings (filing_id, asset_id, document_type) VALUES ('fre-vale', 'BR:stock:VALE3', 'fre')");
    const hints = await new KeyHintService(database).explain([{ column: "asset_id", values: ["BR:stock:VALE4"] }]);
    database.close();

    expect(hints).toHaveLength(1);
    expect(hints[0]).toContain("asset_id 'BR:stock:VALE4' is not a known asset_id.");
    expect(hints[0]).toContain("The closest names are BR:stock:VALE3");
  });

  it("reads every table of the schema that has an asset_id column, so a table is not left out of the check", async () => {
    const database = await openStore();
    const tables = await database.readRows(KeyHintService.ASSET_ID_TABLES_SQL);
    const names = tables.map((row) => String(row.name));
    const schemaTables = await database.readRows(
      "SELECT DISTINCT table_name AS name FROM information_schema.columns WHERE column_name = 'asset_id' AND table_schema = 'main'",
    );
    database.close();

    // Why: the load run and the coverage view are left out on purpose; they are no proof that an asset has data.
    const excluded: readonly string[] = KeyHintService.NOT_ASSET_DATA_TABLES;
    const dataTables = schemaTables.map((row) => String(row.name)).filter((name) => !excluded.includes(name));
    expect(names).toStrictEqual(dataTables.toSorted());
    expect(names).toStrictEqual(expect.arrayContaining(["asset", "asset_metrics", "asset_filings", "asset_filing_chunks", "asset_quotes"]));
  });

  it("names the fundamental metric of a derived name that is no longer computed, even when an older cache still holds its rows", async () => {
    const database = await openStore();
    await database.run("INSERT INTO asset_metrics (asset_id, metric, reference_time_start, reference_time_end, value, unit) VALUES ('BR:stock:PETR4', 'derived.margem_liquida', DATE '2024-01-01', DATE '2024-12-31', 0.1, 'ratio')");
    const hints = await new KeyHintService(database).explain([{ column: "metric", values: ["derived.margem_liquida"] }]);
    database.close();

    expect(hints).toHaveLength(1);
    expect(hints[0]).toContain("metric 'derived.margem_liquida' is no longer computed. Use fundamental.margemliquida instead");
    expect(hints[0]).toContain("in percent for margins and returns");
  });

  it("names the stored metric closest to an unknown fundamental name, with the form and the guide topic", async () => {
    const database = await openStore();
    await database.run("INSERT INTO asset_metrics (asset_id, metric, reference_time_start, reference_time_end, value, unit) VALUES ('BR:stock:PETR4', 'fundamental.margemliquida', DATE '2024-01-01', DATE '2024-12-31', 0.1, 'as_published')");
    const hints = await new KeyHintService(database).explain([{ column: "metric", values: ["fundamental.margem_liquida"] }]);
    database.close();

    expect(hints).toHaveLength(1);
    expect(hints[0]).toContain("metric 'fundamental.margem_liquida' is not a known metric. The closest names are fundamental.margemliquida, ");
    expect(hints[0]).toContain("A metric is group.name, for example fundamental.roe");
    expect(hints[0]).toContain(METRICS_TOPIC_CALL);
  });

  it("gives no hint for a metric the store holds", async () => {
    const database = await openStore();
    await database.run("INSERT INTO asset_metrics (asset_id, metric, reference_time_start, reference_time_end, value, unit) VALUES ('BR:stock:PETR4', 'fundamental.roe', DATE '2024-01-01', DATE '2024-12-31', 0.12, 'as_published')");
    const hints = await new KeyHintService(database).explain([{ column: "metric", values: ["fundamental.roe"] }]);
    database.close();

    expect(hints).toStrictEqual([]);
  });

  it("gives no hint for a five-year growth that the store holds no row of, because the name is known", async () => {
    const database = await openStore();
    const hints = await new KeyHintService(database).explain([{ column: "metric", values: ["fundamental.receitas_cagr5"] }]);
    database.close();

    expect(hints).toStrictEqual([]);
  });

  it("gives no hint for a closed metric before the store holds any row", async () => {
    const database = await openStore();
    const hints = await new KeyHintService(database).explain([{ column: "metric", values: ["fii.net_worth", "fund.quota"] }]);
    database.close();

    expect(hints).toStrictEqual([]);
  });

  it("names an FII column that does not exist, with the closest names", async () => {
    const database = await openStore();
    const hints = await new KeyHintService(database).explain([{ column: "metric", values: ["fii.dividend_yield"] }]);
    database.close();

    expect(hints).toHaveLength(1);
    expect(hints[0]).toContain("metric 'fii.dividend_yield' is not a known metric. The closest names are ");
  });

  it("names the closest item of a FRE that the store holds", async () => {
    const database = await openStore();
    await database.run("INSERT INTO asset_filing_chunks (filing_id, asset_id, document_type, section, item, page, seq, text) VALUES ('fre:BR:stock:WEGE3:156519', 'BR:stock:WEGE3', 'fre', 'FatoresRisco 4.1', '4.1', 1, 1, 'Riscos.')");
    const hints = await new KeyHintService(database).explain([{ column: "item", values: ["4.10"] }]);
    database.close();

    expect(hints).toHaveLength(1);
    expect(hints[0]).toContain("item '4.10' is not a known item. The closest names are 4.1.");
    expect(hints[0]).toContain("call get_guide with topic \"tables\".");
  });

  it("gives no hint for a FRE item of the catalog that the store holds no chunk of, because the item is valid", async () => {
    const database = await openStore();
    await database.run("INSERT INTO asset_filing_chunks (filing_id, asset_id, document_type, section, item, page, seq, text) VALUES ('fre:BR:stock:WEGE3:156519', 'BR:stock:WEGE3', 'fre', 'FatoresRisco 4.1', '4.1', 1, 1, 'Riscos.')");
    const hints = await new KeyHintService(database).explain([{ column: "item", values: ["6.1"] }]);
    database.close();

    expect(hints).toStrictEqual([]);
  });

  it("names the stored filing_id closest to a made-up one, in the form of a real filing", async () => {
    const database = await openStore();
    await database.run("INSERT INTO asset_filings (filing_id, asset_id, document_type) VALUES ('fre:BR:stock:WEGE3:156519', 'BR:stock:WEGE3', 'fre')");
    const hints = await new KeyHintService(database).explain([{ column: "filing_id", values: ["fre-1"] }]);
    database.close();

    expect(hints).toHaveLength(1);
    expect(hints[0]).toContain("filing_id 'fre-1' is not a known filing_id. The closest names are fre:BR:stock:WEGE3:156519.");
  });

  it("names the stored asset closest to an asset_id that is not stored", async () => {
    const database = await openStore();
    await database.run("INSERT INTO asset (asset_id, market, asset_type, code, name) VALUES ('BR:stock:PETR4', 'BR', 'stock', 'PETR4', 'Petrobras')");
    const hints = await new KeyHintService(database).explain([{ column: "asset_id", values: ["BR:stock:PETR5"] }]);
    database.close();

    expect(hints).toHaveLength(1);
    expect(hints[0]).toContain("asset_id 'BR:stock:PETR5' is not a known asset_id. The closest names are BR:stock:PETR4.");
  });

  it("gives no hint for an asset_id that a metric row holds, though the asset row is missing", async () => {
    const database = await openStore();
    await database.run("INSERT INTO asset_metrics (asset_id, metric, reference_time_start, reference_time_end, value, unit) VALUES ('BR:index:IPCA', 'macro.value', DATE '2025-01-01', DATE '2025-01-31', 0.16, 'percent_per_month')");
    const hints = await new KeyHintService(database).explain([{ column: "asset_id", values: ["BR:index:IPCA"] }]);
    database.close();

    expect(hints).toStrictEqual([]);
  });

  it("gives no hint for a key that a pending load still fills (asset_id, metric, item, section, filing_id)", async () => {
    const database = await openStore();
    const hints = await new KeyHintService(database).explain([
      { column: "asset_id", values: ["BR:stock:PETR4"] },
      { column: "metric", values: ["fundamental.roe"] },
      { column: "item", values: ["4.1"] },
    ], { isLoadPending: true });
    database.close();

    expect(hints).toStrictEqual([]);
  });

  it("still checks a key with a fixed list while a load is pending", async () => {
    const database = await openStore();
    const hints = await new KeyHintService(database).explain([{ column: "document_type", values: ["nao_existe"] }], { isLoadPending: true });
    database.close();

    expect(hints).toHaveLength(1);
  });

  it("names a document_type that no filing has, with the kinds of filing it may be", async () => {
    const database = await openStore();
    const hints = await new KeyHintService(database).explain([{ column: "document_type", values: ["fre_x"] }]);
    database.close();

    expect(hints).toHaveLength(1);
    expect(hints[0]).toContain("document_type 'fre_x' is not a known document_type. The closest names are fre, ");
    expect(hints[0]).toContain("A document_type is the kind of filing");
  });

  it("gives no hint for a column that is not a key", async () => {
    const database = await openStore();
    const hints = await new KeyHintService(database).explain([{ column: "reference_time_start", values: ["2024-01-01"] }]);
    database.close();

    expect(hints).toStrictEqual([]);
  });

  it("gives at most five hints for a query with more unknown keys", async () => {
    const database = await openStore();
    const values = ["x1", "x2", "x3", "x4", "x5", "x6"];
    const hints = await new KeyHintService(database).explain([{ column: "document_type", values }]);
    database.close();

    expect(hints).toHaveLength(KeyHintService.MAX_HINTS);
  });
});

describe("KeyHintService.explainEmpty()", () => {
  it("explains a derived metric that the answer left empty, with the guide topic derived", () => {
    const hints = KeyHintService.explainEmpty([{ column: "metric", values: ["derived.divida_liquida"] }]);

    expect(hints).toHaveLength(1);
    expect(hints[0]).toContain("'derived.divida_liquida' gave no row for this asset and period.");
    expect(hints[0]).toContain(METRICS_TOPIC_CALL);
  });

  it("explains a five-year growth that the answer left empty: six years of statements, and how to ask for the earlier year", () => {
    const hints = KeyHintService.explainEmpty([{ column: "metric", values: ["fundamental.lucros_cagr5"] }]);

    expect(hints).toHaveLength(1);
    expect(hints[0]).toContain("'fundamental.lucros_cagr5' gave no row for this asset and period.");
    expect(hints[0]).toContain("needs six years of statements");
    expect(hints[0]).toContain("filter on reference_time_start");
    expect(hints[0]).not.toContain("is not a known");
  });

  it("says a catalog fundamental has no row for this asset and period, names StatusInvest for a bank, and is not called unknown", () => {
    const hints = KeyHintService.explainEmpty([
      { column: "asset_id", values: ["BR:stock:ITUB4"] },
      { column: "metric", values: ["fundamental.margemliquida"] },
    ]);

    expect(hints).toHaveLength(1);
    expect(hints[0]).toContain("no row of 'fundamental.margemliquida' for 'BR:stock:ITUB4' in this period.");
    expect(hints[0]).toContain("financial companies such as banks and insurers: for those, StatusInvest is the source");
    expect(hints[0]).toContain(METRICS_TOPIC_CALL);
    expect(hints[0]).not.toContain("is not a known");
  });

  it("names the asset as the asset when the filters have no asset_id", () => {
    const hints = KeyHintService.explainEmpty([{ column: "metric", values: ["fundamental.dy"] }]);

    expect(hints[0]).toContain("no row of 'fundamental.dy' for the asset in this period.");
  });

  it("explains a derived name and a growth in two hints when both are empty", () => {
    const hints = KeyHintService.explainEmpty([
      { column: "metric", values: ["derived.divida_liquida", "fundamental.receitas_cagr5"] },
    ]);

    expect(hints).toHaveLength(2);
  });

  it("gives no hint for a metric that is not derived", () => {
    expect(KeyHintService.explainEmpty([{ column: "metric", values: ["statement.dre_con.3_01"] }])).toStrictEqual([]);
  });

  it("gives no hint for a derived name that does not exist, which explain names with the closest ones", () => {
    expect(KeyHintService.explainEmpty([{ column: "metric", values: ["derived.margem_xpto"] }])).toStrictEqual([]);
  });

  it("gives no hint for a filter on another column", () => {
    expect(KeyHintService.explainEmpty([{ column: "asset_id", values: ["derived.roe"] }])).toStrictEqual([]);
  });

  it("says a FRE item of the catalog is valid with no text in this filing, and gives the query for its sections", () => {
    const hints = KeyHintService.explainEmpty([
      { column: "asset_id", values: ["BR:stock:WEGE3"] },
      { column: "filing_id", values: ["fre:BR:stock:WEGE3:156519"] },
      { column: "item", values: ["6.1"] },
    ]);

    expect(hints).toStrictEqual([
      "The FRE item '6.1' is valid, but this filing has no text for it: CVM does not send the PDF of some items, so no chunk holds it. "
      + "Its structured data may be in asset_filing_items. To list the sections of the filing, run "
      + "SELECT section, count(*) FROM asset_filing_items WHERE asset_id = 'BR:stock:WEGE3' AND filing_id = 'fre:BR:stock:WEGE3:156519' GROUP BY section, "
      + "then read the row_json of the section you need.",
    ]);
  });

  it("gives the query with placeholders when the filters name no asset and no filing", () => {
    const hints = KeyHintService.explainEmpty([{ column: "item", values: ["8.3"] }]);

    expect(hints).toHaveLength(1);
    expect(hints[0]).toContain("WHERE asset_id = '<asset_id>' AND filing_id = '<filing_id>' GROUP BY section");
  });

  it("gives no hint for an item that is not in the FRE catalog, which explain names with the closest ones", () => {
    expect(KeyHintService.explainEmpty([{ column: "item", values: ["4.10"] }])).toStrictEqual([]);
  });
});

describe("KeyHintService.getClosestKeys()", () => {
  it("orders the names by edit distance, then by name, and leaves out the value itself", () => {
    expect(KeyHintService.getClosestKeys("abc", ["abd", "xyz", "abc", "ab", "zzz"])).toStrictEqual(["ab", "abd", "xyz", "zzz"]);
  });

  it("returns at most the suggestion limit", () => {
    expect(KeyHintService.getClosestKeys("a0", ["a1", "a2", "a3", "a4", "a5", "a6", "a7"])).toStrictEqual(["a1", "a2", "a3", "a4", "a5"]);
  });
});

describe("KeyHintService.getEditDistance()", () => {
  it.each([
    ["kitten", "sitting", 3],
    ["", "abc", 3],
    ["abc", "abc", 0],
    ["margem_liquida", "margemliquida", 1],
  ])("counts the edits from %s to %s as %i", (source, target, expected) => {
    expect(KeyHintService.getEditDistance(source, target)).toBe(expected);
  });
});
