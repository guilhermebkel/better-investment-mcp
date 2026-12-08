import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DuckDbAdapter } from "@/Adapters/DuckDb/DuckDbAdapter.ts";
import type { DerivedName, StatementLine, StatementLineName } from "@/Protocols/DerivedMetricProtocol.ts";
import { DerivedMetricService } from "@/Services/DerivedMetricService.ts";

const ASSET_ID = "BR:stock:WEGE3";
const OTHER_ASSET_ID = "BR:stock:PETR4";
const YEAR_START = "2024-01-01";
const YEAR_END = "2024-12-31";
const BASE_YEAR_START = "2021-01-01";
const BASE_YEAR_END = "2021-12-31";
const OLD_YEAR_START = "2019-01-01";
const OLD_YEAR_END = "2019-12-31";
const QUARTER_START = "2024-07-01";
const QUARTER_END = "2024-09-30";
const RATIO_UNIT = "ratio";
const BRL_UNIT = "brl";
const TEMP_PREFIX = join(tmpdir(), "derived-metric-test-");
const CAGR_PRECISION = 10;
const REVENUE = 1000;
const NET_INCOME = 100;
const EBIT = 200;
const EQUITY = 800;
const TOTAL_ASSETS = 2000;
const CASH = 50;
const SHORT_INVESTMENTS = 25;
const SHORT_TERM_LOANS = 100;
const LONG_TERM_LOANS = 300;

const METRIC_OF = DerivedMetricService.LINE_TO_METRIC;

type MetricRow = {
  metric: string;
  value: number;
};

const buildMetricName = (name: DerivedName): string => `${DerivedMetricService.PREFIX}${name}`;

const buildLine = (
  name: StatementLineName,
  start: string,
  end: string,
  value: number,
  version: number | null = 1,
): StatementLine => ({ metric: METRIC_OF[name], start, end, value, version });

const buildYearLines = (start: string, end: string, revenue: number): StatementLine[] => [
  buildLine("revenue", start, end, revenue),
  buildLine("gross_profit", start, end, revenue * 0.4),
  buildLine("ebit", start, end, EBIT),
  buildLine("net_income", start, end, NET_INCOME),
  buildLine("total_assets", end, end, TOTAL_ASSETS),
  buildLine("equity", end, end, EQUITY),
  buildLine("cash", end, end, CASH),
  buildLine("short_investments", end, end, SHORT_INVESTMENTS),
  buildLine("short_term_loans", end, end, SHORT_TERM_LOANS),
  buildLine("long_term_loans", end, end, LONG_TERM_LOANS),
];

const readValue = (rows: readonly MetricRow[], name: DerivedName): number | undefined => {
  return rows.find((row) => row.metric === buildMetricName(name))?.value;
};

const readLinesWithout = (lines: readonly StatementLine[], names: readonly StatementLineName[]): StatementLine[] => {
  const metrics = names.map((name) => METRIC_OF[name]);
  return lines.filter((item) => !metrics.includes(item.metric));
};

describe("DerivedMetricService.compute()", () => {
  it("derives the margins, ROE, ROA, debt, cash, net debt and net debt over EBIT of a year", () => {
    const yearLines = buildYearLines(YEAR_START, YEAR_END, REVENUE);
    const rows = DerivedMetricService.compute(yearLines);

    expect(readValue(rows, "margem_bruta")).toBe(0.4);
    expect(readValue(rows, "margem_operacional")).toBe(0.2);
    expect(readValue(rows, "margem_liquida")).toBe(0.1);
    expect(readValue(rows, "roe")).toBe(0.125);
    expect(readValue(rows, "roa")).toBe(0.05);
    expect(readValue(rows, "divida_bruta")).toBe(400);
    expect(readValue(rows, "caixa")).toBe(75);
    expect(readValue(rows, "divida_liquida")).toBe(325);
    expect(readValue(rows, "divida_liquida_ebit")).toBe(1.625);
  });

  it("gives each row its period, unit and version, and a balance sheet row the year end as both ends", () => {
    const yearLines = buildYearLines(YEAR_START, YEAR_END, REVENUE);
    const rows = DerivedMetricService.compute(yearLines);

    expect(rows.find((row) => row.metric === buildMetricName("margem_liquida"))).toStrictEqual({
      metric: buildMetricName("margem_liquida"),
      start: YEAR_START,
      end: YEAR_END,
      value: 0.1,
      unit: RATIO_UNIT,
      version: 1,
    });
    expect(rows.find((row) => row.metric === buildMetricName("divida_liquida"))).toStrictEqual({
      metric: buildMetricName("divida_liquida"),
      start: YEAR_END,
      end: YEAR_END,
      value: 325,
      unit: BRL_UNIT,
      version: 1,
    });
  });

  it("writes no ROE or ROA for a negative equity, because the ratio means nothing", () => {
    const lines = buildYearLines(YEAR_START, YEAR_END, REVENUE)
      .map((item) => (item.metric === METRIC_OF.equity ? { ...item, value: -50 } : item));
    const rows = DerivedMetricService.compute(lines);

    expect(readValue(rows, "roe")).toBeUndefined();
    expect(readValue(rows, "roa")).toBe(0.05);
  });

  it("reads the cash alone when the short-term investments are not filed, and the loans alone when one is missing", () => {
    const yearLines = buildYearLines(YEAR_START, YEAR_END, REVENUE);
    const lines = readLinesWithout(yearLines, ["short_investments", "long_term_loans"]);
    const rows = DerivedMetricService.compute(lines);

    expect(readValue(rows, "caixa")).toBe(CASH);
    expect(readValue(rows, "divida_bruta")).toBe(SHORT_TERM_LOANS);
    expect(readValue(rows, "divida_liquida")).toBe(SHORT_TERM_LOANS - CASH);
  });

  it("writes no debt row when the company files neither loan line", () => {
    const yearLines = buildYearLines(YEAR_START, YEAR_END, REVENUE);
    const lines = readLinesWithout(yearLines, ["short_term_loans", "long_term_loans"]);
    const rows = DerivedMetricService.compute(lines);

    expect(readValue(rows, "divida_bruta")).toBeUndefined();
    expect(readValue(rows, "divida_liquida")).toBeUndefined();
    expect(readValue(rows, "caixa")).toBe(CASH + SHORT_INVESTMENTS);
  });

  it("writes no net debt over EBIT for a zero EBIT, and keeps the margin of zero", () => {
    const lines = buildYearLines(YEAR_START, YEAR_END, REVENUE)
      .map((item) => (item.metric === METRIC_OF.ebit ? { ...item, value: 0 } : item));
    const rows = DerivedMetricService.compute(lines);

    expect(readValue(rows, "divida_liquida_ebit")).toBeUndefined();
    expect(readValue(rows, "margem_operacional")).toBe(0);
  });

  it("gives the margins of a quarter but no ROE, ROA or net debt over EBIT, which need a year", () => {
    const lines = [
      buildLine("revenue", QUARTER_START, QUARTER_END, 300),
      buildLine("net_income", QUARTER_START, QUARTER_END, 30),
      buildLine("equity", QUARTER_END, QUARTER_END, EQUITY),
      buildLine("total_assets", QUARTER_END, QUARTER_END, TOTAL_ASSETS),
    ];
    const rows = DerivedMetricService.compute(lines);

    expect(readValue(rows, "margem_liquida")).toBe(0.1);
    expect(readValue(rows, "roe")).toBeUndefined();
    expect(readValue(rows, "roa")).toBeUndefined();
    expect(readValue(rows, "divida_liquida_ebit")).toBeUndefined();
  });

  it("derives the three-year and five-year growth of revenue and net income from the annual periods", () => {
    const lines = [
      ...buildYearLines(YEAR_START, YEAR_END, REVENUE),
      buildLine("revenue", BASE_YEAR_START, BASE_YEAR_END, 500),
      buildLine("net_income", BASE_YEAR_START, BASE_YEAR_END, 50),
      buildLine("revenue", OLD_YEAR_START, OLD_YEAR_END, 250),
    ];
    const rows = DerivedMetricService.compute(lines);
    const revenue3 = rows.find((row) => row.metric === buildMetricName("receita_cagr3"));
    const income3 = rows.find((row) => row.metric === buildMetricName("lucro_cagr3"));
    const revenue5 = rows.find((row) => row.metric === buildMetricName("receita_cagr5"));

    expect(revenue3?.start).toBe(BASE_YEAR_START);
    expect(revenue3?.end).toBe(YEAR_END);
    expect(revenue3?.value).toBeCloseTo(2 ** (1 / 3) - 1, CAGR_PRECISION);
    expect(income3?.value).toBeCloseTo(2 ** (1 / 3) - 1, CAGR_PRECISION);
    expect(revenue5?.start).toBe(OLD_YEAR_START);
    expect(revenue5?.value).toBeCloseTo(4 ** (1 / 5) - 1, CAGR_PRECISION);
  });

  it("writes no growth row when a base year lost money or is missing", () => {
    const lines = [
      ...buildYearLines(YEAR_START, YEAR_END, REVENUE),
      buildLine("net_income", BASE_YEAR_START, BASE_YEAR_END, -20),
    ];
    const rows = DerivedMetricService.compute(lines);

    expect(readValue(rows, "lucro_cagr3")).toBeUndefined();
    expect(readValue(rows, "receita_cagr3")).toBeUndefined();
  });

  it("writes no row for a company without statement lines", () => {
    expect(DerivedMetricService.compute([])).toStrictEqual([]);
  });
});

describe("DerivedMetricService.write()", () => {
  let directory: string;
  let writer: DuckDbAdapter;

  beforeEach(async () => {
    directory = mkdtempSync(TEMP_PREFIX);
    vi.spyOn(process.stderr, "write").mockReturnValue(true);
    writer = await DuckDbAdapter.openWriter(join(directory, "cache.duckdb"));
    await writer.run(
      "CREATE TABLE asset_metrics (asset_id VARCHAR NOT NULL, metric VARCHAR NOT NULL, reference_time_start DATE NOT NULL, reference_time_end DATE NOT NULL, value DOUBLE, unit VARCHAR NOT NULL, version INTEGER, filing_id VARCHAR, PRIMARY KEY (asset_id, metric, reference_time_start, reference_time_end))",
    );
  });

  afterEach(() => {
    writer.close();
    vi.restoreAllMocks();
    rmSync(directory, { recursive: true, force: true });
  });

  const insertStatement = async (assetId: string, statementLine: StatementLine): Promise<void> => {
    await writer.run(
      "INSERT INTO asset_metrics (asset_id, metric, reference_time_start, reference_time_end, value, unit, version) VALUES (?, ?, ?, ?, ?, ?, ?)",
      [
        assetId, statementLine.metric, statementLine.start, statementLine.end, statementLine.value, BRL_UNIT,
        statementLine.version,
      ],
    );
  };

  const readDerived = (assetId: string): Promise<Record<string, unknown>[]> => {
    return writer.readRows(
      "SELECT metric, CAST(reference_time_start AS VARCHAR) AS start, CAST(reference_time_end AS VARCHAR) AS end, value, unit FROM asset_metrics WHERE asset_id = ? AND metric LIKE 'derived.%' ORDER BY metric",
      [assetId],
    );
  };

  it("stores the derived rows of the asset from its statement rows", async () => {
    for (const statementLine of buildYearLines(YEAR_START, YEAR_END, REVENUE)) {
      await insertStatement(ASSET_ID, statementLine);
    }

    const written = await DerivedMetricService.write(writer, ASSET_ID);
    const stored = await readDerived(ASSET_ID);

    expect(written).toBe(stored.length);
    expect(stored).toContainEqual({
      metric: buildMetricName("divida_liquida"),
      start: YEAR_END,
      end: YEAR_END,
      value: 325,
      unit: BRL_UNIT,
    });
    expect(stored).toContainEqual({
      metric: buildMetricName("margem_liquida"),
      start: YEAR_START,
      end: YEAR_END,
      value: 0.1,
      unit: RATIO_UNIT,
    });
  });

  it("replaces the derived rows of the asset and leaves another asset alone", async () => {
    for (const statementLine of buildYearLines(YEAR_START, YEAR_END, REVENUE)) {
      await insertStatement(ASSET_ID, statementLine);
      await insertStatement(OTHER_ASSET_ID, statementLine);
    }
    await DerivedMetricService.write(writer, ASSET_ID);
    await DerivedMetricService.write(writer, OTHER_ASSET_ID);
    const otherBefore = await readDerived(OTHER_ASSET_ID);

    await writer.run("DELETE FROM asset_metrics WHERE asset_id = ? AND metric = ?", [ASSET_ID, METRIC_OF.net_income]);
    await DerivedMetricService.write(writer, ASSET_ID);

    expect(otherBefore.length).toBeGreaterThan(0);
    const assetRows = await readDerived(ASSET_ID);
    expect(assetRows.map((row) => row.metric)).not.toContain(buildMetricName("margem_liquida"));
    expect(await readDerived(OTHER_ASSET_ID)).toStrictEqual(otherBefore);
  });

  it("writes no row for an asset without statement lines", async () => {
    const written = await DerivedMetricService.write(writer, ASSET_ID);

    expect(written).toBe(0);
    expect(await readDerived(ASSET_ID)).toStrictEqual([]);
  });
});
